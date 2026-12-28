import { SPECIES, type Species } from '../sim/animals';

const NAMES = ['Sheep', 'Penguins', 'Whales', 'Elephants', 'Foxes', 'Bears', 'Birds', 'Grog'];
const NOTES = ['like green', 'like ice', 'like deep sea', 'like green', 'chase sheep', 'like cold', 'go anywhere', 'breaks things'];
/** Friendliest first, trouble last. */
const ORDER: Species[] = [0, 3, 4, 6, 1, 5, 2, 7];

/** The popup that opens from the Animals tool. */
export class Pen {
  kind: Species = 0;
  onPick: (kind: Species) => void = () => undefined;
  /** Grog's card doubles as the way to send him home. */
  onRecall: () => void = () => undefined;
  private loose = false;
  private readonly el = document.getElementById('pen')!;
  private readonly tool = document.querySelector<HTMLButtonElement>('[data-tool=animals]')!;
  private readonly cards = new Map<Species, HTMLButtonElement>();

  constructor() {
    for (const kind of ORDER) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'card'; b.dataset.animal = SPECIES[kind];
      b.innerHTML = `<canvas width="176" height="152" aria-hidden="true"></canvas><b>${NAMES[kind]!}</b><small>${NOTES[kind]!}</small>`;
      b.addEventListener('click', () => { this.choose(kind); });
      this.el.append(b);
      this.cards.set(kind, b);
    }
    this.el.addEventListener('keydown', (e) => {
      const all = [...this.cards.values()], at = all.indexOf(document.activeElement as HTMLButtonElement);
      const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 }[e.key];
      if (e.key === 'Escape') { this.close(); this.tool.focus(); }
      if (step) { e.preventDefault(); all[(at + step + all.length) % all.length]!.focus(); }
      e.stopPropagation();
    });
    this.tool.setAttribute('aria-haspopup', 'true');
    this.sync();
  }

  get open(): boolean { return !this.el.hidden; }
  toggle(focus: boolean): void {
    if (this.open) { this.close(); return; }
    this.el.hidden = false;
    this.tool.setAttribute('aria-expanded', 'true');
    if (focus) this.cards.get(this.kind)!.focus();
  }
  close(): void { this.el.hidden = true; this.tool.setAttribute('aria-expanded', 'false'); }

  setLoose(loose: boolean): void { this.loose = loose; this.sync(); }

  /** Portraits are the real models, drawn once. */
  paint(portrait: (kind: Species, canvas: HTMLCanvasElement) => void): void {
    for (const [kind, card] of this.cards) portrait(kind, card.querySelector('canvas')!);
  }

  private choose(kind: Species): void {
    this.close();
    if (kind === 7 && this.loose) { this.onRecall(); return; }
    this.kind = kind;
    this.sync();
    this.onPick(kind);
  }

  private sync(): void {
    for (const [kind, card] of this.cards) card.setAttribute('aria-pressed', String(kind === this.kind));
    const grog = this.cards.get(7)!;
    grog.querySelector('small')!.textContent = this.loose ? 'send him home' : NOTES[7]!;
    this.tool.querySelector('span')!.textContent = NAMES[this.kind]!;
    this.tool.title = `Animals: ${NAMES[this.kind]!} (A)`;
  }
}
