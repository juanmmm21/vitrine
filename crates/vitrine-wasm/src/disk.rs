//! De quién es cada bloque del disco y qué se acaba de leer o escribir.

use journaled_fs::inspect::{BlockUse, inspect};
use journaled_fs::{BLOCK_SIZE, Kind};
use rv64_core::Disk;
use rv64_core::disk::{AccessKind, SECTOR_SIZE};
use serde::Serialize;

const SECTORS_PER_BLOCK: u64 = (BLOCK_SIZE / SECTOR_SIZE) as u64;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum BlockKind {
    Free,
    Superblock,
    Journal,
    Bitmap,
    Inodes,
    Data,
    /// La lista de bloques de un fichero grande.
    Index,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Touch {
    Read,
    Written,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockView {
    pub usage: BlockKind,
    /// Su posición en `DiskView::files`.
    pub file: Option<usize>,
    /// Lo último que se ha hecho con él, si hace poco.
    pub touch: Option<Touch>,
    /// Lo nuevo está solo en la caché del disco. Un corte de corriente se lo lleva, y si el cambio
    /// estaba terminado, el diario lo vuelve a poner.
    pub unsaved: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileView {
    pub path: String,
    pub is_directory: bool,
    pub size: u64,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskView {
    pub blocks: Vec<BlockView>,
    pub files: Vec<FileView>,
    /// El último fichero que se ha leído o escrito.
    pub last_file: Option<usize>,
}

/// Lo de antes de `since`, en tics, ya no es reciente. Vacío si en el disco no hay nada que
/// entender.
pub(crate) fn look(disk: &Disk, since: u64) -> DiskView {
    let contents = disk.contents();
    let Ok(report) = inspect(contents) else {
        return DiskView::default();
    };
    let mut blocks: Vec<BlockView> = report
        .blocks
        .iter()
        .map(|block| {
            let (usage, file) = match *block {
                BlockUse::Free => (BlockKind::Free, None),
                BlockUse::Superblock => (BlockKind::Superblock, None),
                BlockUse::Journal => (BlockKind::Journal, None),
                BlockUse::Bitmap => (BlockKind::Bitmap, None),
                BlockUse::Inodes => (BlockKind::Inodes, None),
                BlockUse::Data(file) => (BlockKind::Data, Some(file)),
                BlockUse::Index(file) => (BlockKind::Index, Some(file)),
            };
            BlockView {
                usage,
                file,
                touch: None,
                unsaved: false,
            }
        })
        .collect();

    let saved = disk.after_power_cut();
    let (now, _) = contents.as_chunks::<BLOCK_SIZE>();
    let (saved, _) = saved.as_chunks::<BLOCK_SIZE>();
    for (block, (now, saved)) in blocks.iter_mut().zip(now.iter().zip(saved)) {
        block.unsaved = now != saved;
    }

    let mut last_file = None;
    for access in disk.accesses() {
        let touch = match access.kind {
            AccessKind::Read => Touch::Read,
            AccessKind::Write => Touch::Written,
            AccessKind::Flush => continue,
        };
        let first = access.sector / SECTORS_PER_BLOCK;
        let end = (access.sector + access.sectors).div_ceil(SECTORS_PER_BLOCK);
        for block in first..end {
            let Some(block) = blocks.get_mut(block as usize) else {
                continue;
            };
            last_file = block
                .file
                .filter(|file| report.files[*file].kind == Kind::File)
                .or(last_file);
            if access.time >= since {
                block.touch = Some(touch);
            }
        }
    }

    DiskView {
        blocks,
        files: report
            .files
            .into_iter()
            .map(|file| FileView {
                path: file.path,
                is_directory: file.kind == Kind::Directory,
                size: file.size,
            })
            .collect(),
        last_file,
    }
}
