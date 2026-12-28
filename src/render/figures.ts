import * as THREE from 'three';
import { PACKED } from '../sim/animals';

type RGB = [number, number, number];
const CREAM: RGB = [0.80, 0.70, 0.54], CLAY: RGB = [0.36, 0.12, 0.06], INK: RGB = [0.035, 0.028, 0.03];
const SLIP: RGB = [0.88, 0.85, 0.76], EMBER: RGB = [0.95, 0.24, 0.03], COBALT: RGB = [0.03, 0.09, 0.30];
const GREY: RGB = [0.30, 0.31, 0.32], RUST: RGB = [0.72, 0.20, 0.04], SNOW: RGB = [0.86, 0.84, 0.78], TEAL: RGB = [0.035, 0.27, 0.27], BISQUE: RGB = [0.66, 0.46, 0.28], SOOT: RGB = [0.045, 0.035, 0.035];
/** Above 1 glows. */
const OVEN: RGB = [2.3, 0.72, 0.08];
const legs = (x: number, z: number, thick: number, tall: number, color: RGB): Lump[] => ([[x, z], [-x, z], [x, -z], [-x, -z]] as const).map(([a, b]) => ({ at: [a, tall * 0.8, b], size: [thick, tall, thick], color }));
/** The same lump on both sides. */
const pair = (l: Lump): Lump[] => [l, { ...l, at: [-l.at[0], l.at[1], l.at[2]] }];

/** One rolled lump of clay: a squashed, moved, colored ball. */
interface Lump { at: RGB; size: RGB; color: RGB }

function model(lumps: Lump[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  for (const l of lumps) {
    const g = new THREE.IcosahedronGeometry(1, 2), p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      nor.push(...new THREE.Vector3(v.x / l.size[0], v.y / l.size[1], v.z / l.size[2]).normalize().toArray());
      pos.push(v.x * l.size[0] + l.at[0], v.y * l.size[1] + l.at[1], v.z * l.size[2] + l.at[2]);
      col.push(...l.color);
    }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

// Up is +y and forwards is +z.
const MODELS: Lump[][] = [
  [ // sheep: a woolly loaf on legs
    { at: [0, 0.62, 0], size: [0.40, 0.36, 0.56], color: CREAM }, { at: [0.14, 0.82, -0.2], size: [0.24, 0.2, 0.26], color: CREAM }, { at: [-0.13, 0.82, 0.12], size: [0.26, 0.2, 0.28], color: CREAM },
    { at: [0, 0.80, 0.62], size: [0.17, 0.19, 0.25], color: CLAY }, { at: [0.2, 0.92, 0.52], size: [0.12, 0.05, 0.07], color: CLAY }, { at: [-0.2, 0.92, 0.52], size: [0.12, 0.05, 0.07], color: CLAY },
    ...([[0.2, 0.3], [-0.2, 0.3], [0.2, -0.3], [-0.2, -0.3]] as const).map(([x, z]): Lump => ({ at: [x, 0.18, z], size: [0.075, 0.24, 0.075], color: CLAY })),
  ],
  [ // penguin
    { at: [0, 0.52, 0], size: [0.32, 0.50, 0.30], color: INK }, { at: [0, 0.48, 0.10], size: [0.25, 0.42, 0.25], color: SLIP }, { at: [0, 1.02, 0.02], size: [0.23, 0.23, 0.23], color: INK },
    { at: [0, 1.0, 0.27], size: [0.07, 0.05, 0.16], color: EMBER }, { at: [0.33, 0.55, 0], size: [0.07, 0.30, 0.14], color: INK }, { at: [-0.33, 0.55, 0], size: [0.07, 0.30, 0.14], color: INK },
    { at: [0.13, 0.03, 0.1], size: [0.12, 0.05, 0.18], color: EMBER }, { at: [-0.13, 0.03, 0.1], size: [0.12, 0.05, 0.18], color: EMBER },
  ],
  [ // whale
    { at: [0, 0.12, 0.1], size: [0.46, 0.40, 0.95], color: COBALT }, { at: [0, 0.0, 0.25], size: [0.40, 0.32, 0.78], color: SLIP }, { at: [0, 0.22, -0.95], size: [0.16, 0.15, 0.5], color: COBALT },
    { at: [0.28, 0.36, -1.35], size: [0.34, 0.06, 0.18], color: COBALT }, { at: [-0.28, 0.36, -1.35], size: [0.34, 0.06, 0.18], color: COBALT }, { at: [0.5, 0.0, 0.3], size: [0.3, 0.05, 0.15], color: COBALT }, { at: [-0.5, 0.0, 0.3], size: [0.3, 0.05, 0.15], color: COBALT },
  ],
  [ // elephant
    { at: [0, 0.82, -0.05], size: [0.46, 0.46, 0.64], color: GREY }, { at: [0, 0.98, 0.62], size: [0.31, 0.33, 0.30], color: GREY }, ...pair({ at: [0.42, 1.0, 0.52], size: [0.26, 0.30, 0.06], color: GREY }),
    { at: [0, 0.72, 0.92], size: [0.10, 0.26, 0.11], color: GREY }, { at: [0, 0.42, 1.0], size: [0.08, 0.20, 0.09], color: GREY }, ...pair({ at: [0.13, 0.68, 0.92], size: [0.045, 0.05, 0.17], color: SLIP }),
    ...legs(0.25, 0.34, 0.14, 0.30, GREY),
  ],
  [ // fox
    { at: [0, 0.45, 0], size: [0.21, 0.21, 0.46], color: RUST }, { at: [0, 0.38, 0.16], size: [0.16, 0.16, 0.28], color: SLIP }, { at: [0, 0.68, 0.5], size: [0.20, 0.18, 0.20], color: RUST }, { at: [0, 0.62, 0.70], size: [0.08, 0.07, 0.15], color: SLIP }, { at: [0, 0.64, 0.84], size: [0.035, 0.035, 0.035], color: INK },
    ...pair({ at: [0.12, 0.88, 0.46], size: [0.06, 0.14, 0.04], color: RUST }), { at: [0, 0.56, -0.62], size: [0.14, 0.14, 0.33], color: RUST }, { at: [0, 0.62, -0.92], size: [0.10, 0.10, 0.14], color: SLIP }, ...legs(0.12, 0.26, 0.05, 0.19, INK),
  ],
  [ // bear
    { at: [0, 0.62, -0.02], size: [0.40, 0.38, 0.60], color: SNOW }, { at: [0, 0.78, 0.58], size: [0.25, 0.24, 0.26], color: SNOW }, { at: [0, 0.71, 0.82], size: [0.12, 0.10, 0.14], color: SNOW }, { at: [0, 0.74, 0.95], size: [0.05, 0.04, 0.04], color: INK },
    ...pair({ at: [0.17, 0.98, 0.52], size: [0.08, 0.08, 0.05], color: SNOW }), ...pair({ at: [0.1, 0.85, 0.80], size: [0.025, 0.03, 0.025], color: INK }), ...legs(0.22, 0.34, 0.13, 0.24, SNOW),
  ],
  [ // bird
    { at: [0, 0.3, 0], size: [0.15, 0.14, 0.38], color: SLIP }, { at: [0, 0.38, 0.36], size: [0.12, 0.12, 0.13], color: SLIP }, { at: [0, 0.36, 0.52], size: [0.04, 0.035, 0.11], color: EMBER }, ...pair({ at: [0.42, 0.36, 0.0], size: [0.40, 0.035, 0.17], color: COBALT }), { at: [0, 0.31, -0.44], size: [0.13, 0.03, 0.18], color: COBALT },
  ],
  [ // Grog: a walking kiln. Round pot body, oven mouth, chimney, mallet hands
    { at: [0, 0.86, 0], size: [0.62, 0.60, 0.56], color: TEAL }, { at: [0, 0.46, 0], size: [0.50, 0.24, 0.46], color: BISQUE }, { at: [0, 1.30, 0], size: [0.44, 0.20, 0.40], color: BISQUE },
    { at: [0, 0.88, 0.40], size: [0.34, 0.27, 0.20], color: SOOT }, { at: [0, 0.86, 0.50], size: [0.25, 0.18, 0.14], color: OVEN }, ...pair({ at: [0.21, 1.27, 0.33], size: [0.07, 0.09, 0.06], color: SLIP }), ...pair({ at: [0.21, 1.27, 0.385], size: [0.032, 0.045, 0.025], color: SOOT }),
    { at: [0.12, 1.58, -0.10], size: [0.13, 0.24, 0.13], color: BISQUE }, { at: [0.12, 1.80, -0.10], size: [0.17, 0.06, 0.17], color: SOOT }, { at: [0.12, 1.85, -0.10], size: [0.10, 0.04, 0.10], color: OVEN },
    ...pair({ at: [0.68, 0.92, 0.04], size: [0.11, 0.30, 0.11], color: TEAL }), ...pair({ at: [0.76, 0.56, 0.14], size: [0.10, 0.20, 0.10], color: TEAL }), ...pair({ at: [0.78, 0.30, 0.20], size: [0.19, 0.17, 0.32], color: BISQUE }),
    ...pair({ at: [0.24, 0.14, 0.04], size: [0.17, 0.17, 0.23], color: SOOT }),
  ],
];
const SCALE = [0.030, 0.026, 0.040, 0.046, 0.028, 0.038, 0.026, 0.085];
const WHALE = 2, BIRD = 6, GROG = 7;
const MOST = 150;

interface Figure { p: THREE.Vector3; f: THREE.Vector3; goalP: THREE.Vector3; goalF: THREE.Vector3; kind: number; size: number; hurry: number; air: number; fall: number; step: number; here: boolean; leap: number; flung: number }

/** Clay animals. The worker decides where they go; this only moves them smoothly and makes them hop. */
export class Figures {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[];
  private readonly all = new Map<number, Figure>();
  /** Called when a dropped animal lands. */
  onLand: () => void = () => undefined;

  constructor(material: THREE.ShaderMaterial, private readonly calm: boolean) {
    this.meshes = MODELS.map((m) => {
      const mesh = new THREE.InstancedMesh(model(m), material, MOST);
      mesh.count = 0; mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    });
  }

  receive(data: Float32Array): void {
    for (const a of this.all.values()) a.here = false;
    for (let i = 0; i < data.length; i += PACKED) {
      const p = new THREE.Vector3(data[i], data[i + 1], data[i + 2]), f = new THREE.Vector3(data[i + 3], data[i + 4], data[i + 5]), id = data[i + 9]!;
      let a = this.all.get(id);
      if (!a) {
        a = { p: p.clone(), f: f.clone(), goalP: p, goalF: f, kind: data[i + 6]!, size: 0.01, hurry: 0, air: data[i + 7]! > 0.7 && !this.calm ? 0.34 + Math.random() * 0.12 : 0, fall: 0, step: Math.random() * 6, here: true, leap: 0, flung: 0 };
        this.all.set(id, a);
      }
      a.goalP = p; a.goalF = f; a.hurry = data[i + 8]!; a.here = true;
      a.size += (data[i + 7]! - a.size) * 0.5;
    }
  }

  update(dt: number, heightAt: (d: THREE.Vector3) => number): void {
    const counts = MODELS.map(() => 0), m = new THREE.Matrix4(), side = new THREE.Vector3(), up = new THREE.Vector3(), fwd = new THREE.Vector3(), k = Math.min(1, dt * 7);
    for (const [id, a] of this.all) {
      if (!a.here) { a.size -= dt * (a.flung ? 0.75 : 1.6); if (a.size <= 0) { this.all.delete(id); continue; } }
      const moved = a.p.distanceTo(a.goalP);
      a.p.lerp(a.goalP, k).normalize(); a.f.lerp(a.goalF, k);
      if (a.air > 0 || a.fall !== 0) {
        a.fall -= dt * 1.5; a.air += a.fall * dt;
        if (a.air <= 0) { a.air = 0; if (a.fall < -0.28) { a.fall *= -0.32; this.onLand(); } else a.fall = 0; }
      }
      if (a.flung) { // sent flying, tumbling as it goes
        if (a.here) a.flung = Math.max(0, a.flung - dt); else { a.air += dt * 1.5; a.f.applyAxisAngle(a.p, dt * 11); a.goalF.copy(a.f); }
      }
      a.step += dt * (3 + a.hurry * 9) * (moved > 0.0002 ? 1 : 0.25);
      up.copy(a.p); fwd.copy(a.f).projectOnPlane(up).normalize(); side.crossVectors(up, fwd);
      const s = SCALE[a.kind]! * a.size, leaping = a.kind === GROG && a.hurry > 1.5;
      a.leap += ((leaping ? 1 : 0) - a.leap) * Math.min(1, dt * 5);
      const hop = a.kind === WHALE ? Math.sin(a.step * 0.5) * 0.16 - 0.12 : a.kind === BIRD ? 0 : Math.abs(Math.sin(a.step)) * (0.12 + Math.min(1, a.hurry) * 0.25) * (a.kind === GROG ? 0.35 : 1);
      const ground = a.kind === WHALE ? 0 : Math.max(0, heightAt(a.p));
      const flying = a.kind === BIRD ? 0.10 + Math.sin(a.step * 0.31) * 0.012 : a.leap * 0.17;
      // Birds flap by bobbing their wings' height; Grog sways as he runs and leans into a leap.
      const flap = a.kind === BIRD ? 1 + Math.sin(a.step * 3) * 1.6 : 1 + Math.sin(a.step * 2) * 0.05;
      if (a.kind === GROG) { const sway = Math.sin(a.step) * 0.16, lean = 0.14 + a.leap * 0.5; up.addScaledVector(side, sway).addScaledVector(fwd, lean).normalize(); side.crossVectors(up, fwd).normalize(); fwd.crossVectors(side, up); }
      m.makeBasis(side.multiplyScalar(s), up.clone().multiplyScalar(s * flap), fwd.multiplyScalar(s));
      m.setPosition(a.p.clone().multiplyScalar(1 + ground + a.air + flying + hop * s));
      this.meshes[a.kind]!.setMatrixAt(counts[a.kind]!++, m);
    }
    this.meshes.forEach((mesh, i) => { mesh.count = counts[i]!; mesh.instanceMatrix.needsUpdate = true; });
  }

  /** A blast here: whoever the worker removes next goes up instead of just fading. */
  fling(at: THREE.Vector3, reach: number): void { for (const a of this.all.values()) if (a.p.distanceTo(at) < reach) { a.flung = 1; a.fall = 0; } }

  /** One figure standing still at the top of the world, for its portrait. */
  pose(kind: number): THREE.InstancedMesh {
    const mesh = this.meshes[kind]!, tall = [1.0, 1.25, 1.5, 1.35, 1.25, 1.25, 1.0, 1.9][kind]!, s = 0.5 / tall;
    mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(s, s, s).setPosition(0, 1.2, 0));
    mesh.instanceMatrix.needsUpdate = true; mesh.count = 1;
    return mesh;
  }

  get count(): number { return this.all.size; }
  clear(): void { this.all.clear(); }
}
