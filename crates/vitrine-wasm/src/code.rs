//! El texto de los programas hechos en C y por qué línea van. El compilador deja las dos cosas en
//! la memoria del programa, así que basta con mirarla y seguir el contador de programa.

use abi::{ProcessInfo, ProcessState};
use c_compiler::LineTable;
use rv64_core::mmu::{PAGE_SIZE, pte};
use rv64_core::{Machine, MappedPage, Privilege, mapped_pages};
use serde::Serialize;

use crate::watch::{Watch, trim};

/// Donde empiezan todos los programas.
const PROGRAM: u64 = 0x4000_0000;
/// Los cambios de línea que se recuerdan. Lo anterior se vuelve a ver repitiendo los pasos.
const MAX_RECENT: usize = 50_000;
/// Las veces que un programa ha dejado el procesador que se recuerdan.
const MAX_STOPS: usize = 20_000;
const MAX_PROGRAMS: usize = 32;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeView {
    pub process: u64,
    pub program: String,
    pub source: String,
    /// La que se está ejecutando, o desde la que se ha llamado a la biblioteca. La primera es la 1.
    pub line: Option<u32>,
    /// El paso en el que llegó a su primera línea.
    pub start: Option<u64>,
    pub is_over: bool,
}

/// Desde ese paso, el programa está en esa línea.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Place {
    pub step: u64,
    pub process: u64,
    pub line: u32,
}

#[derive(Clone, Debug)]
struct Program {
    process: u64,
    name: String,
    /// El paso en el que se le vio por primera vez.
    seen: u64,
    start: Option<u64>,
    /// Nada si no está hecho en C.
    text: Option<Text>,
}

#[derive(Clone, Debug)]
struct Text {
    source: String,
    /// La línea de cada instrucción, o cero.
    lines: Vec<u32>,
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Code {
    programs: Vec<Program>,
    /// Los últimos cambios de línea, todos seguidos.
    recent: Vec<Place>,
    /// Por dónde iba cada programa al dejar el procesador: menos detalle, pero de más lejos.
    stops: Vec<Place>,
    /// El que está corriendo, en `programs`, si está hecho en C.
    running: Option<usize>,
    in_user_mode: bool,
}

impl Code {
    /// Se llama después de cada paso: tiene que costar poco.
    pub fn observe(&mut self, machine: &Machine, watch: &Watch) {
        let in_user_mode = machine.hart.privilege == Privilege::User;
        if in_user_mode != self.in_user_mode {
            self.in_user_mode = in_user_mode;
            self.change_hands(machine, watch);
        }
        let Some(program) = self.running.map(|index| &mut self.programs[index]) else {
            return;
        };
        let Some(line) = program.line(machine.hart.pc) else {
            return;
        };
        let place = Place {
            step: machine.steps(),
            process: program.process,
            line,
        };
        // Casi siempre corre uno solo: no hay que buscar mucho.
        let last = last_of(&self.recent, place.process);
        if last.is_some_and(|last| last.line == line) {
            return;
        }
        program.start.get_or_insert(place.step);
        trim(&mut self.recent, MAX_RECENT);
        self.recent.push(place);
    }

    /// El procesador pasa del núcleo a un programa, o al revés.
    fn change_hands(&mut self, machine: &Machine, watch: &Watch) {
        if let Some(index) = self.running.take()
            && let Some(place) = last_of(&self.recent, self.programs[index].process)
        {
            let place = Place {
                step: machine.steps(),
                ..*place
            };
            // Al repetir pasos ya está apuntado.
            if self.stops.last().is_none_or(|last| last.step < place.step) {
                trim(&mut self.stops, MAX_STOPS);
                self.stops.push(place);
            }
        }
        let Some(process) = watch.running(machine) else {
            return;
        };
        let known = self
            .programs
            .iter()
            .rposition(|known| known.process == process.id);
        let index = known.unwrap_or_else(|| {
            trim(&mut self.programs, MAX_PROGRAMS);
            self.programs.push(Program {
                process: process.id,
                name: process.name.as_str().to_owned(),
                seen: machine.steps(),
                start: None,
                text: Text::read(machine, process.page_table),
            });
            self.programs.len() - 1
        });
        self.running = self.programs[index].text.is_some().then_some(index);
    }

    /// Los programas hechos en C, en ese paso: los vivos y, si fue el último en llegar, el que ya ha
    /// acabado. Los cortos no dan tiempo a verlos de otra manera.
    pub fn look(&self, processes: &[ProcessInfo], step: u64) -> Vec<CodeView> {
        let is_alive = |id: u64| {
            let alive = |info: &ProcessInfo| info.id == id && info.state != ProcessState::Finished;
            processes.iter().any(alive)
        };
        let known = || self.programs.iter().filter(|program| program.seen <= step);
        let last = known().map(|program| program.process).max();
        known()
            .filter_map(|program| {
                let is_over = !is_alive(program.process);
                if is_over && last != Some(program.process) {
                    return None;
                }
                Some(CodeView {
                    process: program.process,
                    program: program.name.clone(),
                    source: program.text.as_ref()?.source.clone(),
                    line: self.place(program.process, step).map(|place| place.line),
                    start: program.start,
                    is_over,
                })
            })
            .collect()
    }

    /// Dónde estaba en ese paso. No sirve para antes de lo que se acaba de repetir.
    pub fn place(&self, process: u64, step: u64) -> Option<Place> {
        let last = |places: &[Place]| {
            let known = places.partition_point(|place| place.step <= step);
            last_of(&places[..known], process).copied()
        };
        let both = [last(&self.recent), last(&self.stops)];
        both.into_iter().flatten().max_by_key(|place| place.step)
    }

    /// Los cambios de línea de un programa que se acaban de ver.
    pub fn recent(&self, process: u64) -> impl DoubleEndedIterator<Item = &Place> {
        let own = move |place: &&Place| place.process == process;
        self.recent.iter().filter(own)
    }

    /// Cuándo se vio por primera vez, si está hecho en C.
    pub fn seen(&self, process: u64) -> Option<u64> {
        let program = self
            .programs
            .iter()
            .rev()
            .find(|program| program.process == process)?;
        program.text.as_ref().map(|_| program.seen)
    }

    /// Se va a mirar desde otro momento.
    pub fn restart(&mut self) {
        self.recent.clear();
        self.running = None;
        self.in_user_mode = false;
    }

    /// Lo que pasó después de un paso ya no vale: la máquina ha vuelto a él y va a hacer otra cosa.
    pub fn forget_after(&mut self, step: u64) {
        self.recent.retain(|place| place.step <= step);
        self.stops.retain(|place| place.step <= step);
        self.programs.retain(|program| program.seen <= step);
        self.running = None;
        self.in_user_mode = false;
    }
}

impl Program {
    fn line(&self, address: u64) -> Option<u32> {
        let at = usize::try_from(address.checked_sub(PROGRAM)? / 4).ok()?;
        let line = *self.text.as_ref()?.lines.get(at)?;
        (line > 0).then_some(line)
    }
}

impl Text {
    /// Nada si el programa no lo hizo el compilador de C.
    fn read(machine: &Machine, page_table: u64) -> Option<Text> {
        let pages = mapped_pages(&machine.bus, page_table);
        let own = || pages.iter().filter(|page| page.flags & pte::USER != 0);
        let table = || own().skip_while(|page| page.address != LineTable::ADDRESS);
        let bytes = |page: &MappedPage| machine.bus.ram(page.physical, page.size as usize);
        let length = LineTable::length(bytes(table().next()?)?.first_chunk()?)?;
        let count = length.div_ceil(PAGE_SIZE as usize);
        let contents: Vec<&[u8]> = table().take(count).map(bytes).collect::<Option<_>>()?;
        let contents = contents.concat();
        let table = LineTable::parse(&contents)?;
        let code = own().filter(|page| page.flags & pte::EXECUTE != 0);
        let end = code.map(|page| page.address + page.size).max()?;
        let lines = (PROGRAM..end)
            .step_by(4)
            .map(|address| table.line(address).unwrap_or_default());
        Some(Text {
            source: table.source().to_owned(),
            lines: lines.collect(),
        })
    }
}

fn last_of(places: &[Place], process: u64) -> Option<&Place> {
    places.iter().rev().find(|place| place.process == process)
}
