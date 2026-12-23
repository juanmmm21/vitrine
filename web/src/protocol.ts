// Lo que se dicen la página y el worker donde corre la máquina. Las vistas llegan tal cual de
// Rust: ver `View` y `MemoryView` en crates/vitrine-wasm.

export type ProcessState = 'running' | 'ready' | 'sleeping' | 'reading' | 'waiting' | 'finished';

export interface ProcessView {
  id: number;
  name: string;
  parent: number;
  state: ProcessState;
  pages: number;
  cpuTicks: number;
}

export interface Turn {
  process: number;
  program: string;
  start: number;
  end: number;
}

export interface Call {
  kind: 'call' | 'fault';
  step: number;
  time: number;
  process: number;
  program: string;
  name: string;
  arguments: string;
  result: number | null | undefined;
}

export interface View {
  power: 'on' | 'off' | 'failed';
  step: number;
  start: number;
  end: number;
  time: number;
  window: number;
  mode: 'user' | 'kernel' | 'asleep';
  running: number;
  pc: number;
  printed: number;
  processes: ProcessView[];
  turns: Turn[];
  calls: Call[];
}

export type FrameUse = 'free' | 'kernel' | 'table' | 'code' | 'constants' | 'data';

export interface Frame {
  usage: FrameUse;
  process: number;
  address: number | null | undefined;
}

export interface Region {
  process: number;
  start: number;
  end: number;
  usage: FrameUse;
}

export interface MemoryView {
  frames: Frame[];
  regions: Region[];
  totalFrames: number;
}

export type Command =
  | { type: 'power-on' }
  | { type: 'keys'; bytes: Uint8Array }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'step' }
  | { type: 'step-back' }
  | { type: 'next-event' }
  | { type: 'previous-event' }
  | { type: 'go-to'; step: number }
  | { type: 'speed'; factor: number };

export type Report =
  | {
      type: 'state';
      view: View;
      paused: boolean;
      /** Lo nuevo de la terminal; `restart` si hay que rehacerla desde cero. */
      output: Uint8Array;
      restart: boolean;
      memory?: MemoryView;
    }
  | { type: 'error'; message: string };

/** La máquina cuenta diez millones de tics por segundo. */
export const TICKS_PER_MILLISECOND = 10_000;
export const PAGE_SIZE = 4096;
export const RAM_START = 0x8000_0000;
