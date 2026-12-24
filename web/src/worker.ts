// La máquina corre aquí, lejos de la página: aunque vaya a tope, la página no se congela.

import { TICKS_PER_MILLISECOND, type Command, type Report } from './protocol';
import type { CodeView, DiskView, MemoryView, NetworkView, View } from './protocol';
import init, { Computer } from './wasm/vitrine_wasm';

/** Trabajo seguido antes de atender mensajes. */
const SLICE_MS = 12;
/** Pasos entre miradas al reloj. */
const CHUNK_STEPS = 100_000;
const VIEW_INTERVAL_MS = 50;
const MEMORY_INTERVAL_MS = 150;
/** Con la pestaña dormida no se intenta recuperar todo el tiempo perdido. */
const MAX_LAG_MS = 100;

/** El cable: todas las pestañas de esta web en el mismo navegador. */
const cable = new BroadcastChannel('vitrine.cable');
/** Con el 2 delante, como las que no son de ningún fabricante. */
const mac = Uint8Array.of(2, ...crypto.getRandomValues(new Uint8Array(5)));

const scope = self as unknown as DedicatedWorkerGlobalScope;

let computer: Computer | undefined;
let paused = false;
let isCut = false;
let terminalSize = { rows: 24, columns: 80 };
/** Con lo que se enciende. El disco es el que dejó la última vez. */
let kernel: Uint8Array | undefined;
let disk: Uint8Array | undefined;
let speed = 1;
let last = 0;
/** Tiempo de la máquina que falta por dar. */
let owed = 0;
let printed = 0;
let restart = true;
let lastView = 0;
let lastMemory = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function send(report: Report): void {
  scope.postMessage(report);
}

function fail(error: unknown): void {
  computer = undefined;
  clearTimeout(timer);
  send({ type: 'error', message: error instanceof Error ? error.message : String(error) });
}

async function download(name: string): Promise<Uint8Array> {
  const response = await fetch(new URL(import.meta.env.BASE_URL + name, scope.location.origin));
  if (!response.ok) {
    throw new Error(`${name}: ${String(response.status)}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

async function powerOn(): Promise<void> {
  if (computer !== undefined) {
    disk = computer.diskAfterPowerCut();
    computer.free();
    computer = undefined;
  }
  [kernel, disk] = await Promise.all([
    kernel ?? download('kernel.elf'),
    disk ?? download('disk.img'),
    init(),
  ]);
  computer = new Computer(kernel, disk, mac);
  computer.setTerminalSize(terminalSize.rows, terminalSize.columns);
  paused = false;
  isCut = false;
  owed = 0;
  printed = 0;
  restart = true;
  last = performance.now();
  tick();
}

function report(machine: Computer, everything: boolean): void {
  const now = performance.now();
  if (!everything && now - lastView < VIEW_INTERVAL_MS) {
    return;
  }
  lastView = now;
  const view = machine.view() as View;
  if (view.printed < printed) {
    printed = 0;
    restart = true;
  }
  const message: Report = {
    type: 'state',
    view,
    paused,
    isCut,
    output: machine.printed(printed),
    restart,
    code: machine.code() as CodeView[],
  };
  if (everything || now - lastMemory >= MEMORY_INTERVAL_MS) {
    lastMemory = now;
    message.memory = machine.memory() as MemoryView;
    message.disk = machine.disk() as DiskView;
    message.network = machine.network() as NetworkView;
  }
  printed = view.printed;
  restart = false;
  send(message);
}

function sendFrames(machine: Computer): void {
  for (const frame of machine.takeFrames()) {
    cable.postMessage(frame);
  }
}

function tick(): void {
  clearTimeout(timer);
  if (computer === undefined || paused) {
    return;
  }
  try {
    const start = performance.now();
    owed += Math.min(start - last, MAX_LAG_MS) * TICKS_PER_MILLISECOND * speed;
    last = start;
    const ticks = Math.floor(owed);
    const goal = computer.time() + ticks;
    let behind = ticks > 0;
    while (behind && performance.now() - start < SLICE_MS) {
      behind = computer.advance(goal - computer.time(), CHUNK_STEPS);
    }
    // Si no da tiempo, la máquina va más despacio que el reloj: no se acumula deuda.
    owed -= ticks;
    sendFrames(computer);
    const on = computer.isOn();
    report(computer, !on);
    if (on) {
      timer = setTimeout(tick, behind ? 0 : 8);
    }
  } catch (error) {
    fail(error);
  }
}

function pauseAnd(action: (machine: Computer) => void): void {
  if (computer === undefined) {
    return;
  }
  paused = true;
  isCut = false;
  clearTimeout(timer);
  action(computer);
  sendFrames(computer);
  report(computer, true);
}

function handle(command: Command): void {
  switch (command.type) {
    case 'power-on':
      powerOn().catch(fail);
      break;
    case 'power-cut':
      // Encender de nuevo es lo que se lleva el disco; hasta entonces aún se puede volver atrás.
      pauseAnd(() => {
        isCut = true;
      });
      break;
    case 'size':
      terminalSize = command;
      computer?.setTerminalSize(command.rows, command.columns);
      break;
    case 'keys':
      if (!paused) {
        computer?.typeIn(command.bytes);
        tick();
      }
      break;
    case 'pause':
      pauseAnd(() => undefined);
      break;
    case 'resume':
      paused = false;
      isCut = false;
      last = performance.now();
      tick();
      break;
    case 'step':
      pauseAnd((machine) => {
        machine.step();
      });
      break;
    case 'step-back':
      pauseAnd((machine) => {
        machine.goTo(Math.max(0, (machine.view() as View).step - 1));
      });
      break;
    case 'next-event':
      pauseAnd((machine) => {
        machine.nextEvent();
      });
      break;
    case 'previous-event':
      pauseAnd((machine) => {
        machine.previousEvent();
      });
      break;
    case 'go-to':
      pauseAnd((machine) => {
        machine.goTo(command.step);
      });
      break;
    case 'next-line':
      pauseAnd((machine) => {
        machine.nextLine(command.process);
      });
      break;
    case 'previous-line':
      pauseAnd((machine) => {
        machine.previousLine(command.process);
      });
      break;
    case 'speed':
      speed = command.factor;
      owed = 0;
      break;
  }
}

// En pausa no hay quien la recoja: se pierde, como en un cable de verdad. TCP la repetirá.
cable.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (computer === undefined || paused || !(event.data instanceof Uint8Array)) {
    return;
  }
  try {
    computer.receiveFrame(event.data);
    tick();
  } catch (error) {
    fail(error);
  }
});

scope.addEventListener('message', (event: MessageEvent<Command>) => {
  try {
    handle(event.data);
  } catch (error) {
    fail(error);
  }
});
