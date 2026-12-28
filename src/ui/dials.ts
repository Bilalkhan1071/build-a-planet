import { DEFAULTS, RANGE, type Globals } from '../sim/climate';

/** Time is not part of the planet, so it sits beside the globals. 0 = stands still. */
type Name = keyof Globals | 'time';
const LIMITS: Record<Name, [number, number]> = { ...RANGE, time: [0, 1] };
const USUAL: Record<Name, number> = { ...DEFAULTS, time: 0 };

const say: Record<Name, (v: number) => string> = {
  sea: (v) => { const n = Math.round(v * 200); return n === 0 ? 'Usual' : n > 0 ? `+${n}` : `\u2212${-n}`; },
  sun: (v) => `${Math.round(v * 100)}%`,
  tilt: (v) => `${Math.round(v)}\u00b0`,
  spin: (v) => `${v.toFixed(1)}\u00d7`,
  time: (v) => (v === 0 ? 'Still' : v < 0.35 ? 'Slow' : v < 0.75 ? 'Fast' : 'Ages'),
};
const long: Record<Name, string> = { sea: 'Sea level', sun: 'Sun strength', tilt: 'Tilt', spin: 'Spin speed', time: 'Speed of time' };

/** Five clay dials with a pressed notch. Drag up or right for more, or use the arrow keys. Double-click resets. */
export class Dials {
  values: Globals = { ...DEFAULTS };
  /** `start` is true once per drag, so each drag is one undo. */
  onTurn: (values: Globals, start: boolean) => void = () => undefined;
  time = 0;
  onTime: (speed: number) => void = () => undefined;
  onDone: () => void = () => undefined;
  onHold: (name: Name | null) => void = () => undefined;
  private readonly els = new Map<Name, HTMLElement>();
  private keyTimer = 0;
  private keyed = false;

  constructor() {
    for (const el of document.querySelectorAll<HTMLElement>('.dial')) {
      const name = el.dataset.dial as Name;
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
        if (started && name !== 'time') this.onDone();
      };
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, drop);
      el.addEventListener('dblclick', () => { const [lo, hi] = LIMITS[name]; this.turn(name, (USUAL[name] - lo) / (hi - lo), true); if (name !== 'time') this.onDone(); });
      el.addEventListener('keydown', (e) => {
        const step = { ArrowUp: 0.04, ArrowRight: 0.04, ArrowDown: -0.04, ArrowLeft: -0.04, PageUp: 0.2, PageDown: -0.2, Home: -2, End: 2 }[e.key];
        if (!step) return;
        e.preventDefault(); e.stopPropagation();
        this.turn(name, this.share(name) + step, !this.keyed);
        this.keyed = true;
        this.onHold(name);
        clearTimeout(this.keyTimer);
        this.keyTimer = window.setTimeout(() => { this.keyed = false; this.onHold(null); if (name !== 'time') this.onDone(); }, 600);
      });
    }
    this.draw();
  }

  /** Show values without announcing them, after an undo for example. */
  set(values: Globals): void { this.values = { ...values }; this.draw(); }

  stopTime(): void { if (this.time) { this.time = 0; this.draw(); this.onTime(0); } }

  private value(name: Name): number { return name === 'time' ? this.time : this.values[name]; }
  private share(name: Name): number { const [lo, hi] = LIMITS[name]; return (this.value(name) - lo) / (hi - lo); }

  private turn(name: Name, share: number, start: boolean): void {
    const [lo, hi] = LIMITS[name];
    let v = lo + Math.min(1, Math.max(0, share)) * (hi - lo);
    if (Math.abs(v - USUAL[name]) < (hi - lo) * (name === 'time' ? 0.06 : 0.018)) v = USUAL[name]; // a soft click at the usual setting
    if (name === 'time') { this.time = v; this.draw(); this.onTime(v); return; }
    this.values = { ...this.values, [name]: v };
    this.draw();
    this.onTurn(this.values, start);
  }

  private draw(): void {
    for (const [name, el] of this.els) {
      const [lo, hi] = LIMITS[name], v = this.value(name), text = say[name](v);
      el.style.setProperty('--turn', `${-135 + this.share(name) * 270}deg`);
      el.setAttribute('aria-valuemin', String(lo)); el.setAttribute('aria-valuemax', String(hi));
      el.setAttribute('aria-valuenow', v.toFixed(3)); el.setAttribute('aria-valuetext', text);
      el.setAttribute('aria-label', long[name]);
      el.querySelector('.dial-value')!.textContent = text;
    }
  }
}
