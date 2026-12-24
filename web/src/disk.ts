// El disco, bloque a bloque: de qué fichero es cada uno y qué se acaba de leer o escribir.

import { create, setAttribute, setText } from './dom';
import { memorySize } from './format';
import type { BlockView, DiskView } from './protocol';
import type { Language, Texts } from './text';

export class DiskMap {
  private view: DiskView | undefined;
  private texts: Texts | undefined;
  private language: Language = 'es';
  private hovered: number | undefined;

  constructor(
    private readonly grid: HTMLElement,
    private readonly detail: HTMLElement,
    private readonly total: HTMLElement,
    private readonly unsaved: HTMLElement,
  ) {
    grid.addEventListener('pointerover', (event) => {
      this.hovered =
        event.target instanceof HTMLElement && event.target !== grid
          ? Array.prototype.indexOf.call(grid.children, event.target)
          : undefined;
      this.draw();
    });
    grid.addEventListener('pointerleave', () => {
      this.hovered = undefined;
      this.draw();
    });
  }

  show(view: DiskView, texts: Texts, language: Language): void {
    this.view = view;
    this.texts = texts;
    this.language = language;
    this.draw();
  }

  private draw(): void {
    const { view, texts, language } = this;
    if (view === undefined || texts === undefined) {
      return;
    }
    while (this.grid.childElementCount < view.blocks.length) {
      this.grid.append(create('i'));
    }
    while (this.grid.childElementCount > view.blocks.length) {
      this.grid.lastElementChild?.remove();
    }
    const block = this.hovered === undefined ? undefined : view.blocks[this.hovered];
    // Se enciende el fichero que se señala y, si no, el último que se ha usado.
    const file = (block === undefined ? view.lastFile : block.file) ?? undefined;
    view.blocks.forEach((each, index) => {
      const cell = this.grid.children[index];
      if (cell !== undefined) {
        setAttribute(cell, 'data-block', blockLook(each, file));
        setAttribute(cell, 'data-touch', each.touch ?? 'none');
        setAttribute(cell, 'data-unsaved', String(each.unsaved));
      }
    });
    const used = view.blocks.filter((each) => each.usage !== 'free').length;
    setText(
      this.total,
      texts.used(memorySize(used, language), memorySize(view.blocks.length, language)),
    );
    setText(this.unsaved, texts.unsaved(view.blocks.filter((each) => each.unsaved).length));
    setText(this.detail, this.describe(block, file, texts, language));
  }

  private describe(
    block: BlockView | undefined,
    fileIndex: number | undefined,
    texts: Texts,
    language: Language,
  ): string {
    const file = fileIndex === undefined ? undefined : this.view?.files[fileIndex];
    const parts: string[] = [];
    if (file !== undefined) {
      parts.push(file.path);
    }
    if (block === undefined) {
      if (file === undefined) {
        return texts.diskNote;
      }
      parts.push(`${file.size.toLocaleString(language)} B`);
      return parts.join(' · ');
    }
    parts.push(texts.blocks[block.usage]);
    if (block.touch !== null && block.touch !== undefined) {
      parts.push(texts.touches[block.touch]);
    }
    if (block.unsaved) {
      parts.push(texts.onlyInCache);
    }
    return parts.join(' · ');
  }
}

export function blockLook(block: BlockView, selected: number | undefined): string {
  switch (block.usage) {
    case 'free':
    case 'journal':
      return block.usage;
    case 'data':
    case 'index':
      return selected !== undefined && block.file === selected ? 'selected' : 'file';
    default:
      return 'system';
  }
}
