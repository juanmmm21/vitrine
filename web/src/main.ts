import '@fontsource/geist-sans/latin-400.css';
import '@fontsource/geist-sans/latin-500.css';
import '@fontsource/geist-mono/latin-400.css';
import '@fontsource/geist-mono/latin-500.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import './styles.css';

import { Calls } from './calls';
import { find, setAttribute, setText } from './dom';
import { chooseProcess, hex, seconds } from './format';
import { Memory } from './memory';
import { saveLanguage, storedLanguage, toggleTheme } from './preferences';
import { Processes } from './processes';
import type { Command, MemoryView, Report, View } from './protocol';
import { Terminal } from './terminal';
import { TEXTS, type Texts } from './text';

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const send = (command: Command): void => {
  worker.postMessage(command);
};

let language = storedLanguage();
let texts: Texts = TEXTS[language];
let view: View | undefined;
let memoryView: MemoryView | undefined;
let paused = false;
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

const terminal = new Terminal((text) => {
  if (paused) {
    hint.hidden = false;
    return;
  }
  send({ type: 'keys', bytes: new TextEncoder().encode(text) });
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
  document.body.dataset.power = view.power;
  processes.show(view, selected, texts, language);
  if (memoryView !== undefined) {
    memory.show(memoryView, names, selected, texts, language);
  }
  calls.show(view.calls, selected, texts, language);

  if (view.power !== 'on') {
    setText(power, texts.powerOnAgain);
    setText(powerNote, view.power === 'off' ? texts.off : texts.failed);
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
  memoryView = report.memory ?? memoryView;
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

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-type]')) {
  button.addEventListener('click', () => {
    const text = button.dataset.type ?? '';
    terminal.type(text === '^C' ? '\x03' : `${text}\r`);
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
