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

test('keeps the column when a line is erased', () => {
  expect(show('abc\x1b[2Kd').text).toBe('   d');
  expect(show('abcd\x1b[2D\x1b[K').text).toBe('ab');
});

test('moves left inside a line', () => {
  expect(show('$ list\x1b[3D').cursorLine).toEqual({ before: '$ l', at: 'i', after: 'st' });
});

test('clears everything', () => {
  expect(show('uno\r\ndos\x1b[H\x1b[2J\x1b[3J$ ').text).toBe('$ ');
});

const plain = (screen: Screen) =>
  screen.fullScreen?.map((row) =>
    row
      .map((run) => run.text)
      .join('')
      .trimEnd(),
  );

function full(...chunks: string[]): Screen {
  const screen = new Screen();
  screen.resize({ rows: 3, columns: 8 });
  screen.write(new TextEncoder().encode(['$ edit\r\n', '\x1b[?1049h\x1b[2J', ...chunks].join('')));
  return screen;
}

test('a full screen program draws anywhere and leaves no trace', () => {
  const screen = full('\x1b[2;3Hhola\x1b[1;1Ha\x1b[99;99Hz');
  expect(plain(screen)).toEqual(['a', '  hola', '       z']);
  screen.write(new TextEncoder().encode('\x1b[?1049l$ '));
  expect(screen.fullScreen).toBeUndefined();
  expect(screen.text).toBe('$ edit\n$ ');
});

test('erases to the end of the row, or all of it', () => {
  expect(plain(full('abcdef\x1b[1;3H\x1b[K'))).toEqual(['ab', '', '']);
  expect(plain(full('abcdef\x1b[1;3H\x1b[2K'))).toEqual(['', '', '']);
});

test('joins what looks the same and sets the cursor apart', () => {
  const row = (screen: Screen) => screen.fullScreen?.[0];
  expect(row(full('\x1b[7mab\x1b[0mc\x1b[32m██\x1b[0m\x1b[1;2H'))).toEqual([
    { text: 'a', style: 'reverse', isCursor: false },
    { text: 'b', style: 'reverse', isCursor: true },
    { text: 'c', style: 'plain', isCursor: false },
    { text: '██', style: 'green', isCursor: false },
    { text: '   ', style: 'plain', isCursor: false },
  ]);
  expect(row(full('\x1b[?25l'))).toHaveLength(1);
});

test('what does not fit is lost, not moved', () => {
  expect(plain(full('0123456789\r\nx'))).toEqual(['01234567', 'x', '']);
});

test('keeps what still fits when the size changes', () => {
  const screen = full('abcdefgh\x1b[3;1Hz');
  screen.resize({ rows: 2, columns: 4 });
  expect(plain(screen)).toEqual(['abcd', '']);
  screen.resize({ rows: 3, columns: 5 });
  expect(plain(screen)).toEqual(['abcd', '', '']);
});
