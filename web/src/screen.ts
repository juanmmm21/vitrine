// Lo que hay escrito en la terminal. Entiende lo que usan los programas de Vitrine. Tiene dos
// pantallas: la de siempre, con líneas que no se parten aquí porque de eso se encarga la página, y
// otra aparte para los programas que la usan entera, que es una rejilla.

const MAX_LINES = 1000;
const ESCAPE = '\x1b';

export interface Size {
  rows: number;
  columns: number;
}

export type Style = 'plain' | 'reverse' | 'green';

interface Cell {
  character: string;
  style: Style;
}

/** Letras seguidas con el mismo aspecto. */
export interface Run {
  text: string;
  style: Style;
  isCursor: boolean;
}

const EMPTY: Cell = { character: ' ', style: 'plain' };
const STYLES: Partial<Record<string, Style>> = {
  '': 'plain',
  0: 'plain',
  7: 'reverse',
  32: 'green',
};

/** La pantalla de los programas que la usan entera. */
class Grid {
  private cells: Cell[][];
  private row = 0;
  private column = 0;
  private style: Style = 'plain';
  private isCursorVisible = true;

  constructor(private size: Size) {
    this.cells = blank(size);
  }

  resize(size: Size): void {
    const old = this.cells;
    this.cells = blank(size).map((row, y) => row.map((cell, x) => old[y]?.[x] ?? cell));
    this.size = size;
    this.moveTo(this.row, this.column);
  }

  put(character: string): void {
    switch (character) {
      case '\r':
        this.column = 0;
        break;
      case '\n':
        this.moveTo(this.row + 1, 0);
        break;
      case '\b':
        this.moveTo(this.row, this.column - 1);
        break;
      default: {
        // Lo que se sale por la derecha se pierde: puede venir de cuando la terminal era mayor.
        const row = this.cells[this.row];
        if (character >= ' ' && row !== undefined && this.column < this.size.columns) {
          row[this.column] = { character, style: this.style };
          this.column += 1;
        }
      }
    }
  }

  control(order: string, numbers: string[]): void {
    const first = Number(numbers[0] ?? '') || 1;
    switch (order) {
      case 'H':
        this.moveTo(first - 1, (Number(numbers[1] ?? '') || 1) - 1);
        break;
      case 'D':
        this.moveTo(this.row, this.column - first);
        break;
      case 'J':
        this.cells = blank(this.size);
        break;
      case 'K':
        this.cells[this.row]?.fill(EMPTY, numbers[0] === '2' ? 0 : this.column);
        break;
      case 'm':
        this.style = STYLES[numbers[0] ?? ''] ?? this.style;
        break;
    }
  }

  showCursor(isVisible: boolean): void {
    this.isCursorVisible = isVisible;
  }

  get rows(): Run[][] {
    return this.cells.map((row, y) => {
      const runs: Run[] = [];
      row.forEach(({ character, style }, x) => {
        const isCursor = this.isCursorVisible && y === this.row && x === this.column;
        const last = runs.at(-1);
        if (last !== undefined && last.style === style && !last.isCursor && !isCursor) {
          last.text += character;
        } else {
          runs.push({ text: character, style, isCursor });
        }
      });
      return runs;
    });
  }

  private moveTo(row: number, column: number): void {
    this.row = Math.max(0, Math.min(row, this.size.rows - 1));
    this.column = Math.max(0, Math.min(column, this.size.columns - 1));
  }
}

function blank({ rows, columns }: Size): Cell[][] {
  return Array.from({ length: rows }, () => Array.from({ length: columns }, () => EMPTY));
}

export class Screen {
  private lines: string[] = [''];
  private column = 0;
  private decoder = new TextDecoder();
  /** Una orden de control a medio llegar. */
  private pending = '';
  private grid: Grid | undefined;
  private size: Size = { rows: 24, columns: 80 };

  clear(): void {
    this.lines = [''];
    this.column = 0;
    this.decoder = new TextDecoder();
    this.pending = '';
    this.grid = undefined;
  }

  resize(size: Size): void {
    this.size = size;
    this.grid?.resize(size);
  }

  write(bytes: Uint8Array): void {
    for (const character of this.decoder.decode(bytes, { stream: true })) {
      this.put(character);
    }
    this.lines.splice(0, this.lines.length - MAX_LINES);
  }

  get text(): string {
    return this.lines.join('\n');
  }

  /** Las filas de la pantalla aparte, si hay un programa usándola. */
  get fullScreen(): Run[][] | undefined {
    return this.grid?.rows;
  }

  /** La última línea, partida por donde está el cursor. */
  get cursorLine(): { before: string; at: string; after: string } {
    const line = Array.from(this.current);
    return {
      before: line.slice(0, this.column).join(''),
      at: line[this.column] ?? ' ',
      after: line.slice(this.column + 1).join(''),
    };
  }

  get linesAbove(): string {
    return this.lines
      .slice(0, -1)
      .map((line) => `${line}\n`)
      .join('');
  }

  private get current(): string {
    return this.lines.at(-1) ?? '';
  }

  private set current(line: string) {
    this.lines[this.lines.length - 1] = line;
  }

  private put(character: string): void {
    if (this.pending !== '' || character === ESCAPE) {
      this.receive(character);
      return;
    }
    if (this.grid !== undefined) {
      this.grid.put(character);
      return;
    }
    switch (character) {
      case '\r':
        this.column = 0;
        break;
      case '\n':
        this.lines.push('');
        this.column = 0;
        break;
      case '\b':
        this.column = Math.max(0, this.column - 1);
        break;
      default:
        if (character >= ' ') {
          const line = Array.from(this.current);
          while (line.length < this.column) {
            line.push(' ');
          }
          line[this.column] = character;
          this.current = line.join('');
          this.column += 1;
        }
    }
  }

  /** Las órdenes son `ESC [`, números y una letra que dice cuál es. */
  private receive(character: string): void {
    this.pending += character;
    if (this.pending === ESCAPE || this.pending === `${ESCAPE}[`) {
      return;
    }
    if (this.pending.startsWith(`${ESCAPE}[`) && /[0-9;?]/.test(character)) {
      return;
    }
    const numbers = this.pending.slice(2, -1);
    this.pending = '';
    this.control(character, numbers);
  }

  /** Lo que no se conoce se ignora entero, sin ensuciar la pantalla. */
  private control(order: string, numbers: string): void {
    if (numbers === '?1049') {
      this.grid = order === 'h' ? new Grid(this.size) : undefined;
    } else if (numbers === '?25') {
      this.grid?.showCursor(order === 'h');
    } else if (this.grid !== undefined) {
      this.grid.control(order, numbers.split(';'));
    } else if (order === 'K') {
      const line = numbers === '2' ? [] : Array.from(this.current).slice(0, this.column);
      this.current = line.join('');
    } else if (order === 'D') {
      this.column = Math.max(0, this.column - (Number(numbers) || 1));
    } else if (order === 'J') {
      this.lines = [''];
      this.column = 0;
    }
  }
}
