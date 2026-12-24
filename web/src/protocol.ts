// Lo que se dicen la página y el worker donde corre la máquina. Las vistas llegan tal cual de
// Rust: ver `View`, `MemoryView`, `DiskView`, `NetworkView` y `CodeView` en crates/vitrine-wasm.

export type ProcessState =
  'running' | 'ready' | 'sleeping' | 'reading' | 'waiting' | 'finished' | 'network';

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
  result: string | null | undefined;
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

export type BlockKind = 'free' | 'superblock' | 'journal' | 'bitmap' | 'inodes' | 'data' | 'index';
export type Touch = 'read' | 'written';

export interface BlockView {
  usage: BlockKind;
  /** Su posición en `files`. */
  file: number | null | undefined;
  touch: Touch | null | undefined;
  /** Lo nuevo está solo en la caché del disco. */
  unsaved: boolean;
}

export interface FileView {
  path: string;
  isDirectory: boolean;
  size: number;
}

export interface DiskView {
  blocks: BlockView[];
  files: FileView[];
  lastFile: number | null | undefined;
}

export type PacketKind =
  | 'probe'
  | 'claim'
  | 'whoHas'
  | 'isAt'
  | 'ping'
  | 'pong'
  | 'call'
  | 'accept'
  | 'data'
  | 'received'
  | 'end'
  | 'refuse'
  | 'unknown';

export interface Packet {
  time: number;
  isSent: boolean;
  kind: PacketKind;
  /** La dirección por la que se pregunta, el puerto al que se llama o lo que lleva dentro. */
  detail: string;
  source: string;
  target: string;
  length: number;
}

export type ConnectionState = 'listening' | 'connecting' | 'connected' | 'closing' | 'closed';

export interface Connection {
  /** Cero si el programa ya la ha soltado. */
  process: number;
  state: ConnectionState;
  localPort: number;
  remote: string | null | undefined;
}

export interface NetworkView {
  address: string | null | undefined;
  connections: Connection[];
  packets: Packet[];
}

export interface CodeView {
  process: number;
  program: string;
  source: string;
  /** La que se ejecuta, desde la 1. Nada hasta que llega a `main`. */
  line: number | null | undefined;
  /** El paso en el que llegó a su primera línea. */
  start: number | null | undefined;
  /** Ya ha acabado: la línea es la última por la que pasó. */
  isOver: boolean;
}

export type Command =
  | { type: 'power-on' }
  | { type: 'power-cut' }
  | { type: 'size'; rows: number; columns: number }
  | { type: 'keys'; bytes: Uint8Array }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'step' }
  | { type: 'step-back' }
  | { type: 'next-event' }
  | { type: 'previous-event' }
  | { type: 'go-to'; step: number }
  | { type: 'next-line'; process: number }
  | { type: 'previous-line'; process: number }
  | { type: 'speed'; factor: number };

export type Report =
  | {
      type: 'state';
      view: View;
      paused: boolean;
      /** Se ha cortado la corriente en este momento. */
      isCut: boolean;
      /** Lo nuevo de la terminal; `restart` si hay que rehacerla desde cero. */
      output: Uint8Array;
      restart: boolean;
      /** De todos los programas en marcha que están hechos en C. */
      code: CodeView[];
      memory?: MemoryView;
      disk?: DiskView;
      network?: NetworkView;
    }
  | { type: 'error'; message: string };

/** La máquina cuenta diez millones de tics por segundo. */
export const TICKS_PER_MILLISECOND = 10_000;
export const PAGE_SIZE = 4096;
export const RAM_START = 0x8000_0000;
