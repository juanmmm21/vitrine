import { create } from './dom';
import { callText, seconds } from './format';
import type { Call } from './protocol';
import type { Language, Texts } from './text';

export class Calls {
  private key = '';

  constructor(private readonly list: HTMLElement) {}

  show(calls: Call[], selected: number, texts: Texts, language: Language): void {
    const last = calls.at(-1);
    const key = [
      calls.length,
      calls[0]?.step,
      last?.step,
      calls.map((call) => call.result ?? '').join(),
      selected,
      language,
    ].join('|');
    if (key === this.key) {
      return;
    }
    this.key = key;
    if (calls.length === 0) {
      this.list.replaceChildren(create('li', 'calls-empty', texts.noCalls));
      return;
    }
    // Se sigue a la última salvo que se esté mirando más arriba.
    const box = this.list;
    const following = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    box.replaceChildren(...calls.map((call) => line(call, selected, texts, language)));
    if (following) {
      box.scrollTop = box.scrollHeight;
    }
  }
}

function line(call: Call, selected: number, texts: Texts, language: Language): HTMLLIElement {
  const item = create('li', 'call');
  item.dataset.kind = call.kind;
  item.dataset.owner = call.process === selected ? 'selected' : 'other';
  const text = create('span', 'call-text', callText(call));
  item.append(
    create('span', 'call-time', seconds(call.time, language)),
    create('span', 'call-program', call.program),
    text,
  );
  if (call.kind === 'fault') {
    item.append(create('span', 'call-result', `✕ ${texts.fault}`));
  } else if (call.result !== null && call.result !== undefined) {
    item.append(create('span', 'call-result', `→ ${String(call.result)}`));
  } else {
    item.append(create('span', 'call-result', '…'));
  }
  return item;
}
