import '@fontsource/geist-sans/latin-400.css';
import '@fontsource/geist-sans/latin-500.css';
import '@fontsource/geist-mono/latin-400.css';
import '@fontsource/geist-mono/symbols2-400.css';
import '@fontsource/geist-mono/latin-500.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import './styles.css';

import { Calls } from './calls';
import { Code, chooseCode } from './code';
import { DiskMap } from './disk';
import { find, setAttribute, setText } from './dom';
import { chooseProcess, hex, seconds } from './format';
import { controlKey, keyToText } from './keys';
import { Memory } from './memory';
import { Network } from './network';
import { saveLanguage, storedLanguage, toggleTheme } from './preferences';
import { Processes } from './processes';
import type {
  CodeView,
  Command,
  DiskView,
  MemoryView,
  NetworkView,
  Report,
  View,
} from './protocol';
import { Terminal } from './terminal';
import { TEXTS, type Texts } from './text';

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const send = (command: Command): void => {
  worker.postMessage(command);
};

/** El otro ordenador se abre ya encendido. */
const ALREADY_ON = '#on';

let language = storedLanguage();
let texts: Texts = TEXTS[language];
let view: View | undefined;
let memoryView: MemoryView | undefined;
let diskView: DiskView | undefined;
let networkView: NetworkView | undefined;
let codes: CodeView[] = [];
/** El que se está enseñando, y el que se enseñó cuando aún corría. */
let shownCode: CodeView | undefined;
let paused = false;
let isCut = false;
let chosen: number | undefined;
/** Con el dedo, enfocar la terminal abriría el teclado encima de lo que se quiere ver. */
const typesOnKeyboard = matchMedia('(pointer: fine)').matches;
/** Mientras se arrastra el control, manda el dedo y no la máquina. */
let dragging = false;
/** El momento al que se quiere ir y si aún se espera respuesta al anterior. */
let wanted: number | undefined;
let asking = false;

const power = find('#power', HTMLButtonElement);
const powerNote = find('#power-note', HTMLElement);
const pause = find('#pause', HTMLButtonElement);
const slider = find('#moment', HTMLInputElement);
const clock = find('#clock', HTMLElement);
const mode = find('#mode', HTMLElement);
const hint = find('#hint', HTMLElement);

function type(text: string): void {
  if (paused) {
    hint.hidden = false;
    return;
  }
  send({ type: 'keys', bytes: new TextEncoder().encode(text) });
}

const terminal = new Terminal(type, (size) => {
  send({ type: 'size', ...size });
  // El programa que la usa entera ya preguntó: con Ctrl+L vuelve a hacerlo.
  if (terminal.isFullScreen && !paused) {
    type(controlKey('l'));
  }
});
const choose = (process: number): void => {
  chosen = process;
  render();
};
const processes = new Processes(find('#processes', HTMLElement), choose);
const memory = new Memory(
  find('#frames', HTMLElement),
  find('#frame-detail', HTMLElement),
  find('#regions', HTMLElement),
  find('#memory-total', HTMLElement),
  choose,
);
const disk = new DiskMap(
  find('#blocks', HTMLElement),
  find('#block-detail', HTMLElement),
  find('#disk-total', HTMLElement),
  find('#disk-unsaved', HTMLElement),
);
const network = new Network(
  find('#address', HTMLElement),
  find('#network-status', HTMLElement),
  find('#packets', HTMLElement),
);
const code = new Code(find('#code-note', HTMLElement), find('#code', HTMLElement));
const codePanel = find('#code-panel', HTMLElement);
const networkPanel = find('#network-panel', HTMLElement);
const codeStart = find('#code-start', HTMLButtonElement);
const calls = new Calls(find('#calls', HTMLElement));

function focusTerminal(): void {
  if (typesOnKeyboard) {
    terminal.focus();
  }
}

/** De uno en uno: al arrastrar se piden más momentos de los que da tiempo a visitar. */
function goToWanted(): void {
  if (!asking && wanted !== undefined) {
    send({ type: 'go-to', step: wanted });
    asking = true;
    wanted = undefined;
  }
}

function applyTexts(): void {
  texts = TEXTS[language];
  document.documentElement.lang = language;
  document.title = texts.title;
  for (const element of document.querySelectorAll<HTMLElement>('[data-t]')) {
    const text = texts[element.dataset.t as keyof Texts];
    if (typeof text === 'string') {
      setText(element, text);
    }
  }
  for (const element of document.querySelectorAll<HTMLElement>('[data-t-label]')) {
    const text = texts[element.dataset.tLabel as keyof Texts];
    if (typeof text === 'string') {
      element.setAttribute('aria-label', text);
      element.title = text;
    }
  }
  find('#language', HTMLElement).textContent = language === 'es' ? 'EN' : 'ES';
  render();
}

function render(): void {
  if (view === undefined) {
    return;
  }
  const selected = chooseProcess(chosen, view.processes);
  const names = new Map(view.processes.map((process) => [process.id, process.name]));
  const state = isCut ? 'cut' : view.power;
  document.body.dataset.power = state;
  document.body.dataset.fullScreen = String(terminal.isFullScreen);
  processes.show(view, selected, texts, language);
  if (memoryView !== undefined) {
    memory.show(memoryView, names, selected, texts, language);
  }
  if (diskView !== undefined) {
    disk.show(diskView, texts, language);
  }
  if (networkView !== undefined) {
    network.show(networkView, names, texts, language);
  }
  showCode(view, selected);
  calls.show(view.calls, selected, texts, language);

  if (state !== 'on') {
    setText(power, texts.powerOnAgain);
    setText(powerNote, texts[state]);
    power.disabled = false;
  }
  setText(pause, paused ? texts.resume : texts.pause);
  setAttribute(pause, 'data-paused', String(paused));
  if (!paused) {
    hint.hidden = true;
  }
  if (!dragging) {
    slider.min = String(view.start);
    slider.max = String(view.end);
    slider.value = String(view.step);
  }
  const now = seconds(view.time, language);
  slider.setAttribute('aria-valuetext', now);
  setText(clock, now);
  const running = names.get(view.running);
  setText(mode, `${running ?? texts.mode[view.mode]} · ${hex(view.pc)}`);
}

/** Ocupa el sitio de la red: un programa en C no la usa. */
function showCode({ step }: View, selected: number): void {
  const isChosen = chosen !== undefined && chosen === selected;
  shownCode = chooseCode(codes, selected, isChosen);
  codePanel.hidden = shownCode === undefined;
  networkPanel.hidden = shownCode !== undefined;
  if (shownCode !== undefined) {
    const { start } = shownCode;
    code.show(shownCode, texts);
    codeStart.disabled = start === null || start === undefined || start === step;
  }
}

worker.addEventListener('message', (event: MessageEvent<Report>) => {
  const report = event.data;
  if (report.type === 'error') {
    document.body.dataset.power = 'failed';
    powerNote.textContent = report.message;
    power.disabled = false;
    return;
  }
  const first = view === undefined || document.body.dataset.power === 'starting';
  view = report.view;
  paused = report.paused;
  isCut = report.isCut;
  memoryView = report.memory ?? memoryView;
  diskView = report.disk ?? diskView;
  networkView = report.network ?? networkView;
  codes = report.code;
  terminal.show(report.output, report.restart);
  render();
  if (first) {
    focusTerminal();
  }
  asking = false;
  goToWanted();
});

worker.addEventListener('error', (event) => {
  document.body.dataset.power = 'failed';
  powerNote.textContent = event.message;
  power.disabled = false;
});

power.addEventListener('click', () => {
  power.disabled = true;
  chosen = undefined;
  shownCode = undefined;
  document.body.dataset.power = 'starting';
  powerNote.textContent = texts.starting;
  send({ type: 'power-on' });
});

pause.addEventListener('click', () => {
  send({ type: paused ? 'resume' : 'pause' });
  if (paused) {
    focusTerminal();
  }
});

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-command]')) {
  button.addEventListener('click', () => {
    send({ type: button.dataset.command as 'step' });
  });
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-line]')) {
  button.addEventListener('click', () => {
    if (shownCode !== undefined) {
      send({ type: button.dataset.line as 'next-line', process: shownCode.process });
    }
  });
}

codeStart.addEventListener('click', () => {
  const start = shownCode?.start;
  if (start !== null && start !== undefined) {
    send({ type: 'go-to', step: start });
  }
});

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-type]')) {
  button.addEventListener('click', () => {
    terminal.type(`${button.dataset.type ?? ''}\n`.replaceAll('\n', '\r'));
    focusTerminal();
  });
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-key], [data-control]')) {
  const { key = '', control } = button.dataset;
  const press = { key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  const text = control === undefined ? keyToText(press) : controlKey(control);
  if (text === undefined) {
    throw new Error(`vitrine: la tecla ${key} no manda nada`);
  }
  button.addEventListener('click', () => {
    terminal.type(text);
    focusTerminal();
  });
}

slider.addEventListener('input', () => {
  dragging = true;
  wanted = Number(slider.value);
  goToWanted();
});
slider.addEventListener('change', () => {
  dragging = false;
});

// Más estrecha que la pantalla, para ver los dos a la vez. En un móvil se abre como otra pestaña.
find('#another', HTMLButtonElement).addEventListener('click', () => {
  const size = `width=${String(Math.min(760, screen.availWidth))},height=${String(screen.availHeight)}`;
  window.open(`${location.pathname}${ALREADY_ON}`, '_blank', `noopener,popup,${size}`);
});

for (const input of document.querySelectorAll<HTMLInputElement>('input[name="speed"]')) {
  input.addEventListener('change', () => {
    send({ type: 'speed', factor: Number(input.value) });
  });
}

find('#theme', HTMLButtonElement).addEventListener('click', toggleTheme);
find('#language', HTMLButtonElement).addEventListener('click', () => {
  language = language === 'es' ? 'en' : 'es';
  saveLanguage(language);
  applyTexts();
});

applyTexts();
if (location.hash === ALREADY_ON) {
  power.click();
}
