import { expect, test } from 'vitest';
import { statusText } from './network';
import type { Connection, NetworkView } from './protocol';
import { TEXTS } from './text';

const names = new Map([[3, 'chat']]);

function status(address: string | null, connections: Partial<Connection>[]): string {
  const view: NetworkView = {
    address,
    connections: connections.map((connection) => ({
      process: 0,
      state: 'connected',
      localPort: 4000,
      remote: null,
      ...connection,
    })),
    packets: [],
  };
  return statusText(view, names, TEXTS.en);
}

test('says how to talk to another computer until somebody does', () => {
  expect(status(null, [])).toBe('');
  const how = 'Open another, type chat here and chat 10.0.0.1 there.';
  expect(status('10.0.0.1', [])).toBe(how);
  expect(status('10.0.0.1', [{ state: 'closed' }])).toBe(how);
});

test('says who each connection belongs to, if anybody', () => {
  const text = status('10.0.0.1', [
    { process: 3, state: 'listening' },
    { state: 'closing', remote: '10.0.0.2:80' },
  ]);
  expect(text).toBe('chat: waiting on port 4000 · leaving 10.0.0.2:80');
});
