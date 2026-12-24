import { create, find, setText } from './dom';
import { keyToText, typedText } from './keys';
import { Screen, type Run, type Size } from './screen';

/** Muchas letras, para medir una con decimales. */
const PROBE_COLUMNS = 100;

export class Terminal {
  private readonly screen = new Screen();
  private readonly box = find('#screen', HTMLElement);
  private readonly text = find('#screen-text', HTMLElement);
  private readonly above = find('#screen-above', HTMLElement);
  private readonly before = find('#screen-before', HTMLElement);
  private readonly cursor = find('#screen-cursor', HTMLElement);
  private readonly after = find('#screen-after', HTMLElement);
  private readonly grid = find('#screen-grid', HTMLElement);
  private readonly probe = find('#screen-probe', HTMLElement);
  private readonly input = find('#keyboard', HTMLTextAreaElement);
  private size: Size | undefined;
  /** Tras Escape, el tabulador vuelve a ser del navegador: sin eso no se podría salir de aquí. */
  private isLeaving = false;

  constructor(
    private readonly send: (text: string) => void,
    private readonly resized: (size: Size) => void,
  ) {
    this.probe.textContent = '0'.repeat(PROBE_COLUMNS);
    this.input.addEventListener('keydown', (event) => {
      const text = keyToText(event);
      const isTabToLeave = event.key === 'Tab' && this.isLeaving;
      this.isLeaving = event.key === 'Escape';
      // Con algo seleccionado, Ctrl+C es copiar.
      const copying = text === '\x03' && getSelection()?.isCollapsed === false;
      if (text !== undefined && !copying && !isTabToLeave && !event.isComposing) {
        event.preventDefault();
        this.type(text);
      }
    });
    this.input.addEventListener('input', () => {
      const text = typedText(this.input.value);
      this.input.value = '';
      this.type(text);
    });
    this.box.addEventListener('click', () => {
      if (getSelection()?.isCollapsed !== false) {
        this.focus();
      }
    });
    // La letra puede llegar después que la página, y entonces cambia lo que mide.
    const observer = new ResizeObserver(() => {
      this.measure();
    });
    observer.observe(this.box);
    observer.observe(this.probe);
  }

  get isFullScreen(): boolean {
    return this.screen.fullScreen !== undefined;
  }

  focus(): void {
    this.input.focus({ preventScroll: true });
  }

  type(text: string): void {
    if (text !== '') {
      this.send(text);
    }
  }

  show(output: Uint8Array, restart: boolean): void {
    if (restart) {
      this.screen.clear();
    } else if (output.length === 0) {
      return;
    }
    this.screen.write(output);
    this.draw();
  }

  private draw(): void {
    const rows = this.screen.fullScreen;
    this.text.hidden = rows !== undefined;
    this.grid.hidden = rows === undefined;
    if (rows !== undefined) {
      this.drawGrid(rows);
      this.box.scrollTop = 0;
      return;
    }
    const line = this.screen.cursorLine;
    setText(this.above, this.screen.linesAbove);
    setText(this.before, line.before);
    setText(this.cursor, line.at);
    setText(this.after, line.after);
    this.box.scrollTop = this.box.scrollHeight;
  }

  private drawGrid(rows: Run[][]): void {
    while (this.grid.childElementCount > rows.length) {
      this.grid.lastElementChild?.remove();
    }
    rows.forEach((runs, index) => {
      const line = this.grid.children[index] ?? this.grid.appendChild(create('div', 'screen-row'));
      const key = JSON.stringify(runs);
      if (line instanceof HTMLElement && line.dataset.key !== key) {
        line.dataset.key = key;
        line.replaceChildren(
          ...runs.map((run) => {
            const span = create('span', run.isCursor ? 'cursor' : '', run.text);
            span.dataset.style = run.style;
            return span;
          }),
        );
      }
    });
  }

  private measure(): void {
    const letter = this.probe.getBoundingClientRect();
    // Apagada, la terminal no se ve y no mide nada.
    if (letter.width === 0 || this.box.clientHeight === 0) {
      return;
    }
    const size = {
      rows: Math.max(1, Math.floor(this.box.clientHeight / letter.height)),
      columns: Math.max(1, Math.floor((this.box.clientWidth / letter.width) * PROBE_COLUMNS)),
    };
    if (size.rows === this.size?.rows && size.columns === this.size.columns) {
      return;
    }
    this.size = size;
    this.screen.resize(size);
    this.resized(size);
    this.draw();
  }
}
