// El código de un programa hecho en C, con la línea por la que va.

import { create, setText } from './dom';
import type { CodeView } from './protocol';
import type { Texts } from './text';

export class Code {
  private source = '';
  private process = 0;
  private current: HTMLElement | undefined;

  constructor(
    private readonly note: HTMLElement,
    private readonly list: HTMLElement,
  ) {
    // La memoria de al lado crece cuando llega un programa, y le quita sitio.
    new ResizeObserver(() => {
      if (this.current !== undefined) {
        this.follow(this.current);
      }
    }).observe(list);
  }

  show(code: CodeView, texts: Texts): void {
    const { line, isOver } = code;
    const place = line === null || line === undefined ? texts.beforeMain : texts.line(line);
    setText(this.note, `${code.program} · ${isOver ? texts.over : place}`);
    if (code.source !== this.source || code.process !== this.process) {
      this.source = code.source;
      this.process = code.process;
      this.current = undefined;
      this.list.replaceChildren(
        ...sourceLines(code.source).map((text) => create('li', 'code-line', text)),
      );
      this.list.scrollTop = 0;
    }
    const next = isOver ? undefined : this.list.children[(line ?? 0) - 1];
    if (next === this.current) {
      return;
    }
    this.current?.removeAttribute('aria-current');
    this.current = next instanceof HTMLElement ? next : undefined;
    if (this.current !== undefined) {
      this.current.setAttribute('aria-current', 'step');
      this.follow(this.current);
    }
  }

  /** Solo se mueve si la línea no se ve entera: al saltar de una a otra cercana, el texto está quieto. */
  private follow(line: HTMLElement): void {
    const top = line.offsetTop;
    const { scrollTop, clientHeight } = this.list;
    if (top < scrollTop || top + line.offsetHeight > scrollTop + clientHeight) {
      this.list.scrollTop = top - clientHeight / 3;
    }
  }
}

/** El salto final no es otra línea. */
export function sourceLines(source: string): string[] {
  return source.replace(/\n$/, '').split('\n');
}

/** El del programa al que se mira o, si no se ha elegido ninguno, el del que acaba de terminar. */
export function chooseCode(
  codes: readonly CodeView[],
  selected: number,
  isChosen: boolean,
): CodeView | undefined {
  const own = codes.find((code) => code.process === selected);
  return own ?? (isChosen ? undefined : codes.find((code) => code.isOver));
}
