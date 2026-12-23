//! De quién es cada marco de la memoria física, siguiendo las tablas de páginas de cada proceso.

use abi::ProcessInfo;
use rv64_core::mmu::{PAGE_SIZE, pte};
use rv64_core::{Bus, MappedPage, RAM_BASE, mapped_pages};
use serde::Serialize;

/// La entrada de la tabla raíz de la que cuelga la memoria de un programa.
const USER_ENTRY: u64 = 1;
/// Los marcos se enseñan por filas completas.
const FRAMES_PER_ROW: usize = 32;
const MIN_ROWS: usize = 8;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum FrameUse {
    Free,
    Kernel,
    /// Tabla de páginas de un proceso.
    Table,
    Code,
    /// Datos que no se pueden cambiar.
    Constants,
    Data,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Frame {
    pub usage: FrameUse,
    /// Cero si no es de ningún proceso.
    pub process: u64,
    /// Dónde lo ve su dueño.
    pub address: Option<u64>,
}

/// Páginas seguidas de un proceso con el mismo uso.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Region {
    pub process: u64,
    pub start: u64,
    pub end: u64,
    pub usage: FrameUse,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryView {
    /// Desde el principio de la RAM y hasta un poco más allá del último ocupado.
    pub frames: Vec<Frame>,
    pub regions: Vec<Region>,
    pub total_frames: usize,
}

const FREE: Frame = Frame {
    usage: FrameUse::Free,
    process: 0,
    address: None,
};

/// `kernel_end` es la primera dirección detrás del núcleo.
pub(crate) fn look(bus: &Bus, processes: &[ProcessInfo], kernel_end: u64) -> MemoryView {
    let mut view = MemoryView {
        total_frames: bus.ram_size() / PAGE_SIZE as usize,
        ..MemoryView::default()
    };
    let kernel_frames = frame_of(kernel_end).unwrap_or_default();
    view.frames = vec![
        Frame {
            usage: FrameUse::Kernel,
            ..FREE
        };
        kernel_frames.min(view.total_frames)
    ];
    for process in processes.iter().filter(|process| process.page_table != 0) {
        for table in tables(bus, process.page_table) {
            view.claim(table, process.id, FrameUse::Table, None);
        }
        for page in mapped_pages(bus, process.page_table) {
            if page.flags & pte::USER != 0 {
                view.add_page(&page, process.id);
            }
        }
    }
    let rows = (view.frames.len() / FRAMES_PER_ROW + 2).max(MIN_ROWS);
    view.frames
        .resize((rows * FRAMES_PER_ROW).min(view.total_frames), FREE);
    view
}

impl MemoryView {
    fn add_page(&mut self, page: &MappedPage, process: u64) {
        let usage = if page.flags & pte::EXECUTE != 0 {
            FrameUse::Code
        } else if page.flags & pte::WRITE != 0 {
            FrameUse::Data
        } else {
            FrameUse::Constants
        };
        self.claim(page.physical, process, usage, Some(page.address));
        match self.regions.last_mut() {
            Some(region)
                if region.process == process
                    && region.end == page.address
                    && region.usage == usage =>
            {
                region.end += page.size;
            }
            _ => self.regions.push(Region {
                process,
                start: page.address,
                end: page.address + page.size,
                usage,
            }),
        }
    }

    fn claim(&mut self, physical: u64, process: u64, usage: FrameUse, address: Option<u64>) {
        let Some(index) = frame_of(physical).filter(|index| *index < self.total_frames) else {
            return;
        };
        if self.frames.len() <= index {
            self.frames.resize(index + 1, FREE);
        }
        self.frames[index] = Frame {
            usage,
            process,
            address,
        };
    }
}

fn frame_of(physical: u64) -> Option<usize> {
    let offset = physical.checked_sub(RAM_BASE)?;
    usize::try_from(offset / PAGE_SIZE).ok()
}

/// Los marcos que un proceso gasta en tablas: la raíz y las que cuelgan de su parte. El resto de la
/// raíz lleva a las del núcleo, que son de todos.
fn tables(bus: &Bus, root: u64) -> Vec<u64> {
    let mut found = vec![root];
    if let Some(middle) = next_table(bus, root + USER_ENTRY * 8) {
        found.push(middle);
        found.extend((0..PAGE_SIZE / 8).filter_map(|index| next_table(bus, middle + index * 8)));
    }
    found
}

fn next_table(bus: &Bus, entry: u64) -> Option<u64> {
    let (bytes, _) = bus.ram(entry, 8)?.split_first_chunk()?;
    let entry = u64::from_le_bytes(*bytes);
    let is_table = entry & pte::VALID != 0 && entry & (pte::READ | pte::EXECUTE) == 0;
    is_table.then_some((entry >> pte::PPN_SHIFT) * PAGE_SIZE)
}
