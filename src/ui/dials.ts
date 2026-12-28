import { DEFAULTS, RANGE, type Globals } from '../sim/climate';

const say: Record<keyof Globals, (v: number) => string> = {
  sea: (v) => { const n = Math.round(v * 200); return n === 0 ? 'Usual' : n > 0 ? `+${n}` : `\u2212${-n}`; },
  sun: (v) => `${Math.round(v * 100)}%`,
  tilt: (v) => `${Math.round(v)}\u00b0`,
  spin: (v) => `${v.toFixed(1)}\u00d7`,
};
const long: Record<keyof Globals, string> = { sea: 'Sea level', sun: 'Sun strength', tilt: 'Tilt', spin: 'Spin speed' };

/** Four clay dials with a pressed notch. Drag up or right for more, or use the arrow keys. Double-click resets. */
export class Dials {
  values: Globals = { ...DEFAULTS };
  /** `start` is true once per drag, so each drag is one undo. */
  onTurn: (values: Globals, start: boolean) => void = () => undefined;
  onDone: () => void = () => undefined;
  onHold: (name: keyof Globals | null) => void = () => undefined;
  private readonly els = new Map<keyof Globals, HTMLElement>();
  private keyTimer = 0;
  private keyed = false;

  constructor() {
    for (const el of document.querySelectorAll<HTMLElement>('.dial')) {
      const name = el.dataset.dial as keyof Globals;
      this.els.set(name, el);
      let from: { x: number; y: number; at: number } | null = null, started = false;
      el.addEventListener('pointerdown', (e) => {
        el.setPointerCapture(e.pointerId);
        from = { x: e.clientX, y: e.clientY, at: this.share(name) };
        started = false;
        el.classList.add('held');
        this.onHold(name);
      });
      el.addEventListener('pointermove', (e) => {
        if (!from) return;
        const far = e.clientX - from.x - (e.clientY - from.y);
        if (!started && Math.abs(far) < 3) return;
        this.turn(name, from.at + far / 190, !started);
        started = true;
      });
      const drop = () => {
        if (!from) return;
        from = null;
        el.classList.remove('held');
        this.onHold(null);
        if (started) this.onDone();
      };
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, drop);
      el.addEventListener('dblclick', () => { const [lo, hi] = RANGE[name]; this.turn(name, (DEFAULTS[name] - lo) / (hi - lo), true); this.onDone(); });
      el.addEventListener('keydown', (e) => {
        const step = { ArrowUp: 0.04, ArrowRight: 0.04, ArrowDown: -0.04, ArrowLeft: -0.04, PageUp: 0.2, PageDown: -0.2, Home: -2, End: 2 }[e.key];
        if (!step) return;
        e.preventDefault(); e.stopPropagation();
        this.turn(name, this.share(name) + step, !this.keyed);
        this.keyed = true;
        this.onHold(name);
        clearTimeout(this.keyTimer);
        this.keyTimer = window.setTimeout(() => { this.keyed = false; this.onHold(null); this.onDone(); }, 600);
      });
    }
    this.draw();
  }

  /** Show values without announcing them, after an undo for example. */
  set(values: Globals): void { this.values = { ...values }; this.draw(); }

  private share(name: keyof Globals): number { const [lo, hi] = RANGE[name]; return (this.values[name] - lo) / (hi - lo); }

  private turn(name: keyof Globals, share: number, start: boolean): void {
    const [lo, hi] = RANGE[name];
    let v = lo + Math.min(1, Math.max(0, share)) * (hi - lo);
    if (Math.abs(v - DEFAULTS[name]) < (hi - lo) * 0.018) v = DEFAULTS[name]; // a soft click at the usual setting
    this.values = { ...this.values, [name]: v };
    this.draw();
    this.onTurn(this.values, start);
  }

  private draw(): void {
    for (const [name, el] of this.els) {
      const [lo, hi] = RANGE[name], v = this.values[name], text = say[name](v);
      el.style.setProperty('--turn', `${-135 + this.share(name) * 270}deg`);
      el.setAttribute('aria-valuemin', String(lo)); el.setAttribute('aria-valuemax', String(hi));
      el.setAttribute('aria-valuenow', v.toFixed(3)); el.setAttribute('aria-valuetext', text);
      el.setAttribute('aria-label', long[name]);
      el.querySelector('.dial-value')!.textContent = text;
    }
  }
}
