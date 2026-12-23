// Lo que hay escrito en la terminal. Entiende lo que usan los programas de Vitrine: texto en
// UTF-8, retroceso, vuelta al principio y borrar la línea. Las líneas no se parten aquí: de eso se
// encarga la página, que sabe lo ancha que es.

const MAX_LINES = 1000;
const ESCAPE = '\x1b';

export class Screen {
  private lines: string[] = [''];
  private column = 0;
  private decoder = new TextDecoder();
  /** Una orden de control a medio llegar. */
  private pending = '';

  clear(): void {
    this.lines = [''];
    this.column = 0;
    this.decoder = new TextDecoder();
    this.pending = '';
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
      this.control(character);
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
          line[this.column] = character;
          this.current = line.join('');
          this.column += 1;
        }
    }
  }

  /** Las órdenes son `ESC [`, números y una letra que dice cuál es. */
  private control(character: string): void {
    this.pending += character;
    if (this.pending === ESCAPE || this.pending === `${ESCAPE}[`) {
      return;
    }
    if (this.pending.startsWith(`${ESCAPE}[`) && /[0-9;?]/.test(character)) {
      return;
    }
    if (this.pending === `${ESCAPE}[2K`) {
      this.current = '';
    }
    // Lo que no se conoce se ignora entero, sin ensuciar la pantalla.
    this.pending = '';
  }
}
