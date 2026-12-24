// Las teclas del navegador, en los bytes que manda una terminal.

const SPECIAL: Record<string, string> = {
  Enter: '\r',
  Tab: '\t',
  Escape: '\x1b',
  Backspace: '\x7f',
  Delete: '\x1b[3~',
  ArrowUp: '\x1b[A',
  ArrowDown: '\x1b[B',
  ArrowRight: '\x1b[C',
  ArrowLeft: '\x1b[D',
  Home: '\x1b[H',
  End: '\x1b[F',
  PageUp: '\x1b[5~',
  PageDown: '\x1b[6~',
};

/** Las que usa algún programa. Las demás siguen siendo del navegador. */
const CONTROL = 'acelsux';

export interface KeyPress {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/**
 * Lo que hay que mandar, o `undefined` si la tecla es cosa del navegador. Las letras no pasan por
 * aquí, sino por el cuadro de texto: es lo único que funciona con el teclado de un móvil.
 */
export function keyToText(press: KeyPress): string | undefined {
  if (press.metaKey || press.altKey) {
    return undefined;
  }
  if (press.ctrlKey) {
    const key = press.key.toLowerCase();
    return key.length === 1 && CONTROL.includes(key) ? controlKey(key) : undefined;
  }
  // Mayúsculas y tabulador es la salida para quien recorre la página con el teclado.
  if (press.key === 'Tab' && press.shiftKey) {
    return undefined;
  }
  return SPECIAL[press.key];
}

/** Lo que manda Ctrl con esa letra. */
export function controlKey(letter: string): string {
  return String.fromCharCode(letter.toLowerCase().charCodeAt(0) & 0x1f);
}

/** Lo pegado o tecleado de golpe. */
export function typedText(text: string): string {
  return (
    text
      .normalize('NFC')
      .replace(/\r?\n/g, '\r')
      // Un tabulador pegado completaría nombres en la terminal.
      .replace(/\t/g, '    ')
      .replace(/[^\r\P{Cc}]/gu, '')
  );
}
