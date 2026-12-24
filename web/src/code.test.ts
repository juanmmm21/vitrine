import { describe, expect, it } from 'vitest';

import { chooseCode, sourceLines } from './code';
import type { CodeView } from './protocol';

const code = (process: number, isOver = false): CodeView => ({
  process,
  program: 'hello',
  source: '',
  line: 1,
  start: 5,
  isOver,
});

describe('sourceLines', () => {
  it('keeps empty lines and drops only the last break', () => {
    expect(sourceLines('a\n\nb\n')).toEqual(['a', '', 'b']);
    expect(sourceLines('a\n\n')).toEqual(['a', '']);
  });
});

describe('chooseCode', () => {
  it('shows the program in view', () => {
    expect(chooseCode([code(3), code(4)], 4, false)).toEqual(code(4));
    expect(chooseCode([code(3)], 1, false)).toBeUndefined();
  });

  it('shows the one that has just finished until another is picked', () => {
    expect(chooseCode([code(3), code(4, true)], 1, false)).toEqual(code(4, true));
    expect(chooseCode([code(3), code(4, true)], 3, false)).toEqual(code(3));
    expect(chooseCode([code(4, true)], 1, true)).toBeUndefined();
  });
});
