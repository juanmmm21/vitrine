//! El ordenador entero, con el núcleo de verdad: hay que pasar antes `scripts/build-kernel.sh`.

use std::path::PathBuf;

use vitrine_wasm::{CallKind, Computer, FrameUse, Pace, Power, View};

const STEPS: u64 = 1_000_000_000;
const MILLISECOND: u64 = 10_000;

fn boot() -> Result<Computer, String> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../web/public/kernel.elf");
    let kernel = std::fs::read(&path).map_err(|error| format!("{}: {error}", path.display()))?;
    let mut computer = Computer::new(&kernel).map_err(|error| error.to_string())?;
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
    let before = computer.view();
    computer.advance(5000 * MILLISECOND, STEPS);
    let after = computer.view();
    assert_eq!(after.time - before.time, 5000 * MILLISECOND);
    assert!(after.step - before.step < 10, "dormida no gasta pasos");
    type_and_wait(&mut computer, "count 2\r", 1500);
    assert!(screen(&computer).ends_with("count 2\ncount: 1\n"));
    type_and_wait(&mut computer, "", 600);
    assert!(screen(&computer).ends_with("count: 2\n$ "));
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
    assert_eq!(write.result, Some(24));
    let exit = calls.iter().find(|call| call.name == "exit").unwrap();
    assert_eq!((exit.arguments.as_str(), exit.result), ("1", None));
    // La terminal sigue esperando una tecla.
    let last = calls.last().unwrap();
    assert_eq!((last.name.as_str(), last.result), ("read", None));
    let wait = calls.iter().rfind(|call| call.name == "wait").unwrap();
    assert_eq!(wait.result, Some(1));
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
            (0x7fff_c000, 0x8000_0000, FrameUse::Data)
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
    assert!(screen(&computer).ends_with("see what you can do.\n$ "));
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
    assert!(Computer::new(b"nothing").is_err());
}
