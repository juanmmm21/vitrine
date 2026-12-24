import { expect, test } from 'vitest';
import { blockLook } from './disk';
import type { BlockView } from './protocol';

const block = (usage: BlockView['usage'], file?: number): BlockView => ({
  usage,
  file,
  touch: undefined,
  unsaved: false,
});

test('each block looks like what it is', () => {
  expect(blockLook(block('free'), 0)).toBe('free');
  expect(blockLook(block('journal'), 0)).toBe('journal');
  expect(
    ['superblock', 'bitmap', 'inodes'].map((usage) => blockLook(block(usage as 'bitmap'), 0)),
  ).toEqual(['system', 'system', 'system']);
});

test('the blocks of the chosen file stand out, the first file too', () => {
  expect(blockLook(block('data', 0), 0)).toBe('selected');
  expect(blockLook(block('index', 3), 3)).toBe('selected');
  expect(blockLook(block('data', 2), 0)).toBe('file');
  expect(blockLook(block('data', undefined), undefined)).toBe('file');
});
