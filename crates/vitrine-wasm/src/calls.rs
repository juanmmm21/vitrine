//! Lo que los programas piden al núcleo, visto desde la máquina: el número y los argumentos están
//! en los registros en el momento del `ecall`, y el resultado cuando el programa sigue.

use abi::{Ipv4Address, MAX_ARGUMENTS, MAX_PATH, call};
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
    pub result: Option<String>,
    #[serde(skip)]
    pub(crate) number: usize,
    #[serde(skip)]
    pub(crate) result_step: Option<u64>,
}

/// Lee los registros de un programa que acaba de hacer `ecall`. Devuelve el número de la llamada,
/// su nombre y los argumentos.
pub(crate) fn describe(machine: &Machine) -> (usize, String, String) {
    let argument = |index: usize| machine.hart.register(A0 + index);
    let number = machine.hart.register(A7) as usize;
    let name = number
        .checked_sub(1)
        .and_then(|index| call::NAMES.get(index))
        .map_or_else(|| format!("#{number}"), |name| (*name).to_owned());
    let text =
        |index: usize, limit: u64| quoted(machine, argument(index), argument(index + 1).min(limit));
    let path = |index: usize| text(index, MAX_PATH as u64);
    let first = argument(0);
    let arguments = match number {
        call::EXIT | call::WAIT | call::KILL | call::PROCESS_INFO | call::KEEP_CONTROL_C => {
            first.to_string()
        }
        call::SLEEP => format!("{first} ms"),
        call::WRITE => text(0, u64::MAX),
        call::READ if argument(2) != u64::MAX => format!("{} ms", argument(2)),
        call::SPAWN => {
            let mut arguments = path(0);
            if argument(3) != 0 {
                arguments += &format!(", {}", text(2, MAX_ARGUMENTS as u64));
            }
            if argument(5) != 0 {
                arguments += &format!(", > {}", file(argument(5)));
            }
            arguments
        }
        call::OPEN | call::CREATE | call::REMOVE | call::SET_DIRECTORY => path(0),
        call::RENAME => format!("{}, {}", path(0), path(2)),
        call::FILE_INFO => file(first),
        call::FILE_READ => format!("{}, {}, {}", file(first), argument(1), argument(3)),
        call::FILE_WRITE => {
            format!("{}, {}, {}", file(first), argument(1), text(2, u64::MAX))
        }
        call::RESIZE | call::ENTRY => format!("{}, {}", file(first), argument(1)),
        call::CONNECT => format!("{}:{}", address(first), argument(1)),
        call::LISTEN | call::SOCKET_INFO => first.to_string(),
        call::ACCEPT | call::CLOSE | call::RECEIVE => file(first),
        call::SEND => format!("{}, {}", file(first), text(1, u64::MAX)),
        call::PING => address(first),
        call::WAIT_INPUT if argument(1) != u64::MAX => {
            format!("{}, {} ms", file(first), argument(1))
        }
        call::WAIT_INPUT => file(first),
        _ => String::new(),
    };
    (number, name, arguments)
}

/// Lo que contesta el núcleo a esa llamada.
pub(crate) fn result(machine: &Machine, number: usize) -> String {
    let value = machine.hart.register(A0);
    // El programa es de 64 bits, y esto puede no serlo.
    let code = value.wrapping_neg();
    match usize::try_from(code).map(|code| abi::decode(code.wrapping_neg())) {
        Ok(Err(error)) => error.to_string(),
        _ if matches!(
            number,
            call::OPEN | call::CREATE | call::CONNECT | call::LISTEN | call::ACCEPT
        ) =>
        {
            file(value)
        }
        _ if number == call::PING => format!("{value} µs"),
        _ => value.to_string(),
    }
}

/// El número de un fichero lleva arriba cuántas veces se ha usado su sitio: aquí sobra.
fn file(number: u64) -> String {
    format!("#{}", number as u32)
}

fn address(bits: u64) -> String {
    Ipv4Address::from_bits(bits as u32).to_string()
}

/// El texto que hay en la memoria del programa, entre comillas y sin saltos de línea.
fn quoted(machine: &Machine, address: u64, length: u64) -> String {
    printable(&read(machine, address, length.min(TEXT_LENGTH)), length)
}

/// El principio de unos bytes que miden `length`, entre comillas y sin saltos de línea.
pub(crate) fn printable(bytes: &[u8], length: u64) -> String {
    let bytes = &bytes[..bytes.len().min(TEXT_LENGTH as usize)];
    let mut text = String::from("\"");
    for character in String::from_utf8_lossy(bytes).chars() {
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
