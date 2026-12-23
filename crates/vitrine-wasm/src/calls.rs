//! Lo que los programas piden al núcleo, visto desde la máquina: el número y los argumentos están
//! en los registros en el momento del `ecall`, y el resultado cuando el programa sigue.

use abi::{MAX_ARGUMENTS, call};
use rv64_core::mmu::{PAGE_SIZE, pte};
use rv64_core::{Machine, mapped_pages};
use serde::Serialize;

const A0: usize = 10;
const A7: usize = 17;
/// Lo que se enseña de un texto largo.
const TEXT_LENGTH: u64 = 48;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CallKind {
    Call,
    /// El programa ha hecho algo que no puede.
    Fault,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Call {
    pub kind: CallKind,
    pub step: u64,
    /// En tics de la máquina desde que se encendió.
    pub time: u64,
    pub process: u64,
    pub program: String,
    /// El nombre de la llamada o del fallo.
    pub name: String,
    pub arguments: String,
    /// Aún no lo hay si el programa sigue esperando.
    pub result: Option<i64>,
    #[serde(skip)]
    pub(crate) result_step: Option<u64>,
}

/// Lee los registros de un programa que acaba de hacer `ecall`. Devuelve nombre y argumentos.
pub(crate) fn describe(machine: &Machine) -> (String, String) {
    let argument = |index: usize| machine.hart.register(A0 + index);
    let number = machine.hart.register(A7) as usize;
    let name = number
        .checked_sub(1)
        .and_then(|index| call::NAMES.get(index))
        .map_or_else(|| format!("#{number}"), |name| (*name).to_owned());
    let arguments = match number {
        call::EXIT | call::WAIT | call::KILL | call::FILE_INFO | call::PROCESS_INFO => {
            argument(0).to_string()
        }
        call::SLEEP => format!("{} ms", argument(0)),
        call::WRITE => quoted(machine, argument(0), argument(1)),
        call::READ => String::new(),
        call::SPAWN => {
            let text = quoted(machine, argument(1), argument(2).min(MAX_ARGUMENTS as u64));
            format!("{}, {text}", argument(0))
        }
        call::FILE_READ => format!("{}, {}", argument(0), argument(1)),
        _ => String::new(),
    };
    (name, arguments)
}

pub(crate) fn result(machine: &Machine) -> i64 {
    machine.hart.register(A0) as i64
}

/// El texto que hay en la memoria del programa, entre comillas y sin saltos de línea.
fn quoted(machine: &Machine, address: u64, length: u64) -> String {
    let bytes = read(machine, address, length.min(TEXT_LENGTH));
    let mut text = String::from("\"");
    for character in String::from_utf8_lossy(&bytes).chars() {
        match character {
            '\n' => text.push('↵'),
            character if character.is_control() => text.push('·'),
            character => text.push(character),
        }
    }
    text.push('"');
    if length > TEXT_LENGTH {
        text.push('…');
    }
    text
}

fn read(machine: &Machine, address: u64, length: u64) -> Vec<u8> {
    let Some(root) = machine.hart.csrs.page_table_root() else {
        return Vec::new();
    };
    let pages = mapped_pages(&machine.bus, root * PAGE_SIZE);
    (0..length)
        .map_while(|offset| {
            let address = address.checked_add(offset)?;
            let page = pages.iter().find(|page| {
                page.flags & pte::USER != 0
                    && (page.address..page.address + page.size).contains(&address)
            })?;
            let physical = page.physical + address - page.address;
            machine.bus.ram(physical, 1).map(|bytes| bytes[0])
        })
        .collect()
}
