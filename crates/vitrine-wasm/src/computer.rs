//! La máquina encendida, con su pasado y alguien mirando.

use rv64_core::elf::{ElfError, ElfImage};
use rv64_core::machine::MachineError;
use rv64_core::{Disk, Event, Machine, Network, PowerOff, Privilege, Stop, Timeline};
use serde::Serialize;
use thiserror::Error;

use crate::calls::Call;
use crate::disk::{self, DiskView};
use crate::memory::{self, MemoryView};
use crate::network::{self, NetworkView};
use crate::watch::{ProcessView, Turn, Watch};

const RAM: usize = 128 << 20;
/// Un disco puede llegar sin los ceros del final.
const DISK: usize = 2 << 20;
/// Lo que abarca la tira del procesador: 300 ms de la máquina.
const WINDOW_TICKS: u64 = 3_000_000;
const VISIBLE_CALLS: usize = 60;
/// Tope para buscar la siguiente llamada: un programa puede no hacer ninguna.
const MAX_SEARCH: u64 = 20_000_000;
/// Con esto pregunta un programa dónde está el cursor.
const CURSOR_QUESTION: &[u8] = b"\x1b[6n";

#[derive(Debug, Error)]
pub enum ComputerError {
    #[error("the kernel cannot be read: {0}")]
    Kernel(#[from] ElfError),
    #[error("the kernel does not fit: {0}")]
    Machine(#[from] MachineError),
    #[error("the kernel has no symbol {0}")]
    MissingSymbol(&'static str),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Power {
    On,
    Off,
    /// El núcleo se ha apagado con un error.
    Failed,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pace {
    OnTime,
    /// Se han acabado los pasos antes que el tiempo.
    Behind,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub power: Power,
    pub step: u64,
    /// El tramo de pasos al que se puede ir.
    pub start: u64,
    pub end: u64,
    /// En tics de la máquina.
    pub time: u64,
    pub window: u64,
    /// Quién tiene el procesador: `user`, `kernel` o `asleep`.
    pub mode: &'static str,
    /// El programa que corre, o cero.
    pub running: u64,
    pub pc: u64,
    pub printed: usize,
    pub processes: Vec<ProcessView>,
    pub turns: Vec<Turn>,
    pub calls: Vec<Call>,
}

#[derive(Clone, Debug)]
pub struct Computer {
    timeline: Timeline,
    watch: Watch,
    kernel_end: u64,
    /// Dirección de `NETWORK` en el núcleo.
    network: u64,
    /// Filas y columnas de la terminal.
    terminal_size: (u16, u16),
}

impl Computer {
    /// La máquina encendida, con ese núcleo, ese disco y una tarjeta de red con esa dirección.
    pub fn new(kernel: &[u8], mut disk: Vec<u8>, mac: [u8; 6]) -> Result<Computer, ComputerError> {
        let image = ElfImage::parse(kernel)?;
        let symbol = |name: &'static str| {
            image
                .symbol(name)?
                .ok_or(ComputerError::MissingSymbol(name))
        };
        let watch = Watch::new(symbol("PROCESS_LIST")?);
        let kernel_end = symbol("__kernel_end")?;
        let network = symbol("NETWORK")?;
        let mut machine = Machine::new(RAM);
        machine.load(&image)?;
        disk.resize(disk.len().max(DISK), 0);
        machine.bus.insert_disk(Disk::new(disk));
        machine.bus.insert_network(Network::new(mac));
        Ok(Computer {
            timeline: Timeline::new(machine),
            watch,
            kernel_end,
            network,
            terminal_size: (24, 80),
        })
    }

    pub fn machine(&self) -> &Machine {
        self.timeline.machine()
    }

    /// Lo escrito en la terminal desde esa posición.
    pub fn printed(&self, start: usize) -> &[u8] {
        self.timeline.printed().get(start..).unwrap_or_default()
    }

    pub fn power(&self) -> Power {
        match self.machine().power_off() {
            None => Power::On,
            Some(PowerOff::Success | PowerOff::Reset) => Power::Off,
            Some(PowerOff::Failure(_)) => Power::Failed,
        }
    }

    /// Teclea. Si se había vuelto atrás, la historia sigue desde aquí.
    pub fn type_in(&mut self, bytes: &[u8]) {
        self.branch();
        self.timeline.type_in(bytes);
    }

    /// Llega una trama por el cable. Apagada, se pierde.
    pub fn receive_frame(&mut self, frame: &[u8]) {
        if self.power() == Power::On {
            self.branch();
            self.timeline.receive_frame(frame);
        }
    }

    /// Lo que ha salido al cable desde la última vez. Volver a pasar por un momento no lo repite.
    pub fn take_frames(&mut self) -> Vec<Vec<u8>> {
        self.timeline.take_frames()
    }

    /// Lo que mide la terminal desde ahora. El programa que la use entera lo pregunta al empezar.
    pub fn set_terminal_size(&mut self, rows: u16, columns: u16) {
        self.terminal_size = (rows, columns);
    }

    /// Avanza `ticks` del reloj de la máquina, o hasta gastar `max_steps`.
    pub fn advance(&mut self, ticks: u64, max_steps: u64) -> Pace {
        self.branch();
        let target = self.time().saturating_add(ticks);
        let limit = self.machine().steps().saturating_add(max_steps);
        while self.time() < target && self.power() == Power::On {
            let left = limit.saturating_sub(self.machine().steps());
            if left == 0 {
                return Pace::Behind;
            }
            let ticks = target - self.time();
            // El reloj avanza un tic cada diez pasos.
            if self.run(left.min(ticks.saturating_mul(10))) == Stop::Waiting {
                let ticks = target.saturating_sub(self.time());
                let alarm = self.machine().ticks_until_timer().unwrap_or(u64::MAX);
                self.timeline.advance_clock(ticks.min(alarm));
            }
        }
        Pace::OnTime
    }

    /// Una instrucción. Si se había vuelto atrás, es la misma que se dio entonces.
    pub fn step(&mut self) {
        let step = self.machine().steps();
        if step < self.timeline.end() {
            self.timeline.go_to(step + 1);
            return;
        }
        self.wake_up();
        self.run(1);
    }

    /// Hasta la siguiente llamada al sistema o el siguiente fallo de un programa.
    pub fn next_event(&mut self) {
        let step = self.machine().steps();
        if step < self.timeline.end() {
            let known = self.watch.call_after(step);
            self.timeline.go_to(known.unwrap_or(self.timeline.end()));
            if known.is_some() {
                return;
            }
        }
        let mut left = MAX_SEARCH;
        while left > 0 && self.power() == Power::On {
            let before = self.machine().steps();
            let known = self.watch.calls(u64::MAX, 1);
            // De uno en uno: hay que parar justo en el paso de la llamada.
            let stop = self.run(1);
            if self.watch.calls(u64::MAX, 1) != known
                && self.machine().hart.privilege != Privilege::User
            {
                return;
            }
            if stop == Stop::Waiting && !self.wake_up() {
                return;
            }
            left -= self.machine().steps() - before;
        }
    }

    /// Vuelve a la llamada anterior.
    pub fn previous_event(&mut self) {
        let step = self.machine().steps();
        let target = self
            .watch
            .call_before(step)
            .unwrap_or(self.timeline.start());
        self.timeline.go_to(target);
    }

    /// Va a cualquier paso conocido, sin olvidar los demás.
    pub fn go_to(&mut self, step: u64) {
        self.timeline.go_to(step);
    }

    pub fn view(&self) -> View {
        let machine = self.machine();
        let running = self.watch.running(machine).map_or(0, |process| process.id);
        let step = machine.steps();
        let time = self.time();
        View {
            power: self.power(),
            step,
            start: self.timeline.start(),
            end: self.timeline.end(),
            time,
            window: WINDOW_TICKS,
            mode: match machine.hart.privilege {
                Privilege::User => "user",
                _ if machine.hart.is_waiting() => "asleep",
                _ => "kernel",
            },
            running,
            pc: machine.hart.pc,
            printed: self.timeline.printed().len(),
            processes: self
                .watch
                .processes(machine)
                .into_iter()
                .map(ProcessView::from)
                .collect(),
            turns: self.watch.turns(time.saturating_sub(WINDOW_TICKS), time),
            calls: self.watch.calls(step, VISIBLE_CALLS),
        }
    }

    pub fn memory(&self) -> MemoryView {
        let machine = self.machine();
        memory::look(
            &machine.bus,
            &self.watch.processes(machine),
            self.kernel_end,
        )
    }

    pub fn disk(&self) -> DiskView {
        let since = self.time().saturating_sub(WINDOW_TICKS);
        let disk = self.machine().bus.disk();
        disk.map_or_else(DiskView::default, |disk| disk::look(disk, since))
    }

    pub fn network(&self) -> NetworkView {
        network::look(self.machine(), self.network)
    }

    /// Lo que quedaría en el disco si se cortara la corriente ahora mismo.
    pub fn disk_after_power_cut(&self) -> Vec<u8> {
        let disk = self.machine().bus.disk();
        disk.map_or_else(Vec::new, Disk::after_power_cut)
    }

    /// El reloj de la máquina, en tics.
    pub fn time(&self) -> u64 {
        self.machine().bus.clint.mtime
    }

    fn run(&mut self, budget: u64) -> Stop {
        let watch = &mut self.watch;
        let before = self.timeline.printed().len();
        let stop = self
            .timeline
            .run(budget, |machine: &Machine, event: Event| {
                watch.observe(machine, event)
            });
        // La pregunta puede haber empezado en la vuelta anterior.
        let start = before.saturating_sub(CURSOR_QUESTION.len() - 1);
        let mut new = self.timeline.printed()[start..].windows(CURSOR_QUESTION.len());
        if new.any(|text| text == CURSOR_QUESTION) {
            self.answer_cursor();
            // Aunque se hubiera dormido, ya tiene qué hacer.
            if stop == Stop::Waiting {
                return Stop::Budget;
            }
        }
        stop
    }

    /// Los programas mandan antes el cursor al final, así que está en la última esquina. Se
    /// contesta aquí y no en la página: es una entrada más, y al volver atrás se repite igual.
    fn answer_cursor(&mut self) {
        let (rows, columns) = self.terminal_size;
        let answer = format!("\x1b[{rows};{columns}R");
        self.timeline.type_in(answer.as_bytes());
    }

    /// Si la máquina duerme, adelanta el reloj hasta que algo la despierte.
    fn wake_up(&mut self) -> bool {
        if !self.machine().hart.is_waiting() {
            return true;
        }
        match self.machine().ticks_until_timer() {
            Some(ticks) => {
                self.timeline.advance_clock(ticks);
                true
            }
            None => false,
        }
    }

    /// Si se había vuelto atrás, lo que se vio después ya no vale.
    fn branch(&mut self) {
        if self.machine().steps() < self.timeline.end() {
            self.watch.forget_after(self.timeline.machine());
            // Entre la pregunta y la respuesta: la que había se olvida con el resto.
            if self.timeline.printed().ends_with(CURSOR_QUESTION) {
                self.answer_cursor();
            }
        }
    }
}
