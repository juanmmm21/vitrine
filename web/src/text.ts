// Los textos de la página, en español y en inglés. El HTML trae el español.

import type { FrameUse, ProcessState } from './protocol';

export type Language = 'es' | 'en';

const es = {
  title: 'Vitrine, un ordenador desde cero',
  headline: 'Un ordenador desde cero,',
  headlineEnd: 'con las tripas a la vista.',
  lead: 'Una máquina RISC-V y su sistema operativo, escritos desde la primera línea. Se enciende aquí, en tu navegador, y mientras corre puedes ver qué hace por dentro, pararla y volver atrás.',
  powerOn: 'Encender',
  powerOnAgain: 'Volver a encender',
  starting: 'Encendiendo…',
  off: 'Apagado',
  failed: 'El sistema se ha apagado con un error',
  theme: 'Cambiar entre claro y oscuro',
  language: 'EN: read this in English',
  terminal: 'Terminal',
  terminalInput: 'Teclado de la terminal',
  try: 'Prueba',
  processes: 'Procesador',
  processesNote: 'Quién lo tiene en los últimos 300 ms',
  process: 'Proceso',
  state: 'Estado',
  cpu: 'Tiempo de procesador',
  memory: 'Memoria',
  memoryNote: 'Cada cuadro es una página de 4 KiB',
  calls: 'Llamadas al sistema',
  callsNote: 'Lo que los programas le piden al núcleo',
  noCalls: 'Todavía ninguna',
  fault: 'fallo',
  pause: 'Pausa',
  resume: 'Seguir',
  previousEvent: 'Llamada anterior',
  stepBack: 'Una instrucción atrás',
  step: 'Una instrucción adelante',
  nextEvent: 'Llamada siguiente',
  time: 'Momento',
  speed: 'Velocidad',
  controls: 'Controles de tiempo',
  pausedHint: 'En pausa: dale a Seguir para teclear.',
  free: 'libre',
  others: 'otros programas',
  kernelLabel: 'núcleo',
  used: (used: string, total: string) => `${used} de ${total}`,
  mode: { user: 'programa', kernel: 'núcleo', asleep: 'dormido' },
  states: {
    running: 'corriendo',
    ready: 'en cola',
    sleeping: 'dormido',
    reading: 'espera teclado',
    waiting: 'espera a otro',
    finished: 'terminado',
  } satisfies Record<ProcessState, string>,
  uses: {
    free: 'libre',
    kernel: 'núcleo',
    table: 'tablas de páginas',
    code: 'código',
    constants: 'constantes',
    data: 'datos',
  } satisfies Record<FrameUse, string>,
};

export type Texts = typeof es;

const en: Texts = {
  title: 'Vitrine, a computer from scratch',
  headline: 'A computer from scratch,',
  headlineEnd: 'with its insides on show.',
  lead: 'A RISC-V machine and its operating system, written from the first line. It turns on here, in your browser, and while it runs you can see what it does inside, stop it and go back.',
  powerOn: 'Turn on',
  powerOnAgain: 'Turn on again',
  starting: 'Turning on…',
  off: 'Off',
  failed: 'The system powered off with an error',
  theme: 'Switch between light and dark',
  language: 'ES: leer en español',
  terminal: 'Terminal',
  terminalInput: 'Terminal keyboard',
  try: 'Try',
  processes: 'Processor',
  processesNote: 'Who has had it for the last 300 ms',
  process: 'Process',
  state: 'State',
  cpu: 'Processor time',
  memory: 'Memory',
  memoryNote: 'Each square is a 4 KiB page',
  calls: 'System calls',
  callsNote: 'What programs ask of the kernel',
  noCalls: 'None yet',
  fault: 'fault',
  pause: 'Pause',
  resume: 'Resume',
  previousEvent: 'Previous call',
  stepBack: 'One instruction back',
  step: 'One instruction forward',
  nextEvent: 'Next call',
  time: 'Moment',
  speed: 'Speed',
  controls: 'Time controls',
  pausedHint: 'Paused: press Resume to type.',
  free: 'free',
  others: 'other programs',
  kernelLabel: 'kernel',
  used: (used, total) => `${used} of ${total}`,
  mode: { user: 'program', kernel: 'kernel', asleep: 'asleep' },
  states: {
    running: 'running',
    ready: 'ready',
    sleeping: 'sleeping',
    reading: 'waiting for keys',
    waiting: 'waiting for another',
    finished: 'finished',
  },
  uses: {
    free: 'free',
    kernel: 'kernel',
    table: 'page tables',
    code: 'code',
    constants: 'constants',
    data: 'data',
  },
};

export const TEXTS: Record<Language, Texts> = { es, en };

export function pickLanguage(stored: string | null, preferred: readonly string[]): Language {
  if (stored === 'es' || stored === 'en') {
    return stored;
  }
  return preferred[0]?.toLowerCase().startsWith('es') === false ? 'en' : 'es';
}
