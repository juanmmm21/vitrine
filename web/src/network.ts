// La red: con quién habla este ordenador y qué pasa por su cable.

import { create, setText } from './dom';
import { seconds } from './format';
import type { Connection, NetworkView, Packet } from './protocol';
import type { Language, Texts } from './text';

export class Network {
  private key = '';

  constructor(
    private readonly address: HTMLElement,
    private readonly status: HTMLElement,
    private readonly list: HTMLElement,
  ) {}

  show(
    view: NetworkView,
    names: ReadonlyMap<number, string>,
    texts: Texts,
    language: Language,
  ): void {
    setText(this.address, view.address ?? texts.searchingAddress);
    setText(this.status, statusText(view, names, texts));
    const last = view.packets.at(-1);
    const key = [view.packets.length, view.packets[0]?.time, last?.time, last?.kind, language];
    if (key.join('|') === this.key) {
      return;
    }
    this.key = key.join('|');
    // Se sigue a la última salvo que se esté mirando más arriba.
    const box = this.list;
    const following = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    box.replaceChildren(...view.packets.map((packet) => line(packet, texts, language)));
    if (following) {
      box.scrollTop = box.scrollHeight;
    }
  }
}

function line(packet: Packet, texts: Texts, language: Language): HTMLLIElement {
  const item = create('li', 'packet');
  item.dataset.sent = String(packet.isSent);
  item.dataset.kind = packet.kind;
  item.title = `${packet.source} → ${packet.target} · ${String(packet.length)} B`;
  const arrow = create('span', 'packet-arrow', packet.isSent ? '→' : '←');
  arrow.setAttribute('aria-hidden', 'true');
  item.append(
    arrow,
    create('span', 'visually-hidden', packet.isSent ? texts.sent : texts.received),
    create('span', 'packet-text', texts.packets[packet.kind](packet.detail)),
    create('span', 'call-time', seconds(packet.time, language)),
  );
  return item;
}

/** Las conexiones que hay y, si no hay ninguna, cómo tener una. */
export function statusText(
  view: NetworkView,
  names: ReadonlyMap<number, string>,
  texts: Texts,
): string {
  const open = view.connections.filter((connection) => connection.state !== 'closed');
  if (open.length === 0) {
    const { address } = view;
    return address === null || address === undefined ? '' : texts.howToTalk(address);
  }
  return open.map((connection) => connectionText(connection, names, texts)).join(' · ');
}

function connectionText(
  connection: Connection,
  names: ReadonlyMap<number, string>,
  texts: Texts,
): string {
  const place = connection.remote ?? String(connection.localPort);
  const text = `${texts.connections[connection.state]} ${place}`;
  const program = names.get(connection.process);
  return program === undefined ? text : `${program}: ${text}`;
}
