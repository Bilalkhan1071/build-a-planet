import * as THREE from 'three';
import type { World } from '../render/world';
import type { Tool } from './tools';

interface Finger { x: number; y: number }

/**
 * Turns pointers and keys into two things: spinning the ball, and pressing it.
 * On touch screens: one finger on the clay sculpts, one finger on the wall
 * spins, and two fingers always spin and zoom, whichever tool is up.
 */
export class Hands {
  tool: Tool = 'raise';
  /** Where the clay is being pressed, on screen. Null when nobody is pressing. */
  press: Finger | null = null;
  /** Mouse position when not touching, for the brush preview. */
  hover: Finger | null = null;
  spinning = false;
  readonly spin = new THREE.Vector3();
  onSpin: () => void = () => undefined;
  onTouch: () => void = () => undefined;
  /** A quick touch that did not move. */
  onTap: (x: number, y: number) => void = () => undefined;
  private began: (Finger & { time: number }) | null = null;
  private level: THREE.Quaternion | null = null;
  private readonly fingers = new Map<number, Finger>();
  private grabbed: THREE.Vector3 | null = null;
  private lastMove = 0;
  private pinch = 0;
  private targetZoom = 1;
  private readonly keys = new Set<string>();

  constructor(private readonly el: HTMLCanvasElement, private readonly world: World, private readonly center: () => Finger) {
    el.addEventListener('pointerdown', this.down);
    el.addEventListener('pointermove', this.move);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(type, this.up);
    el.addEventListener('pointerleave', () => { this.hover = null; });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0014)));
    }, { passive: false });
    el.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.startsWith('Arrow') || e.key === ' ') { e.preventDefault(); this.keys.add(e.key); this.onTouch(); }
      if (e.key === '+' || e.key === '=') this.zoomBy(1.15);
      if (e.key === 'Enter' && !e.repeat) { const c = this.center(); this.onTap(c.x, c.y); }
      if (e.key === '-') this.zoomBy(1 / 1.15);
    });
    el.addEventListener('keyup', (e) => { this.keys.delete(e.key); });
    el.addEventListener('blur', () => { this.release(); });
  }

  release(): void { this.keys.clear(); this.fingers.clear(); this.press = null; this.spinning = false; this.grabbed = null; }

  get keyPress(): Finger | null { return this.keys.has(' ') ? this.center() : null; }
  get keysActive(): boolean { return this.keys.size > 0; }

  /** Glide back to an upright, normal-sized view. */
  settle(upright: THREE.Quaternion): void { this.level = upright.clone(); this.spin.set(0, 0, 0); this.targetZoom = 1; }

  /** Step back far enough to see a ring. */
  stepBack(): void { this.targetZoom = Math.min(this.targetZoom, 0.7); }

  private zoomBy(f: number): void { this.targetZoom = Math.min(3, Math.max(0.6, this.targetZoom * f)); }

  private middle(): Finger {
    const f = [...this.fingers.values()];
    return { x: f.reduce((s, p) => s + p.x, 0) / f.length, y: f.reduce((s, p) => s + p.y, 0) / f.length };
  }
  private spread(): number {
    const [a, b] = [...this.fingers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  /** Timing uses the moment of touch, not of handling, so a slow frame cannot cancel a spin. */
  private startSpin(at: number): void {
    this.level = null;
    const m = this.middle();
    this.press = null;
    this.spinning = true;
    this.grabbed = this.world.grab(m.x, m.y);
    this.spin.set(0, 0, 0);
    this.pinch = this.spread();
    this.lastMove = at;
  }

  private readonly down = (e: PointerEvent): void => {
    this.onTouch();
    this.el.focus({ preventScroll: true });
    this.el.setPointerCapture(e.pointerId);
    const at = { x: e.clientX, y: e.clientY };
    this.began = this.fingers.size === 0 && e.button === 0 ? { ...at, time: e.timeStamp } : null;
    this.fingers.set(e.pointerId, at);
    const sculpt = this.fingers.size === 1 && this.tool !== 'spin' && e.button === 0 && !e.shiftKey && this.world.pick(at.x, at.y);
    if (sculpt) { this.press = at; this.hover = null; } else this.startSpin(e.timeStamp);
  };

  private readonly move = (e: PointerEvent): void => {
    const f = this.fingers.get(e.pointerId);
    if (!f) { this.hover = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null; return; }
    f.x = e.clientX; f.y = e.clientY;
    if (!this.spinning || !this.grabbed) return;
    const m = this.middle(), to = this.world.grab(m.x, m.y);
    const turn = new THREE.Quaternion().setFromUnitVectors(this.grabbed, to);
    this.world.planet.quaternion.premultiply(turn);
    const now = e.timeStamp, dt = Math.max((now - this.lastMove) / 1000, 0.004);
    const angle = 2 * Math.acos(Math.min(1, turn.w));
    const v = new THREE.Vector3(turn.x, turn.y, turn.z);
    if (v.lengthSq() > 0) v.normalize().multiplyScalar(Math.min(angle / dt, 9));
    this.spin.lerp(v, 0.35);
    this.lastMove = now;
    this.grabbed = to;
    if (angle > 0.002) this.onSpin();
    const s = this.spread();
    if (s && this.pinch) this.zoomBy(s / this.pinch);
    this.pinch = s;
  };

  private readonly up = (e: PointerEvent): void => {
    if (!this.fingers.delete(e.pointerId)) return;
    const b = this.began;
    if (this.fingers.size === 0) {
      if (this.spinning && e.timeStamp - this.lastMove > 90) this.spin.set(0, 0, 0); // held still, then let go
      this.spinning = false; this.press = null; this.grabbed = null;
      this.began = null;
      if (b && e.type === 'pointerup' && e.timeStamp - b.time < 210 && Math.hypot(e.clientX - b.x, e.clientY - b.y) < 7) this.onTap(e.clientX, e.clientY);
    } else if (this.spinning) this.startSpin(e.timeStamp); // a finger lifted: keep spinning, never start sculpting
  };

  update(dt: number): void {
    const k = (key: string) => (this.keys.has(key) ? 1 : 0);
    const kx = k('ArrowDown') - k('ArrowUp'), ky = k('ArrowRight') - k('ArrowLeft');
    if (this.level) {
      this.world.planet.quaternion.slerp(this.level, 1 - Math.exp(-dt * 5));
      if (this.world.planet.quaternion.angleTo(this.level) < 0.01) this.level = null;
    }
    if (kx || ky) {
      this.level = null; this.spin.lerp(new THREE.Vector3(kx, ky, 0).multiplyScalar(1.3), Math.min(1, dt * 8)); this.onSpin(); }
    if (!this.spinning) {
      const speed = this.spin.length();
      if (speed > 1e-4) {
        this.world.planet.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(this.spin.clone().divideScalar(speed), speed * dt)).normalize();
        this.spin.multiplyScalar(Math.exp(-dt * 1.7));
      }
    }
    this.world.zoom += (this.targetZoom - this.world.zoom) * Math.min(1, dt * 10);
  }
}
