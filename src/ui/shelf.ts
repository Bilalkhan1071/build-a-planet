import type { View } from './looks';
import type { Tool } from './tools';

/** Wires up the tools and finger sizes. Arrow keys move within each group, like any radio group. */
export class Shelf {
  tool: Tool = 'raise';
  size = 1;
  view: View = 'planet';
  onView: () => void = () => undefined;

  constructor(private readonly onChange: () => void) {
    for (const group of document.querySelectorAll<HTMLElement>('[role=radiogroup]')) {
      const items = [...group.querySelectorAll<HTMLButtonElement>('[role=radio]')];
      for (const [i, item] of items.entries()) {
        item.addEventListener('click', () => { this.choose(item); });
        item.addEventListener('keydown', (e) => {
          const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
          if (!step) return;
          e.preventDefault(); e.stopPropagation();
          const next = items[(i + step + items.length) % items.length]!;
          next.focus(); this.choose(next);
        });
      }
    }
    this.sync();
  }

  pickTool(tool: Tool): void { this.tool = tool; this.sync(); this.onChange(); }
  /** Choosing a finger size means you want to sculpt, so it puts the wheel down. */
  pickSize(size: number): void {
    if (this.tool === 'spin') this.tool = 'raise';
    this.size = Math.max(0, Math.min(2, size));
    this.sync(); this.onChange();
  }

  pickView(view: View): void { this.view = view; this.sync(); this.onView(); }

  private choose(item: HTMLButtonElement): void {
    if (item.dataset.view) this.pickView(item.dataset.view as View);
    else if (item.dataset.tool) this.pickTool(item.dataset.tool as Tool);
    else this.pickSize(Number(item.dataset.size));
  }

  private sync(): void {
    const mark = (el: HTMLElement, on: boolean) => { el.setAttribute('aria-checked', String(on)); el.tabIndex = on ? 0 : -1; };
    document.querySelectorAll<HTMLElement>('[data-tool]').forEach((el) => { mark(el, el.dataset.tool === this.tool); });
    document.querySelectorAll<HTMLElement>('[data-size]').forEach((el) => { mark(el, Number(el.dataset.size) === this.size); });
    document.querySelectorAll<HTMLElement>('[data-view][role=radio]').forEach((el) => { mark(el, el.dataset.view === this.view); });
    document.querySelector<HTMLElement>('.fingers')!.dataset.off = String(this.tool === 'spin');
  }
}
