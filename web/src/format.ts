import { PAGE_SIZE, TICKS_PER_MILLISECOND, type Call } from './protocol';
import type { Language } from './text';

export function hex(value: number): string {
  return `0x${value.toString(16)}`;
}

/** Tics de la máquina en segundos, con milésimas. */
export function seconds(ticks: number, language: Language): string {
  const value = ticks / TICKS_PER_MILLISECOND / 1000;
  return `${value.toLocaleString(language, { minimumFractionDigits: 3, maximumFractionDigits: 3 })} s`;
}

export function milliseconds(ticks: number, language: Language): string {
  return `${Math.round(ticks / TICKS_PER_MILLISECOND).toLocaleString(language)} ms`;
}

export function memorySize(pages: number, language: Language): string {
  const kib = (pages * PAGE_SIZE) / 1024;
  return kib >= 1024
    ? `${(kib / 1024).toLocaleString(language, { maximumFractionDigits: 1 })} MiB`
    : `${kib.toLocaleString(language)} KiB`;
}

export function callText(call: Call): string {
  if (call.kind === 'fault') {
    return `${call.name} ${call.arguments}`;
  }
  return `${call.name}(${call.arguments})`;
}

/** A qué programa mirar: el que se haya elegido mientras viva y, si no, el más nuevo. */
export function chooseProcess(
  chosen: number | undefined,
  processes: readonly { id: number; state: string }[],
): number {
  const alive = processes.filter((process) => process.state !== 'finished');
  if (chosen !== undefined && alive.some((process) => process.id === chosen)) {
    return chosen;
  }
  return alive.reduce((newest, process) => Math.max(newest, process.id), 0);
}
