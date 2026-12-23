import { find, setText } from './dom';
import { keyToText, typedText } from './keys';
import { Screen } from './screen';

export class Terminal {
  private readonly screen = new Screen();
  private readonly box = find('#screen', HTMLElement);
  private readonly above = find('#screen-above', HTMLElement);
  private readonly before = find('#screen-before', HTMLElement);
  private readonly cursor = find('#screen-cursor', HTMLElement);
  private readonly after = find('#screen-after', HTMLElement);
  private readonly input = find('#keyboard', HTMLTextAreaElement);

  constructor(private readonly send: (text: string) => void) {
    this.input.addEventListener('keydown', (event) => {
      const text = keyToText(event);
      // Con algo seleccionado, Ctrl+C es copiar.
      const copying = text === '\x03' && getSelection()?.isCollapsed === false;
      if (text !== undefined && !copying && !event.isComposing) {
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
    const line = this.screen.cursorLine;
    setText(this.above, this.screen.linesAbove);
    setText(this.before, line.before);
    setText(this.cursor, line.at);
    setText(this.after, line.after);
    this.box.scrollTop = this.box.scrollHeight;
  }
}
