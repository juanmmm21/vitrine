import { expect, test } from 'vitest';
import { callText, chooseProcess, hex, memorySize, milliseconds, seconds } from './format';
import type { Call } from './protocol';
import { pickLanguage } from './text';

test('numbers are written the way each language does', () => {
  expect(seconds(12_345_678, 'es')).toBe('1,235 s');
  expect(seconds(12_345_678, 'en')).toBe('1.235 s');
  expect(milliseconds(1_500_000, 'es')).toBe('150 ms');
  expect(memorySize(9, 'es')).toBe('36 KiB');
  expect(memorySize(32 * 1024, 'en')).toBe('128 MiB');
  expect(hex(0x8000_0000)).toBe('0x80000000');
});

test('calls and faults read differently', () => {
  const call: Call = {
    kind: 'call',
    step: 1,
    time: 1,
    process: 1,
    program: 'shell',
    name: 'write',
    arguments: '"a"',
    result: '1',
  };
  expect(callText(call)).toBe('write("a")');
  const fault: Call = { ...call, kind: 'fault', name: 'page fault', arguments: '0x80000000' };
  expect(callText(fault)).toBe('page fault 0x80000000');
});

test('looks at the chosen process while it lives, and else at the newest', () => {
  const processes = [
    { id: 1, state: 'waiting' },
    { id: 4, state: 'running' },
    { id: 5, state: 'finished' },
  ];
  expect(chooseProcess(1, processes)).toBe(1);
  expect(chooseProcess(undefined, processes)).toBe(4);
  expect(chooseProcess(5, processes)).toBe(4);
  expect(chooseProcess(undefined, [])).toBe(0);
});

test('speaks the language of the visitor', () => {
  expect(pickLanguage(null, ['es-ES', 'en'])).toBe('es');
  expect(pickLanguage(null, ['fr'])).toBe('en');
  expect(pickLanguage('en', ['es'])).toBe('en');
  expect(pickLanguage(null, [])).toBe('es');
});
