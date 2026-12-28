import * as THREE from 'three';

const MOST = 900;
/** Pull of the planet, in radii cubed per second squared. A rock at 1.6 radii circles in about 23 seconds. */
const PULL = 0.3;
export const RING_IN = 1.38;
export const RING_OUT = 1.84;

interface Rock { p: THREE.Vector3; v: THREE.Vector3; turn: THREE.Quaternion; axis: THREE.Vector3; size: number; heat: number; orbit: number; caught: boolean }

/**
 * Rocks knocked loose. Each one really falls: gravity pulls it towards the
 * middle, slow ones come back down, and fast ones stay up. Real rings form
 * because pieces keep bumping until they share one flat, round orbit. Instead
 * of thousands of bumps, rocks that make it up are gently steered there.
 */
export class Debris {
  readonly mesh: THREE.InstancedMesh;
  private readonly rocks: Rock[] = [];
  /** How many rocks the ring should hold. Extra ones drift away, for example after an undo. */
  keep = 0;
  onHit: (at: THREE.Vector3, size: number) => void = () => undefined;
  private falling: { rock: Rock; from: THREE.Vector3; to: THREE.Vector3; t: number; land: () => void } | null = null;

  constructor(material: THREE.ShaderMaterial) {
    const g = new THREE.IcosahedronGeometry(1, 0), p = g.getAttribute('position');
    // Knock the corners about, the same way for shared corners, so it is a rock and not a gem.
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i), n = Math.abs(Math.sin(v.x * 12.9 + v.y * 78.2 + v.z * 37.7) * 43758.5) % 1;
      v.multiplyScalar(0.72 + n * 0.55); p.setXYZ(i, v.x, v.y * 0.8, v.z);
    }
    g.computeVertexNormals();
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(p.count * 3).fill(1), 3));
    this.mesh = new THREE.InstancedMesh(g, material, MOST);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3);
    this.mesh.count = 0; this.mesh.frustumCulled = false;
  }

  private make(p: THREE.Vector3, v: THREE.Vector3, size: number, heat: number, orbit: number): Rock {
    return { p, v, turn: new THREE.Quaternion().random(), axis: new THREE.Vector3().randomDirection(), size, heat, orbit, caught: false };
  }

  /** Throw pieces out of the ground. `up` of them are fast enough to stay. */
  burst(at: THREE.Vector3, height: number, radius: number, count: number, stay: number): void {
    for (let i = 0; i < count && this.rocks.length < MOST; i++) {
      const orbiting = i < stay, side = new THREE.Vector3().randomDirection().projectOnPlane(at).normalize();
      const speed = orbiting ? 0.74 + Math.random() * 0.14 : 0.22 + Math.random() * 0.36;
      const v = at.clone().multiplyScalar(speed).addScaledVector(side, 0.08 + Math.random() * 0.2);
      const p = at.clone().multiplyScalar(1 + height).addScaledVector(side, radius * Math.random() * 0.6);
      // Rings are thicker in the middle and have a gap, like Saturn's.
      let orbit = RING_IN + 0.03 + Math.random() * (RING_OUT - RING_IN - 0.06);
      if (orbit > 1.62 && orbit < 1.675) orbit -= 0.07;
      this.rocks.push(this.make(p, v, (orbiting ? 0.005 : 0.008) + Math.random() ** 2 * (orbiting ? 0.010 : 0.019), 0.6, orbiting ? orbit : 0));
    }
  }

  /** Bring a meteor down onto a spot, then call `land`. */
  meteor(to: THREE.Vector3, size: number, land: () => void): void {
    const side = new THREE.Vector3(0.6, 0.5, -0.4).projectOnPlane(to.clone().normalize()).normalize();
    const from = to.clone().multiplyScalar(2.3).addScaledVector(side, 1.3);
    this.falling = { rock: this.make(from.clone(), new THREE.Vector3(), size, 1, 0), from, to: to.clone(), t: 0, land };
  }
  get meteorAt(): THREE.Vector3 | null { return this.falling?.rock.p ?? null; }

  update(dt: number, heightAt: (d: THREE.Vector3) => number): void {
    const n = new THREE.Vector3(), want = new THREE.Vector3();
    let held = 0;
    for (let i = this.rocks.length - 1; i >= 0; i--) {
      const r = this.rocks[i]!, far = r.p.length();
      r.v.addScaledVector(r.p, (-PULL / far ** 3) * dt);
      if (r.orbit) {
        held++;
        if (!r.caught && (far > r.orbit * 0.93 || r.p.dot(r.v) < 0)) r.caught = true;
        if (r.caught) {
          const flat = Math.hypot(r.p.x, r.p.z) || 1, pace = Math.sqrt(PULL / r.orbit);
          want.set((r.p.z / flat) * pace, -r.p.y * 0.9, (-r.p.x / flat) * pace);
          n.set(r.p.x / flat, 0, r.p.z / flat);
          want.addScaledVector(n, (r.orbit - flat) * 0.9);
          r.v.lerp(want, Math.min(1, dt * 1.5));
        }
        if (held > this.keep) { r.size -= dt * 0.012; if (r.size <= 0) { this.rocks.splice(i, 1); continue; } }
      }
      r.p.addScaledVector(r.v, dt);
      r.heat = Math.max(0, r.heat - dt * 0.35);
      r.turn.premultiply(new THREE.Quaternion().setFromAxisAngle(r.axis, dt * (r.caught ? 0.7 : 3)));
      if (!r.caught && r.p.dot(r.v) < 0) {
        n.copy(r.p).normalize();
        if (r.p.length() < 1 + Math.max(0, heightAt(n))) { this.onHit(r.p, r.size); this.rocks.splice(i, 1); }
      }
    }
    if (this.falling) {
      const f = this.falling;
      f.t = Math.min(1, f.t + dt / 0.75);
      f.rock.p.lerpVectors(f.from, f.to, f.t * f.t);
      f.rock.turn.premultiply(new THREE.Quaternion().setFromAxisAngle(f.rock.axis, dt * 6));
      if (f.t >= 1) { this.falling = null; f.land(); }
    }
    this.draw();
  }

  private draw(): void {
    const m = new THREE.Matrix4(), c = this.mesh.instanceColor!, all = this.falling ? [...this.rocks, this.falling.rock] : this.rocks;
    let i = 0;
    for (const r of all) {
      if (i >= MOST) break;
      m.compose(r.p, r.turn, new THREE.Vector3(r.size, r.size, r.size));
      this.mesh.setMatrixAt(i, m);
      const shade = 0.65 + ((r.axis.x + 1) / 2) * 0.6;
      // Above 1 means glowing. The shader reads that as heat.
      c.setXYZ(i, 0.42 * shade + r.heat * 3.2, 0.19 * shade + r.heat * 0.8, 0.11 * shade + r.heat * 0.06);
      i++;
    }
    this.mesh.count = i;
    this.mesh.instanceMatrix.needsUpdate = true; c.needsUpdate = true;
  }

  clear(): void { this.rocks.length = 0; this.falling = null; this.keep = 0; }
  get orbiting(): number { return this.rocks.filter((r) => r.caught).length; }
}
