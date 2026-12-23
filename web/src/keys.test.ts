import { expect, test } from 'vitest';
import { keyToText, typedText } from './keys';

const plain = { ctrlKey: false, metaKey: false, altKey: false };

test('special keys become what a terminal sends', () => {
  expect(keyToText({ ...plain, key: 'Enter' })).toBe('\r');
  expect(keyToText({ ...plain, key: 'ArrowUp' })).toBe('\x1b[A');
  expect(keyToText({ ...plain, key: 'c', ctrlKey: true })).toBe('\x03');
});

test('the rest is left to the browser', () => {
  expect(keyToText({ ...plain, key: 'Tab' })).toBeUndefined();
  expect(keyToText({ ...plain, key: 'a' })).toBeUndefined();
  expect(keyToText({ ...plain, key: 'r', ctrlKey: true })).toBeUndefined();
  expect(keyToText({ ...plain, key: 'c', metaKey: true })).toBeUndefined();
});

test('pasted text keeps what the system can read', () => {
  expect(typedText('ls\ncafé €')).toBe('ls\rcafe ');
});
