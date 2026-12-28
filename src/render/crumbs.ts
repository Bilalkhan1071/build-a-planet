import * as THREE from 'three';

const COUNT = 120;

/** Little bits of clay that jump out from under the finger. */
export class Crumbs {
  readonly points: THREE.Points;
  private readonly pos = new Float32Array(COUNT * 3);
  private readonly info = new Float32Array(COUNT * 2);
  private readonly vel = new Float32Array(COUNT * 3);
  private readonly life = new Float32Array(COUNT);
  private next = 0;

  constructor(material: THREE.ShaderMaterial) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('info', new THREE.BufferAttribute(this.info, 2));
    this.points = new THREE.Points(g, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
  }

  toss(at: THREE.Vector3, up: THREE.Vector3, radius: number, count: number): void {
    for (let c = 0; c < count; c++) {
      const i = this.next;
      this.next = (this.next + 1) % COUNT;
      const side = new THREE.Vector3().randomDirection().projectOnPlane(up).normalize();
      const v = side.clone().multiplyScalar(0.05 + Math.random() * 0.16).addScaledVector(up, 0.16 + Math.random() * 0.22);
      at.clone().addScaledVector(side, radius * (0.25 + Math.random() * 0.5)).toArray(this.pos, i * 3);
      v.toArray(this.vel, i * 3);
      this.info[i * 2] = 0.004 + Math.random() ** 2 * 0.011;
      this.info[i * 2 + 1] = Math.random();
      this.life[i] = 1;
    }
  }

  update(dt: number): void {
    const p = new THREE.Vector3();
    let any = false;
    for (let i = 0; i < COUNT; i++) {
      if (this.life[i]! <= 0) { this.info[i * 2] = 0; continue; }
      any = true;
      this.life[i]! -= dt * 1.15;
      p.fromArray(this.pos, i * 3);
      const fall = p.clone().normalize().multiplyScalar(-0.95 * dt);
      for (let k = 0; k < 3; k++) {
        this.vel[i * 3 + k]! += fall.getComponent(k);
        this.pos[i * 3 + k]! += this.vel[i * 3 + k]! * dt;
      }
      this.info[i * 2]! *= 1 - dt * 0.9;
      if (p.length() < 0.99) this.life[i] = 0;
    }
    this.points.visible = any;
    this.points.geometry.attributes.position!.needsUpdate = true;
    this.points.geometry.attributes.info!.needsUpdate = true;
  }
}
