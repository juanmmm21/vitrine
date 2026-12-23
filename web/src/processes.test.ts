import { expect, test } from 'vitest';
import { lanePath } from './processes';

const turn = (process: number, start: number, end: number) => ({
  process,
  program: 'primes',
  start,
  end,
});

test('draws only the turns of its process, on the scale of the window', () => {
  const view = { time: 2000, window: 1000, turns: [turn(1, 1100, 1200), turn(2, 1200, 1300)] };
  expect(lanePath(view, 1)).toBe('M100.0 0h100.0v10h-100.0z');
  expect(lanePath(view, 3)).toBe('');
});

test('cuts what came before the window and keeps what is too short to see', () => {
  const view = { time: 2000, window: 1000, turns: [turn(1, 500, 1100), turn(1, 2000, 2000)] };
  expect(lanePath(view, 1)).toBe('M0.0 0h100.0v10h-100.0zM997.0 0h3.0v10h-3.0z');
});
