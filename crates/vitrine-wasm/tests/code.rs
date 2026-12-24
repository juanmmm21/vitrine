//! El código en C de lo que se ejecuta, línea a línea. Hay que pasar antes
//! `scripts/build-system.sh`.
#![allow(clippy::unwrap_used)]

use std::path::PathBuf;

use vitrine_wasm::{CodeView, Computer};

const STEPS: u64 = 1_000_000_000;
const MILLISECOND: u64 = 10_000;

fn published(name: &str) -> Vec<u8> {
    let public = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../web/public");
    std::fs::read(public.join(name)).unwrap()
}

/// Encendido y después de hacer eso.
fn after(lines: &[&str]) -> Computer {
    let (kernel, disk) = (published("kernel.elf"), published("disk.img"));
    let mut computer = Computer::new(&kernel, disk, [2, 0, 0, 0, 0, 1]).unwrap();
    computer.advance(50 * MILLISECOND, STEPS);
    for line in lines {
        run(&mut computer, line, 400);
    }
    computer
}

fn run(computer: &mut Computer, line: &str, milliseconds: u64) {
    computer.type_in(format!("{line}\r").as_bytes());
    computer.advance(milliseconds * MILLISECOND, STEPS);
}

fn screen(computer: &Computer) -> String {
    String::from_utf8_lossy(computer.printed(0)).replace("\r\n", "\n")
}

/// Va hasta que haya un programa en C en marcha.
fn until_it_starts(computer: &mut Computer) -> CodeView {
    for _ in 0..100_000 {
        computer.advance(10, STEPS);
        if let Some(code) = computer.code().into_iter().find(|code| code.line.is_some()) {
            return code;
        }
    }
    panic!("no empieza");
}

fn line(computer: &Computer, process: u64) -> Option<u32> {
    let code = computer.code();
    code.iter()
        .find(|code| code.process == process && !code.is_over)?
        .line
}

#[test]
fn a_program_goes_line_by_line_and_back() {
    let mut computer = after(&["cc hello.c"]);
    assert!(computer.code().is_empty());
    computer.type_in(b"./hello\r");
    let code = until_it_starts(&mut computer);
    assert_eq!(code.program, "hello");
    assert!(code.source.contains("int square(int n) {\n"));
    let start = code.start.unwrap();
    computer.go_to(start);
    assert_eq!(line(&computer, code.process), Some(7));

    let mut lines = vec![7];
    let mut steps = vec![start];
    loop {
        computer.next_line(code.process);
        let Some(line) = line(&computer, code.process) else {
            break;
        };
        lines.push(line);
        steps.push(computer.view().step);
    }
    let rounds: Vec<u32> = (0..5).flat_map(|_| [9, 10, 3, 4, 5, 10]).collect();
    let expected = [&[7, 8][..], &rounds, &[9, 12, 13]].concat();
    assert_eq!(lines, expected);
    assert!(screen(&computer).contains("5 squared is 25\n"));

    // Hacia atrás pasa por las mismas líneas, y la pantalla también vuelve.
    for expected in lines.iter().rev() {
        assert_eq!(line(&computer, code.process).unwrap_or(13), *expected);
        computer.previous_line(code.process);
    }
    assert_eq!(line(&computer, code.process), Some(7));
    assert!(!screen(&computer).contains("Hello from C!"));
    // Y otra vez hacia delante, ahora por lo ya conocido.
    for (step, expected) in steps.iter().zip(&lines).skip(1) {
        computer.next_line(code.process);
        assert_eq!(line(&computer, code.process), Some(*expected));
        assert_eq!(computer.view().step, *step);
    }
}

#[test]
fn a_short_program_can_still_be_seen_when_it_is_over() {
    let mut computer = after(&["cc hello.c"]);
    let before = computer.view().step;
    run(&mut computer, "./hello", 400);
    let code = computer.code();
    let [hello] = &code[..] else {
        panic!("{code:?}");
    };
    assert!(hello.is_over);
    assert_eq!((hello.program.as_str(), hello.line), ("hello", Some(13)));
    // Antes de que empezara no estaba, y al llegar a su principio aún no ha acabado.
    let now = computer.view().step;
    computer.go_to(before);
    assert!(computer.code().is_empty());
    computer.go_to(hello.start.unwrap());
    assert!(!computer.code()[0].is_over);
    computer.go_to(now);
    assert_eq!(computer.code(), code);
    // Y deja el sitio en cuanto llega otro, aunque no sea de C.
    run(&mut computer, "echo hi", 100);
    assert!(computer.code().is_empty());
}

#[test]
fn the_line_is_known_while_the_library_or_the_kernel_work() {
    let mut computer = after(&["cc life.c", "./life"]);
    let code = computer.code();
    let [life] = &code[..] else {
        panic!("{code:?}");
    };
    let sleeping = life.source.lines().position(|line| line.contains("usleep"));
    // Casi todo el tiempo duerme.
    assert_eq!(life.line, sleeping.map(|index| index as u32 + 1));
    // También al volver a un momento en el que dormía, y al cambiar lo que pasó después.
    let now = computer.view().step;
    computer.advance(1000 * MILLISECOND, STEPS);
    computer.go_to(now);
    assert_eq!(computer.code(), code);
    run(&mut computer, "x", 1);
    assert_eq!(computer.code(), code);
    // Dormido no hay línea siguiente hasta que se despierta.
    computer.next_line(life.process);
    assert_ne!(computer.code()[0].line, life.line);
}

#[test]
fn two_programs_are_followed_at_once() {
    let mut computer = after(&[
        "cc life.c",
        "cc mandelbrot.c",
        "./life > a &",
        "./mandelbrot > b &",
        "primes 1000000 &",
    ]);
    let code = computer.code();
    let names: Vec<&str> = code.iter().map(|code| code.program.as_str()).collect();
    assert!(names.contains(&"life"), "{names:?}");
    for code in &code {
        let line = code.line.unwrap() as usize;
        assert!(line <= code.source.lines().count());
        // Cada uno avanza por el suyo aunque corra otro.
        computer.next_line(code.process);
        assert_ne!(self::line(&computer, code.process), code.line);
    }
    // Lo que no está en C no tiene líneas, y no se mueve nada por pedirlas.
    let step = computer.view().step;
    computer.next_line(1);
    computer.previous_line(1);
    assert_eq!(computer.view().step, step);
}

#[test]
fn a_program_that_waits_for_a_key_does_not_hang_the_search() {
    let mut computer = after(&["cc guess.c", "./guess"]);
    let code = computer.code();
    let asking = code[0]
        .source
        .lines()
        .position(|line| line.contains("getchar"));
    assert_eq!(code[0].line, asking.map(|index| index as u32 + 1));
    computer.next_line(code[0].process);
    assert_eq!(computer.code(), code);
    computer.previous_line(code[0].process);
    assert_ne!(computer.code()[0].line, code[0].line);
}

#[test]
fn the_line_of_a_long_wait_is_known_after_going_back() {
    let commands = ["cc guess.c", "cc life.c", "primes 100000000 &"];
    let mut computer = after(&commands);
    let before = computer.view().step;
    // Lo que se deshace al volver tiene el mismo número de proceso y otras líneas.
    run(&mut computer, "./life", 800);
    computer.go_to(before);
    assert_eq!(computer.view().step, before);
    run(&mut computer, "./guess", 700);
    let waiting = computer.code();
    let [guess] = &waiting[..] else {
        panic!("{waiting:?}");
    };
    let asking = guess
        .source
        .lines()
        .position(|line| line.contains("getchar"));
    assert_eq!(guess.line, asking.map(|index| index as u32 + 1));
    // Hace mucho que no corre: en los pasos que se repiten no sale.
    let now = computer.view().step;
    computer.advance(100 * MILLISECOND, STEPS);
    computer.go_to(now);
    assert_eq!(computer.code(), waiting);
}
