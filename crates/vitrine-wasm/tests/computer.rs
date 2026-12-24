//! El ordenador entero, con el núcleo de verdad: hay que pasar antes `scripts/build-system.sh`.

use std::path::PathBuf;

use vitrine_wasm::{BlockKind, CallKind, Computer, DiskView, FrameUse, Pace, Power, Touch, View};

const STEPS: u64 = 1_000_000_000;
const MILLISECOND: u64 = 10_000;
const MAC: [u8; 6] = [2, 0, 0, 0, 0, 1];

fn published(name: &str) -> Result<Vec<u8>, String> {
    let public = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../web/public");
    let path = public.join(name);
    std::fs::read(&path).map_err(|error| format!("{}: {error}", path.display()))
}

fn boot() -> Result<Computer, String> {
    boot_with(published("disk.img")?)
}

fn boot_with(disk: Vec<u8>) -> Result<Computer, String> {
    let kernel = published("kernel.elf")?;
    let mut computer = Computer::new(&kernel, disk, MAC).map_err(|error| error.to_string())?;
    computer.advance(50 * MILLISECOND, STEPS);
    screen(&computer)
        .ends_with("$ ")
        .then_some(computer)
        .ok_or("la terminal no ha arrancado".into())
}

fn screen(computer: &Computer) -> String {
    String::from_utf8_lossy(computer.printed(0)).replace("\r\n", "\n")
}

fn type_and_wait(computer: &mut Computer, keys: &str, milliseconds: u64) {
    computer.type_in(keys.as_bytes());
    computer.advance(milliseconds * MILLISECOND, STEPS);
}

fn names(view: &View) -> Vec<&str> {
    view.processes
        .iter()
        .map(|process| process.name.as_str())
        .collect()
}

#[test]
fn it_turns_on_answers_and_turns_off() {
    let mut computer = boot().unwrap();
    assert_eq!(names(&computer.view()), ["shell"]);
    assert_eq!(computer.view().mode, "asleep");
    type_and_wait(&mut computer, "ls\r", 50);
    assert!(screen(&computer).contains("welcome.txt"));
    type_and_wait(&mut computer, "exit\r", 50);
    assert_eq!(computer.view().power, Power::Off);
    // Apagada no pasa el tiempo.
    let time = computer.view().time;
    assert_eq!(computer.advance(1000 * MILLISECOND, STEPS), Pace::OnTime);
    assert_eq!(computer.view().time, time);
}

#[test]
fn time_passes_at_the_pace_it_is_given() {
    let mut computer = boot().unwrap();
    // Al encenderse se despierta varias veces, mientras busca su dirección en la red.
    computer.advance(3000 * MILLISECOND, STEPS);
    let before = computer.view();
    computer.advance(5000 * MILLISECOND, STEPS);
    let after = computer.view();
    assert_eq!(after.time - before.time, 5000 * MILLISECOND);
    assert!(after.step - before.step < 10, "dormida no gasta pasos");
    type_and_wait(&mut computer, "count 2\r", 1500);
    assert!(screen(&computer).ends_with("count 2\ncount: 1\n"));
    type_and_wait(&mut computer, "", 600);
    assert!(screen(&computer).ends_with("count: 2\n/home $ "));
    // Ocupada, puede que no dé tiempo.
    computer.type_in(b"primes\r");
    assert_eq!(
        computer.advance(1000 * MILLISECOND, 1_000_000),
        Pace::Behind
    );
}

#[test]
fn the_processor_strip_shows_two_programs_taking_turns() {
    let mut computer = boot().unwrap();
    type_and_wait(&mut computer, "primes 1000000 &\rprimes 1000000 &\r", 250);
    let view = computer.view();
    let turns: Vec<_> = view
        .turns
        .iter()
        .filter(|turn| turn.program == "primes")
        .collect();
    assert!(turns.len() > 15, "{}", turns.len());
    // Los dos primeros aún conviven con el arranque; el último puede estar a medias.
    for pair in turns[2..turns.len() - 1].windows(2) {
        assert_ne!(pair[0].process, pair[1].process);
        let length = pair[0].end - pair[0].start;
        assert!(
            (9 * MILLISECOND..11 * MILLISECOND).contains(&length),
            "{length}"
        );
    }
    let last = turns[turns.len() - 1];
    assert!(last.end <= view.time && last.start >= view.time - view.window);
}

#[test]
fn system_calls_are_seen_with_what_they_say_and_answer() {
    let mut computer = boot().unwrap();
    type_and_wait(&mut computer, "cat nope\r", 50);
    let calls = computer.view().calls;
    let write = calls
        .iter()
        .find(|call| call.program == "cat" && call.name == "write")
        .unwrap();
    assert_eq!(write.arguments, "\"cat: nope: no such file↵\"");
    assert_eq!(write.result.as_deref(), Some("24"));
    let open = calls.iter().rfind(|call| call.name == "open").unwrap();
    assert_eq!(open.arguments, "\"nope\"");
    assert_eq!(open.result.as_deref(), Some("no such file"));
    let spawn = calls.iter().find(|call| call.name == "spawn").unwrap();
    assert_eq!(spawn.arguments, "\"/bin/cat\", \"nope\"");
    let exit = calls.iter().find(|call| call.name == "exit").unwrap();
    assert_eq!((exit.arguments.as_str(), &exit.result), ("1", &None));
    // La terminal sigue esperando una tecla.
    let last = calls.last().unwrap();
    assert_eq!((last.name.as_str(), &last.result), ("read", &None));
    let wait = calls.iter().rfind(|call| call.name == "wait").unwrap();
    assert_eq!(wait.result.as_deref(), Some("1"));
}

#[test]
fn a_program_that_breaks_the_rules_leaves_a_mark() {
    let mut computer = boot().unwrap();
    type_and_wait(&mut computer, "crash\r", 50);
    let calls = computer.view().calls;
    let fault = calls
        .iter()
        .find(|call| call.kind == CallKind::Fault)
        .unwrap();
    let seen = (
        fault.program.as_str(),
        fault.name.as_str(),
        fault.arguments.as_str(),
    );
    assert_eq!(seen, ("crash", "page fault", "0x80000000"));
}

#[test]
fn every_frame_has_the_owner_the_kernel_says() {
    let mut computer = boot().unwrap();
    type_and_wait(&mut computer, "primes 1000000 &\rcount 100 &\r", 50);
    let view = computer.view();
    let memory = computer.memory();
    assert_eq!(names(&view), ["shell", "primes", "count"]);
    for process in &view.processes {
        let own: Vec<_> = memory
            .frames
            .iter()
            .filter(|frame| frame.process == process.id)
            .collect();
        let tables = own
            .iter()
            .filter(|frame| frame.usage == FrameUse::Table)
            .count();
        // La raíz, la intermedia, la del código y la de la pila.
        assert_eq!(tables, 4);
        assert_eq!((own.len() - tables) as u64, process.pages);
        let regions: Vec<_> = memory
            .regions
            .iter()
            .filter(|region| region.process == process.id)
            .collect();
        assert_eq!(
            (regions[0].start, regions[0].usage),
            (0x4000_0000, FrameUse::Code)
        );
        let stack = regions.last().unwrap();
        assert_eq!(
            (stack.start, stack.end, stack.usage),
            (0x7fff_0000, 0x8000_0000, FrameUse::Data)
        );
        let pages: u64 = regions
            .iter()
            .map(|region| (region.end - region.start) / 4096)
            .sum();
        assert_eq!(pages, process.pages);
    }
    assert_eq!(memory.frames[0].usage, FrameUse::Kernel);
    assert_eq!(memory.frames.last().unwrap().usage, FrameUse::Free);
    assert_eq!(memory.total_frames, 32 * 1024);
}

#[test]
fn stepping_goes_from_call_to_call_in_both_directions() {
    let mut computer = boot().unwrap();
    computer.type_in(b"ls\r");
    let mut stops = Vec::new();
    for _ in 0..12 {
        computer.next_event();
        stops.push((computer.view(), computer.memory()));
    }
    assert!(stops.windows(2).all(|pair| pair[0].0.step < pair[1].0.step));
    assert_eq!(stops[0].0.calls.last().unwrap().result, None);
    // Hacia atrás y otra vez hacia delante se ve lo mismo, salvo lo que ya se conoce.
    let end = computer.view().end;
    let same = |computer: &Computer, stop: &(View, _)| {
        let expected = View {
            end,
            ..stop.0.clone()
        };
        let mut seen = computer.view();
        // Un turno ya terminado se ve igual que entonces, cortado en el momento actual.
        seen.turns.truncate(expected.turns.len());
        assert_eq!(seen, expected);
        assert_eq!(computer.memory(), stop.1);
    };
    for stop in stops.iter().rev().skip(1) {
        computer.previous_event();
        same(&computer, stop);
    }
    for stop in &stops[1..] {
        computer.next_event();
        same(&computer, stop);
    }
}

#[test]
fn one_step_back_and_one_forward() {
    let mut computer = boot().unwrap();
    type_and_wait(&mut computer, "primes 1000000\r", 30);
    let view = computer.view();
    computer.go_to(view.step - 1);
    assert_eq!(computer.view().step, view.step - 1);
    computer.step();
    assert_eq!(computer.view(), view);
    computer.step();
    assert_eq!(computer.view().step, view.step + 1);
}

#[test]
fn going_back_and_typing_something_else_changes_history() {
    let mut computer = boot().unwrap();
    let before = computer.view();
    type_and_wait(&mut computer, "crash\r", 50);
    computer.go_to(before.step);
    assert!(screen(&computer).ends_with("see what you can do.\n/home $ "));
    assert!(
        computer
            .view()
            .calls
            .iter()
            .all(|call| call.program == "shell")
    );
    type_and_wait(&mut computer, "ls\r", 50);
    assert!(screen(&computer).contains("welcome.txt") && !screen(&computer).contains("crash:"));
    let view = computer.view();
    assert!(view.calls.iter().all(|call| call.program != "crash"));
    assert!(view.turns.iter().all(|turn| turn.program != "crash"));
}

#[test]
fn a_file_that_is_not_the_kernel_is_an_error() {
    assert!(Computer::new(b"nothing", Vec::new(), MAC).is_err());
}

fn blocks_of(disk: &DiskView, path: &str) -> usize {
    let file = disk.files.iter().position(|file| file.path == path);
    let blocks = disk.blocks.iter();
    blocks
        .filter(|block| file.is_some() && block.file == file)
        .count()
}

#[test]
fn every_block_of_the_disk_has_an_owner_or_is_free() {
    let mut computer = boot().unwrap();
    let disk = computer.disk();
    assert_eq!(disk.blocks.len(), 512);
    let programs: Vec<&str> = disk
        .files
        .iter()
        .filter_map(|file| file.path.strip_prefix("/bin/"))
        .collect();
    assert_eq!(programs, disk::PROGRAMS);
    let edit = disk.files.iter().find(|file| file.path == "/bin/edit");
    let blocks = edit.unwrap().size.div_ceil(4096) as usize;
    assert!((blocks..=blocks + 1).contains(&blocks_of(&disk, "/bin/edit")));
    assert_eq!(disk.blocks[0].usage, BlockKind::Superblock);
    assert_eq!(disk.blocks.last().unwrap().usage, BlockKind::Free);
    assert_eq!(disk.files[disk.last_file.unwrap()].path, "/bin/shell");

    type_and_wait(&mut computer, "cat welcome.txt\r", 50);
    let disk = computer.disk();
    assert_eq!(
        disk.files[disk.last_file.unwrap()].path,
        "/home/welcome.txt"
    );
    let touch = |disk: &DiskView, wanted: Touch| {
        let blocks = disk.blocks.iter();
        blocks.filter(|block| block.touch == Some(wanted)).count()
    };
    assert!(touch(&disk, Touch::Read) > 1);
    type_and_wait(&mut computer, "echo hi > a\r", 50);
    let disk = computer.disk();
    assert_eq!(blocks_of(&disk, "/home/a"), 1);
    assert!(touch(&disk, Touch::Written) > 3);
    // Quieto, a los 300 ms ya no queda nada reciente.
    computer.advance(400 * MILLISECOND, STEPS);
    assert_eq!(touch(&computer.disk(), Touch::Written), 0);
    // Lo último puede seguir en la caché del disco, porque el diario ya lo tiene.
    assert!(computer.disk().blocks.iter().any(|block| block.unsaved));
    let mut after = boot_with(computer.disk_after_power_cut()).unwrap();
    assert!(screen(&after).contains("disk: recovered"));
    type_and_wait(&mut after, "cat a\r", 50);
    assert!(screen(&after).ends_with("cat a\nhi\n/home $ "));
}

#[test]
fn a_power_cut_takes_only_what_was_not_saved() {
    let mut computer = boot().unwrap();
    type_and_wait(&mut computer, "echo old > a\r", 50);
    let start = computer.view().step;
    type_and_wait(&mut computer, "echo new > b\r", 50);
    type_and_wait(&mut computer, "mv b a\r", 50);
    let end = computer.view().step;
    // Se vuelve a cualquier momento del cambio y se corta ahí.
    let mut unsaved = 0;
    let mut recovered = 0;
    let mut texts = std::collections::BTreeSet::new();
    for part in 0..150 {
        computer.go_to(start + (end - start) * part / 150);
        let disk = computer.disk();
        unsaved += usize::from(disk.blocks.iter().any(|block| block.unsaved));
        let mut after = boot_with(computer.disk_after_power_cut()).unwrap();
        recovered += usize::from(screen(&after).contains("disk: recovered"));
        type_and_wait(&mut after, "cat a\r", 50);
        let screen = screen(&after);
        let text = screen.split("cat a\n").nth(1).unwrap();
        texts.insert(text.trim_end_matches("/home $ ").to_owned());
    }
    assert!(unsaved > 0 && recovered > 0, "{unsaved} {recovered}");
    assert_eq!(Vec::from_iter(texts), ["new\n", "old\n"]);
}

#[test]
fn a_full_screen_program_is_told_the_size_of_the_terminal() {
    // El editor pone el nombre en la penúltima fila.
    let bar = |row: u16| format!("\x1b[{row};1H\x1b[7m machine.txt");
    let mut computer = boot().unwrap();
    computer.set_terminal_size(19, 47);
    let start = computer.view().step;
    type_and_wait(&mut computer, "edit machine.txt\r", 100);
    assert!(
        screen(&computer).contains(&bar(18)),
        "{:?}",
        screen(&computer)
    );
    let end = computer.view().step;
    let drawn = screen(&computer);
    computer.go_to(start);
    computer.go_to(end);
    assert_eq!(screen(&computer), drawn);

    // Se sigue desde cada llamada, también desde la que espera la respuesta.
    computer.set_terminal_size(30, 60);
    let (mut told_before, mut told_now) = (0, 0);
    while computer.view().step > start {
        computer.previous_event();
        if screen(&computer).contains("\x1b[7m") {
            continue;
        }
        let mut other = computer.clone();
        other.advance(300 * MILLISECOND, STEPS);
        // Si ya había leído la respuesta, le vale. Sin ninguna supondría 24 filas.
        let screen = screen(&other);
        told_before += usize::from(screen.contains(&bar(18)));
        told_now += usize::from(screen.contains(&bar(29)));
        assert!(!screen.contains(&bar(23)), "{screen:?}");
    }
    assert!(told_before > 0 && told_now > 0, "{told_before} {told_now}");
}

#[test]
fn the_size_is_told_even_if_the_question_comes_in_pieces() {
    let mut computer = boot().unwrap();
    computer.set_terminal_size(19, 47);
    type_and_wait(&mut computer, "edit machine.txt\r", 100);
    while screen(&computer).contains("\x1b[") {
        computer.previous_event();
    }
    for _ in 0..1_000_000 {
        computer.advance(MILLISECOND, 1);
        // El cursor vuelve cuando ha terminado de pintar.
        if computer.printed(0).ends_with(b"\x1b[?25h") {
            break;
        }
    }
    assert!(screen(&computer).contains("\x1b[18;1H\x1b[7m machine.txt"));
}
