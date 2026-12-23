// Las teclas del navegador, en los bytes que manda una terminal.

const SPECIAL: Record<string, string> = {
  Enter: '\r',
  Backspace: '\x7f',
  ArrowUp: '\x1b[A',
  ArrowDown: '\x1b[B',
};

export interface KeyPress {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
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
    return press.key.toLowerCase() === 'c' ? '\x03' : undefined;
  }
  return SPECIAL[press.key];
}

/** Lo pegado o tecleado de golpe. El sistema solo entiende ASCII. */
export function typedText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\r?\n/g, '\r')
    .replace(/[^\r\x20-\x7e]/g, '');
}
