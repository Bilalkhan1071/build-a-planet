import * as THREE from 'three';

const NEAR = 1.12;
const FAR = 2.1;

/**
 * The sun is a thing you pick up. Its angle around the planet sets where light
 * comes from. Pulling it further out moves it behind, for sunsets and crescents.
 */
export class Sun {
  private readonly el = document.getElementById('sun')!;
  private angle: number;
  private reach: number;
  private held = false;

  constructor(private readonly light: THREE.Vector3, private readonly ball: () => { x: number; y: number; r: number }) {
    this.angle = Math.atan2(light.y, light.x);
    this.reach = 1.26;
    this.el.addEventListener('pointerdown', (e) => { this.held = true; this.el.setPointerCapture(e.pointerId); this.el.classList.add('held'); });
    this.el.addEventListener('pointermove', (e) => {
      if (!this.held) return;
      const b = ball();
      this.angle = Math.atan2(b.y - e.clientY, e.clientX - b.x);
      this.reach = Math.min(FAR, Math.max(NEAR, Math.hypot(e.clientX - b.x, e.clientY - b.y) / b.r));
      this.place();
    });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) this.el.addEventListener(t, () => { this.held = false; this.el.classList.remove('held'); });
    this.el.addEventListener('keydown', (e) => {
      const turn = { ArrowLeft: 0.12, ArrowRight: -0.12 }[e.key] ?? 0, pull = { ArrowUp: 0.06, ArrowDown: -0.06 }[e.key] ?? 0;
      if (!turn && !pull) return;
      e.preventDefault();
      this.angle += turn;
      this.reach = Math.min(FAR, Math.max(NEAR, this.reach + pull));
      this.place();
    });
    this.place();
  }

  /** A stronger sun is a bigger sun. */
  set strength(s: number) { this.el.style.setProperty('--strength', String(0.62 + 0.38 * s + Math.max(0, s - 1) * 0.5)); }

  place(): void {
    const b = this.ball(), pad = 34;
    const x = b.x + Math.cos(this.angle) * this.reach * b.r, y = b.y - Math.sin(this.angle) * this.reach * b.r;
    const sx = Math.min(innerWidth - pad, Math.max(pad, x)), sy = Math.min(innerHeight - pad, Math.max(pad, y));
    this.el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%)`;
    // Close in: 50 degrees off to the side. Far out: 118 degrees, so nearly behind.
    const theta = THREE.MathUtils.degToRad(50 + ((this.reach - NEAR) / (FAR - NEAR)) * 68);
    this.light.set(Math.cos(this.angle) * Math.sin(theta), Math.sin(this.angle) * Math.sin(theta), Math.cos(theta)).normalize();
  }
}
