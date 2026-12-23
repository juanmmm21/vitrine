import { expect, test } from 'vitest';
import { Screen } from './screen';

function show(...chunks: string[]): Screen {
  const screen = new Screen();
  for (const chunk of chunks) {
    screen.write(new TextEncoder().encode(chunk));
  }
  return screen;
}

test('writes lines', () => {
  expect(show('uno\r\ndos').text).toBe('uno\ndos');
});

test('erases with a backspace, a space and another backspace', () => {
  const screen = show('$ lss', '\b \b');
  expect(screen.text).toBe('$ ls ');
  expect(screen.cursorLine).toEqual({ before: '$ ls', at: ' ', after: '' });
});

test('redraws a line', () => {
  expect(show('$ primes', '\r\x1b[2K$ ls').text).toBe('$ ls');
});

test('understands orders and letters cut in half', () => {
  const screen = show('viejo\r\x1b', '[2', 'Kñ');
  expect(screen.text).toBe('ñ');
  const bytes = new TextEncoder().encode('ñ');
  const split = new Screen();
  split.write(bytes.slice(0, 1));
  split.write(bytes.slice(1));
  expect(split.text).toBe('ñ');
});

test('ignores the orders it does not know', () => {
  expect(show('a\x1b[31mb\x1b[?25lc').text).toBe('abc');
});

test('forgets the oldest lines', () => {
  const lines = show('x\r\n'.repeat(3000)).text.split('\n');
  expect(lines).toHaveLength(1000);
});

test('starts again', () => {
  const screen = show('algo\x1b[');
  screen.clear();
  screen.write(new TextEncoder().encode('nuevo'));
  expect(screen.text).toBe('nuevo');
});
