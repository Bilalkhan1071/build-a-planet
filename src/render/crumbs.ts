import * as THREE from 'three';

const COUNT = 160;

/** How a tool's little bits look and fly. */
export interface Spray {
  colors: [number, number, number][];
  /** 0 = lit by the sun, 1 = glows by itself. */
  glow: number;
  /** Bits per second. */
  rate: number;
  size: number;
  /** Speed straight up, and pull back down (negative floats away). */
  up: number;
  gravity: number;
  /** Start this far above the ground. */
  from: number;
}

export class Crumbs {
  readonly points: THREE.Points;
  private readonly pos = new Float32Array(COUNT * 3);
  private readonly size = new Float32Array(COUNT);
  private readonly paint = new Float32Array(COUNT * 4);
  private readonly vel = new Float32Array(COUNT * 3);
  private readonly life = new Float32Array(COUNT);
  private readonly pull = new Float32Array(COUNT);
  private next = 0;

  constructor(material: THREE.ShaderMaterial) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('paint', new THREE.BufferAttribute(this.paint, 4));
    this.points = new THREE.Points(g, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
  }

  toss(at: THREE.Vector3, up: THREE.Vector3, radius: number, count: number, s: Spray): void {
    for (let c = 0; c < count; c++) {
      const i = this.next;
      this.next = (this.next + 1) % COUNT;
      const side = new THREE.Vector3().randomDirection().projectOnPlane(up).normalize();
      const v = side.clone().multiplyScalar((0.05 + Math.random() * 0.16) * Math.min(1, Math.abs(s.up) * 3))
        .addScaledVector(up, s.up * (0.6 + Math.random() * 0.8));
      at.clone().addScaledVector(side, radius * (0.1 + Math.random() * 0.65)).addScaledVector(up, s.from).toArray(this.pos, i * 3);
      v.toArray(this.vel, i * 3);
      this.size[i] = s.size * (0.35 + Math.random() ** 2);
      const color = s.colors[Math.floor(Math.random() * s.colors.length)]!;
      this.paint.set([...color, s.glow], i * 4);
      this.pull[i] = s.gravity;
      this.life[i] = 1;
    }
  }

  update(dt: number): void {
    const p = new THREE.Vector3();
    let any = false;
    for (let i = 0; i < COUNT; i++) {
      if (this.life[i]! <= 0) { this.size[i] = 0; continue; }
      any = true;
      this.life[i]! -= dt * 1.15;
      p.fromArray(this.pos, i * 3);
      const fall = p.clone().normalize().multiplyScalar(-this.pull[i]! * dt);
      for (let k = 0; k < 3; k++) {
        this.vel[i * 3 + k]! += fall.getComponent(k);
        this.pos[i * 3 + k]! += this.vel[i * 3 + k]! * dt;
      }
      this.size[i]! *= 1 - dt * 0.9;
      if (p.length() < 0.99) this.life[i] = 0;
    }
    this.points.visible = any;
    for (const a of ['position', 'size', 'paint']) this.points.geometry.attributes[a]!.needsUpdate = true;
  }
}
