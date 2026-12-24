//! Quién tiene el procesador en cada momento. Se sabe mirando la máquina: qué tabla de páginas usa
//! cuando está en modo usuario, y a qué proceso pertenece según la lista que el núcleo deja en
//! memoria.

use abi::{MAX_PROCESSES, ProcessInfo, ProcessState};
use rv64_core::mmu::PAGE_SIZE;
use rv64_core::{Event, Exception, Machine, Privilege, Trap};
use serde::Serialize;

use crate::calls::{self, Call, CallKind};

/// Por debajo de esto, que el núcleo se meta en medio no corta el turno de un programa.
const MERGE_TICKS: u64 = 5_000;
const MAX_TURNS: usize = 20_000;
const MAX_CALLS: usize = 5_000;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Turn {
    pub process: u64,
    pub program: String,
    /// En tics de la máquina.
    pub start: u64,
    pub end: u64,
    #[serde(skip)]
    step: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessView {
    pub id: u64,
    pub name: String,
    pub parent: u64,
    pub state: &'static str,
    pub pages: u64,
    pub cpu_ticks: u64,
}

/// Va mirando cada paso y apunta lo que interesa.
#[derive(Clone, Debug)]
pub(crate) struct Watch {
    /// Dirección de `PROCESS_LIST` en el núcleo.
    list: u64,
    turns: Vec<Turn>,
    calls: Vec<Call>,
    in_user_mode: bool,
}

impl Watch {
    pub fn new(list: u64) -> Watch {
        Watch {
            list,
            turns: Vec::new(),
            calls: Vec::new(),
            in_user_mode: false,
        }
    }

    pub fn processes(&self, machine: &Machine) -> Vec<ProcessInfo> {
        let list = machine
            .bus
            .ram(self.list, ProcessInfo::SIZE * MAX_PROCESSES);
        let (slots, _) = list.unwrap_or_default().as_chunks();
        slots
            .iter()
            .map(ProcessInfo::from_bytes)
            .filter(|process| process.state != ProcessState::Free)
            .collect()
    }

    /// El programa que está corriendo, si no está el núcleo.
    pub fn running(&self, machine: &Machine) -> Option<ProcessInfo> {
        if machine.hart.privilege != Privilege::User {
            return None;
        }
        let table = machine.hart.csrs.page_table_root()? * PAGE_SIZE;
        self.processes(machine)
            .into_iter()
            .find(|process| process.page_table == table)
    }

    pub fn observe(&mut self, machine: &Machine, event: Event) {
        let in_user_mode = machine.hart.privilege == Privilege::User;
        if in_user_mode == self.in_user_mode {
            return;
        }
        self.in_user_mode = in_user_mode;
        let now = machine.bus.clint.mtime;
        if in_user_mode {
            self.enter(machine, now);
        } else {
            if let Some(turn) = self.turns.last_mut() {
                turn.end = now;
            }
            if let Event::Trapped {
                trap: Trap::Exception(exception),
                ..
            } = event
            {
                self.note(machine, exception, now);
            }
        }
    }

    fn enter(&mut self, machine: &Machine, now: u64) {
        let Some(process) = self.running(machine) else {
            return;
        };
        let step = machine.steps();
        // Si tenía una llamada a medias, esta es la vuelta.
        let waiting = |call: &&mut Call| call.process == process.id;
        if let Some(call) = self.calls.iter_mut().rev().find(waiting)
            && call.result_step.is_none()
        {
            call.result = Some(calls::result(machine, call.number));
            call.result_step = Some(step);
        }
        match self.turns.last_mut() {
            Some(turn) if turn.process == process.id && now - turn.end < MERGE_TICKS => {
                turn.end = now;
            }
            _ => {
                trim(&mut self.turns, MAX_TURNS);
                self.turns.push(Turn {
                    process: process.id,
                    program: process.name.as_str().to_owned(),
                    start: now,
                    end: now,
                    step,
                });
            }
        }
    }

    fn note(&mut self, machine: &Machine, exception: Exception, now: u64) {
        // Aún no ha corrido nada del núcleo: la tabla y los registros son los del programa.
        let table = machine.hart.csrs.page_table_root().unwrap_or_default() * PAGE_SIZE;
        let processes = self.processes(machine);
        let Some(process) = processes.iter().find(|process| process.page_table == table) else {
            return;
        };
        let (kind, (number, name, arguments)) = match exception {
            Exception::EnvironmentCall(_) => (CallKind::Call, calls::describe(machine)),
            _ => {
                let address = format!("{:#x}", exception.value());
                (
                    CallKind::Fault,
                    (0, fault_name(exception).to_owned(), address),
                )
            }
        };
        trim(&mut self.calls, MAX_CALLS);
        self.calls.push(Call {
            kind,
            step: machine.steps(),
            time: now,
            process: process.id,
            program: process.name.as_str().to_owned(),
            name,
            arguments,
            result: None,
            number,
            result_step: None,
        });
    }

    /// Los turnos entre dos momentos. El que está en marcha llega hasta `now`.
    pub fn turns(&self, from: u64, now: u64) -> Vec<Turn> {
        let first = self.turns.partition_point(|turn| turn.end < from);
        self.turns[first..]
            .iter()
            .take_while(|turn| turn.start <= now)
            .map(|turn| Turn {
                end: turn.end.min(now),
                ..turn.clone()
            })
            .collect()
    }

    /// Las últimas llamadas que se han hecho hasta ese paso, la más reciente al final.
    pub fn calls(&self, step: u64, count: usize) -> Vec<Call> {
        let known = self.calls.partition_point(|call| call.step <= step);
        self.calls[known.saturating_sub(count)..known]
            .iter()
            .map(|call| {
                let mut call = call.clone();
                if call.result_step.is_some_and(|at| at > step) {
                    call.result = None;
                    call.result_step = None;
                }
                call
            })
            .collect()
    }

    /// El paso de la última llamada anterior a `step`.
    pub fn call_before(&self, step: u64) -> Option<u64> {
        let known = self.calls.partition_point(|call| call.step < step);
        self.calls[..known].last().map(|call| call.step)
    }

    pub fn call_after(&self, step: u64) -> Option<u64> {
        let known = self.calls.partition_point(|call| call.step <= step);
        self.calls.get(known).map(|call| call.step)
    }

    /// Olvida lo que pasó después de un paso: la máquina ha vuelto a él y va a hacer otra cosa.
    pub fn forget_after(&mut self, machine: &Machine) {
        let step = machine.steps();
        self.in_user_mode = machine.hart.privilege == Privilege::User;
        self.turns.retain(|turn| turn.step <= step);
        if let Some(turn) = self.turns.last_mut() {
            turn.end = turn.end.min(machine.bus.clint.mtime);
        }
        self.calls.retain(|call| call.step <= step);
        for call in &mut self.calls {
            if call.result_step.is_some_and(|at| at > step) {
                call.result = None;
                call.result_step = None;
            }
        }
    }
}

/// Hace sitio de golpe, para no mover la lista entera cada vez.
pub(crate) fn trim<T>(list: &mut Vec<T>, max: usize) {
    if list.len() >= max {
        list.drain(..max / 4);
    }
}

fn fault_name(exception: Exception) -> &'static str {
    match exception {
        Exception::InstructionMisaligned(_) => "misaligned instruction",
        Exception::IllegalInstruction(_) => "illegal instruction",
        Exception::Breakpoint(_) => "breakpoint",
        Exception::LoadMisaligned(_) | Exception::StoreMisaligned(_) => "misaligned access",
        Exception::InstructionAccessFault(_)
        | Exception::LoadAccessFault(_)
        | Exception::StoreAccessFault(_) => "access fault",
        Exception::InstructionPageFault(_)
        | Exception::LoadPageFault(_)
        | Exception::StorePageFault(_) => "page fault",
        Exception::EnvironmentCall(_) => "system call",
    }
}

impl From<ProcessInfo> for ProcessView {
    fn from(process: ProcessInfo) -> ProcessView {
        ProcessView {
            id: process.id,
            name: process.name.as_str().to_owned(),
            parent: process.parent,
            state: process.state.name(),
            pages: process.pages,
            cpu_ticks: process.cpu_ticks,
        }
    }
}
