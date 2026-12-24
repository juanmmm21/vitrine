# Vitrine

A computer built from scratch that boots in your browser, and lets you look inside while it runs.

**[Turn it on at mrtz.app/vitrine](https://mrtz.app/vitrine/).**

There is a machine, [rv64-machine](https://github.com/juanmmm21/rv64-machine), an operating system written for it, [rv64-kernel](https://github.com/juanmmm21/rv64-kernel), a [file system](https://github.com/juanmmm21/journaled-filesystem) for its disk, a [TCP/IP stack](https://github.com/juanmmm21/tcpip-stack) for its network card, a [C compiler](https://github.com/juanmmm21/c-subset-compiler) that runs inside it and the [programs](https://github.com/juanmmm21/rv64-userland) that live there: a shell, a text editor, a game of snake, a chat. This repository is the glass case around them: a power button, a terminal and an X-ray of what is going on.

![A conversation with the computer in another window while a program computes, with the processor, the memory, the disk, the network and the system calls on view](docs/images/vitrine.png)

## What you can see

- **The processor.** Who has had it over the last 300 ms. Launch two programs that never rest and watch the kernel hand it from one to the other every 10 ms.
- **The memory.** Every 4 KiB page in use and who owns it: the kernel, or a program's code, constants, data and page tables. Pick a program to light up its pages.
- **The disk.** Every block and the file it belongs to, what has just been read or written, and what is still only in the disk's cache.
- **The network.** Every packet that goes through the cable, in plain words: who asks for an address, who calls, what they say.
- **The system calls.** Everything programs ask of the kernel, with arguments and results, and the moment one touches memory it does not own.
- **The code.** Write a program in C, compile it right there with `cc` and watch it run line by line, or walk through it one line at a time in both directions.
- **The past.** Pause, step one instruction or one system call, forwards or backwards, or drag the slider. The terminal goes back too. Type something different and history continues from there.

![The Game of Life, written in C and compiled inside the computer, stopped at the line that is running](docs/images/code.png)

**Write your own program.** `edit hello.c`, `cc hello.c`, `./hello`. There are a few to start from in `/home`: a guessing game, the Game of Life, the Mandelbrot set.

**Open another computer** in a second window and the two are on the same network. Type `chat` in one and `chat 10.0.0.1` in the other, or `serve` a directory and `get` a file from it.

**Cut the power** whenever you like, even halfway through saving a file. Turn it back on and see what survived: the journal puts back every change that was finished, and drops the ones that were not.

It can also run at a tenth or a hundredth of its speed, which is when the turns become easy to follow.

## How it works

Everything runs in the visitor's browser, with no server behind it. The machine is Rust compiled to WebAssembly and lives in a Web Worker, so the page answers however busy the processor is.

**Watching changes nothing.** The kernel is not asked what it is doing. Vitrine reads the machine: the active page table says whose turn it is, walking the tables says who owns each page, and the registers at each `ecall` say what was requested ([decision 0002](docs/decisions/0002-mirar-sin-preguntar.md)).

**Going back is exact.** The machine is deterministic, so any recent step is a saved checkpoint plus a replay of what followed, keystrokes included.

**The code comes from the program itself.** The compiler leaves the source and a line table in every program it makes. Vitrine finds them in memory and follows the program counter, and the previous line is found by replaying ([decision 0005](docs/decisions/0005-la-linea-que-se-ejecuta.md)).

**The cable is a channel between tabs.** Ethernet frames leave one machine and reach the others as they are, through a `BroadcastChannel`. Everything above that is the computers' own: ARP, IP, TCP, and losing what arrives while one of them is paused ([decision 0004](docs/decisions/0004-el-cable-es-un-canal-entre-pestanas.md)). It joins windows of one browser, not two people's.

**The page knows no RISC-V.** All the interpretation is in Rust, tested against the real kernel. TypeScript receives names, addresses and times, and draws them. The terminal is its own, too.

## Running it

It needs Rust with two extra targets, [wasm-pack](https://github.com/rustwasm/wasm-pack) and Node 22.

```bash
rustup target add riscv64imac-unknown-none-elf wasm32-unknown-unknown
cd web
npm install
npm run system   # builds the kernel and the disk pinned in Cargo.lock
npm run wasm     # builds the machine for the browser
npm run dev
```

`npm run build` leaves the static site in `web/dist`. Set `VITRINE_BASE` to serve it from a path other than the root.

## Architecture

```text
vitrine/
├── crates/vitrine-wasm/   the computer, seen from outside
│   └── src/
│       ├── computer.rs    power, pace, stepping and going back
│       ├── watch.rs       whose turn it is
│       ├── code.rs        the line of C each program is on
│       ├── calls.rs       system calls, read from the registers
│       ├── memory.rs      the owner of every page
│       ├── disk.rs        the owner of every block
│       ├── network.rs     what each packet says
│       └── lib.rs         the JavaScript interface
├── web/
│   ├── src/worker.ts      runs the machine and plugs in the cable
│   ├── src/screen.ts      the terminal, scrolling or full screen
│   ├── src/main.ts        the page; processes.ts, memory.ts, disk.ts, network.ts, code.ts and calls.ts draw the X-ray
│   └── e2e/               interface tests, accessibility included
├── scripts/               builds the kernel and the disk at the pinned commits
└── docs/decisions/        architecture decision records (in Spanish)
```

## Development

```bash
cargo test && cargo clippy --all-targets -- -D warnings   # after npm run system
cd web && npm run lint && npm run typecheck && npm test && npm run e2e
```

## License

MIT
