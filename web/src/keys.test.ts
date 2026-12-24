import { expect, test } from 'vitest';
import { keyToText, typedText } from './keys';

const plain = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };

test('special keys become what a terminal sends', () => {
  expect(keyToText({ ...plain, key: 'Enter' })).toBe('\r');
  expect(keyToText({ ...plain, key: 'ArrowUp' })).toBe('\x1b[A');
  expect(keyToText({ ...plain, key: 'Tab' })).toBe('\t');
  expect(keyToText({ ...plain, key: 'c', ctrlKey: true })).toBe('\x03');
  expect(keyToText({ ...plain, key: 'S', ctrlKey: true })).toBe('\x13');
  expect(keyToText({ ...plain, key: 'x', ctrlKey: true })).toBe('\x18');
});

test('the rest is left to the browser', () => {
  expect(keyToText({ ...plain, key: 'Tab', shiftKey: true })).toBeUndefined();
  expect(keyToText({ ...plain, key: 'a' })).toBeUndefined();
  expect(keyToText({ ...plain, key: 'r', ctrlKey: true })).toBeUndefined();
  expect(keyToText({ ...plain, key: 'Shift', ctrlKey: true })).toBeUndefined();
  expect(keyToText({ ...plain, key: 'c', metaKey: true })).toBeUndefined();
});

test('pasted text loses only what is not text', () => {
  expect(typedText('ls\ncafe\u0301 €\x1b[A\x7f\ta')).toBe('ls\rcafé €[A    a');
});
