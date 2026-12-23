// La memoria física, página a página, con el dueño de cada una.

import { create, setAttribute, setText } from './dom';
import { hex, memorySize } from './format';
import { PAGE_SIZE, RAM_START, type Frame, type MemoryView } from './protocol';
import type { Language, Texts } from './text';

export class Memory {
  private view: MemoryView | undefined;
  private texts: Texts | undefined;
  private names = new Map<number, string>();
  private hovered: number | undefined;

  constructor(
    private readonly grid: HTMLElement,
    private readonly detail: HTMLElement,
    private readonly regions: HTMLElement,
    private readonly total: HTMLElement,
    choose: (process: number) => void,
  ) {
    const indexOf = (event: Event) =>
      event.target instanceof HTMLElement && event.target !== grid
        ? Array.prototype.indexOf.call(grid.children, event.target)
        : undefined;
    grid.addEventListener('pointerover', (event) => {
      this.hovered = indexOf(event);
      this.describe();
    });
    grid.addEventListener('pointerleave', () => {
      this.hovered = undefined;
      this.describe();
    });
    grid.addEventListener('click', (event) => {
      const index = indexOf(event);
      const owner = index === undefined ? 0 : (this.view?.frames[index]?.process ?? 0);
      if (owner !== 0) {
        choose(owner);
      }
    });
  }

  show(
    view: MemoryView,
    names: Map<number, string>,
    selected: number,
    texts: Texts,
    language: Language,
  ): void {
    this.view = view;
    this.texts = texts;
    this.names = names;
    while (this.grid.childElementCount < view.frames.length) {
      this.grid.append(create('i'));
    }
    while (this.grid.childElementCount > view.frames.length) {
      this.grid.lastElementChild?.remove();
    }
    view.frames.forEach((frame, index) => {
      const cell = this.grid.children[index];
      if (cell !== undefined) {
        setAttribute(cell, 'data-use', frame.usage);
        setAttribute(cell, 'data-owner', ownerOf(frame, selected));
      }
    });
    const used = view.frames.filter((frame) => frame.usage !== 'free').length;
    setText(
      this.total,
      texts.used(memorySize(used, language), memorySize(view.totalFrames, language)),
    );
    this.showRegions(selected, language);
    this.describe();
  }

  private showRegions(selected: number, language: Language): void {
    const { view, texts } = this;
    if (view === undefined || texts === undefined) {
      return;
    }
    const lines = view.regions
      .filter((region) => region.process === selected)
      .map((region) => ({
        usage: region.usage,
        address: hex(region.start),
        size: memorySize((region.end - region.start) / PAGE_SIZE, language),
        name: texts.uses[region.usage],
      }));
    const key = JSON.stringify([selected, lines]);
    if (this.regions.dataset.key === key) {
      return;
    }
    this.regions.dataset.key = key;
    this.regions.replaceChildren(
      ...lines.map((line) => {
        const item = create('li');
        const mark = create('i');
        mark.dataset.use = line.usage;
        mark.dataset.owner = 'selected';
        item.append(
          mark,
          create('span', 'region-name', line.name),
          create('span', 'region-address', line.address),
          create('span', 'region-size', line.size),
        );
        return item;
      }),
    );
  }

  /** Qué es la página que se señala. */
  private describe(): void {
    const { view, texts, hovered } = this;
    if (view === undefined || texts === undefined) {
      return;
    }
    const frame = hovered === undefined ? undefined : view.frames[hovered];
    if (hovered === undefined || frame === undefined) {
      setText(this.detail, texts.memoryNote);
      return;
    }
    const parts = [hex(RAM_START + hovered * PAGE_SIZE)];
    const owner = this.names.get(frame.process);
    if (owner !== undefined) {
      parts.push(owner);
    }
    parts.push(texts.uses[frame.usage]);
    if (frame.address !== null && frame.address !== undefined) {
      parts.push(`→ ${hex(frame.address)}`);
    }
    setText(this.detail, parts.join(' · '));
  }
}

function ownerOf(frame: Frame, selected: number): string {
  if (frame.process === 0) {
    return 'none';
  }
  return frame.process === selected ? 'selected' : 'other';
}
