// Una fila por proceso: quién es, qué hace y cuándo ha tenido el procesador.

import { create, setAttribute, setText } from './dom';
import { memorySize, milliseconds } from './format';
import type { ProcessView, Turn, View } from './protocol';
import type { Language, Texts } from './text';

const SVG = 'http://www.w3.org/2000/svg';
/** Un turno muy corto tiene que verse igual. En milésimas del ancho. */
const MIN_WIDTH = 3;

interface Row {
  root: HTMLButtonElement;
  name: HTMLElement;
  state: HTMLElement;
  memory: HTMLElement;
  cpu: HTMLElement;
  lane: SVGPathElement;
}

export class Processes {
  private readonly rows = new Map<number, Row>();

  constructor(
    private readonly list: HTMLElement,
    private readonly choose: (process: number) => void,
  ) {}

  show(view: View, selected: number, texts: Texts, language: Language): void {
    const alive = new Set(view.processes.map((process) => process.id));
    for (const [id, row] of this.rows) {
      if (!alive.has(id)) {
        row.root.remove();
        this.rows.delete(id);
      }
    }
    for (const process of view.processes) {
      const row = this.rows.get(process.id) ?? this.add(process);
      setAttribute(row.root, 'aria-pressed', String(process.id === selected));
      setAttribute(row.root, 'data-state', process.state);
      setText(row.state, texts.states[process.state]);
      setText(row.memory, memorySize(process.pages, language));
      setText(row.cpu, milliseconds(process.cpuTicks, language));
      setAttribute(row.lane, 'd', lanePath(view, process.id));
    }
  }

  private add(process: ProcessView): Row {
    const root = create('button', 'process');
    root.type = 'button';
    root.addEventListener('click', () => {
      this.choose(process.id);
    });
    const identity = create('span', 'process-name');
    const name = create('span', '', process.name);
    identity.append(create('span', 'process-id', String(process.id)), name);
    const state = create('span', 'process-state');
    const memory = create('span', 'process-memory');
    const cpu = create('span', 'process-cpu');
    const strip = document.createElementNS(SVG, 'svg');
    strip.setAttribute('viewBox', '0 0 1000 10');
    strip.setAttribute('preserveAspectRatio', 'none');
    strip.setAttribute('aria-hidden', 'true');
    strip.classList.add('lane');
    const lane = document.createElementNS(SVG, 'path');
    strip.append(lane);
    root.append(identity, state, memory, cpu, strip);
    // Por orden de llegada, aunque el núcleo reutilice el hueco de uno que ya terminó.
    const next = [...this.rows].filter(([id]) => id > process.id).sort(([a], [b]) => a - b)[0];
    this.list.insertBefore(root, next?.[1].root ?? null);
    const row = { root, name, state, memory, cpu, lane };
    this.rows.set(process.id, row);
    return row;
  }
}

/** Los turnos de un proceso como un solo trazo. El momento actual es el borde derecho. */
export function lanePath(
  view: { time: number; window: number; turns: Turn[] },
  id: number,
): string {
  const from = view.time - view.window;
  return view.turns
    .filter((turn) => turn.process === id)
    .map((turn) => {
      const start = Math.max(0, ((turn.start - from) / view.window) * 1000);
      const end = ((turn.end - from) / view.window) * 1000;
      const width = Math.max(MIN_WIDTH, end - start);
      const left = Math.min(start, 1000 - width);
      return `M${left.toFixed(1)} 0h${width.toFixed(1)}v10h-${width.toFixed(1)}z`;
    })
    .join('');
}
