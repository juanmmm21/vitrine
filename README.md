# Vitrine

A computer built from scratch that boots in your browser, and lets you look inside while it runs.

There is a machine, [rv64-machine](https://github.com/juanmmm21/rv64-machine), an operating system written for it, [rv64-kernel](https://github.com/juanmmm21/rv64-kernel), a [file system](https://github.com/juanmmm21/journaled-filesystem) for its disk and the [programs](https://github.com/juanmmm21/rv64-userland) that live there: a shell, a text editor, a game of snake. This repository is the glass case around them: a power button, a terminal and an X-ray of what is going on.

![The text editor open in the terminal while another program computes, with the processor, the memory, the disk and the system calls on view](docs/images/vitrine.png)

## What you can see

- **The processor.** Who has had it over the last 300 ms. Launch two programs that never rest and watch the kernel hand it from one to the other every 10 ms.
- **The memory.** Every 4 KiB page in use and who owns it: the kernel, or a program's code, constants, data and page tables. Pick a program to light up its pages.
- **The disk.** Every block and the file it belongs to, what has just been read or written, and what is still only in the disk's cache.
- **The system calls.** Everything programs ask of the kernel, with arguments and results, and the moment one touches memory it does not own.
- **The past.** Pause, step one instruction or one system call, forwards or backwards, or drag the slider. The terminal goes back too. Type something different and history continues from there.

**Cut the power** whenever you like, even halfway through saving a file. Turn it back on and see what survived: the journal puts back every change that was finished, and drops the ones that were not.

It can also run at a tenth or a hundredth of its speed, which is when the turns become easy to follow.

## How it works

Everything runs in the visitor's browser, with no server behind it. The machine is Rust compiled to WebAssembly and lives in a Web Worker, so the page answers however busy the processor is.

**Watching changes nothing.** The kernel is not asked what it is doing. Vitrine reads the machine: the active page table says whose turn it is, walking the tables says who owns each page, and the registers at each `ecall` say what was requested ([decision 0002](docs/decisions/0002-mirar-sin-preguntar.md)).

**Going back is exact.** The machine is deterministic, so any recent step is a saved checkpoint plus a replay of what followed, keystrokes included.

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
│       ├── calls.rs       system calls, read from the registers
│       ├── memory.rs      the owner of every page
│       ├── disk.rs        the owner of every block
│       └── lib.rs         the JavaScript interface
├── web/
│   ├── src/worker.ts      runs the machine
│   ├── src/screen.ts      the terminal, scrolling or full screen
│   ├── src/main.ts        the page; processes.ts, memory.ts, disk.ts and calls.ts draw the X-ray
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
