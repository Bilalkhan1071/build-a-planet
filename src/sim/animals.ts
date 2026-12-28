import { clamp } from './dmath';
import type { Grid } from './grid';
import { mulberry32 } from './noise';

/** Order matters: the number is what travels between worker and page. */
export const SPECIES = ['sheep', 'penguin', 'whale', 'elephant', 'fox', 'bear', 'bird', 'grog'] as const;
export type Species = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const SHEEP = 0, FOX = 4, BIRD = 6, GROG = 7;
export const MOST_ANIMALS = 140;
const MOST_GROGS = 2;
/** Numbers per animal in the packed list: position, facing, species, size, hurry (2 = leaping), id. */
export const PACKED = 10;

/** Blast reach, in meteor sizes: the crater and its rim. Grog is a bigger target. */
export const BLAST = 1.75;
export const BLAST_GROG = 2.2;

interface Way { home: 'land' | 'cold' | 'sea' | 'air' | 'any'; speed: number; group: number; eats: 'plants' | 'sheep' | 'nothing'; reach: number }
const WAYS: Way[] = [
  { home: 'land', speed: 0.017, group: 4, eats: 'plants', reach: 0.038 },
  { home: 'cold', speed: 0.012, group: 4, eats: 'nothing', reach: 0.038 },
  { home: 'sea', speed: 0.035, group: 2, eats: 'nothing', reach: 0.07 },
  { home: 'land', speed: 0.012, group: 2, eats: 'plants', reach: 0.05 },
  { home: 'land', speed: 0.024, group: 2, eats: 'sheep', reach: 0.045 },
  { home: 'cold', speed: 0.016, group: 2, eats: 'nothing', reach: 0.045 },
  { home: 'air', speed: 0.06, group: 6, eats: 'nothing', reach: 0.1 },
  { home: 'any', speed: 0.07, group: 1, eats: 'nothing', reach: 0.08 },
];

export interface World {
  grid: Grid;
  green: Float32Array;
  flame: Float32Array;
  river: Float32Array;
  water: Float32Array;
  ice: Float32Array;
  lava: Float32Array;
  above: (cell: number) => number;
  tempOf: (cell: number) => number;
  eat: (cell: number, bite: number) => void;
}

type Vec = [number, number, number];
interface Animal {
  p: Vec; f: Vec; kind: Species; food: number; thirst: number; size: number; hurry: number; id: number;
  /** Grog only: seconds until the next smash, and seconds left in the air. */
  wait: number; leap: number;
}

/**
 * Little animals. Plant eaters look for green and for rivers, foxes chase sheep,
 * penguins and bears like it cold, whales keep to deep water and birds flock.
 * Everything runs from fire and lava. Well-fed animals have young; hungry ones
 * fade away. They never change the land, only nibble plants, which grow back.
 * Grog is the exception: he reports where he smashes, and the planet breaks.
 */
export class Animals {
  readonly all: Animal[] = [];
  /** Places Grog has hit since last asked. */
  smashes: Vec[] = [];
  private nextId = 1;
  private readonly rand: () => number;
  constructor(private readonly w: World, seed: number) { this.rand = mulberry32(seed ^ 0x5eed); }

  private suits(kind: Species, c: number): boolean {
    const { w } = this, { home } = WAYS[kind]!;
    if (home === 'any' || home === 'air') return true;
    const h = w.above(c);
    if (w.lava[c]! > 0.3) return false;
    if (home === 'sea') return h < -0.008 && w.ice[c]! < 0.4;
    const dry = h > 0.0005 && w.water[c]! <= 0;
    return home === 'cold' ? dry || w.ice[c]! > 0.5 : dry;
  }

  /** Drop a small group. Returns false if this is no place for them. */
  drop(kind: Species, x: number, y: number, z: number): boolean {
    const { w } = this, way = WAYS[kind]!, c = w.grid.cellAt(x, y, z);
    if (!this.suits(kind, c) || (way.home === 'cold' && w.tempOf(c) > 6)) return false;
    if (kind === GROG && this.grogs >= MOST_GROGS) return false;
    let placed = 0;
    for (let k = 0; k < way.group * 6 && placed < way.group && this.all.length < MOST_ANIMALS; k++) {
      const r = k === 0 ? 0 : 0.045, p = unit(x + (this.rand() - 0.5) * r * 2, y + (this.rand() - 0.5) * r * 2, z + (this.rand() - 0.5) * r * 2);
      if (!this.suits(kind, w.grid.cellAt(...p))) continue;
      this.all.push({ p, f: tangent(p, this.rand() - 0.5, this.rand() - 0.5, this.rand() - 0.5), kind, food: 0.7, thirst: 0.2, size: kind === GROG ? 1 : 0.85 + this.rand() * 0.3, hurry: 0, id: this.nextId++, wait: 0.9, leap: 0 });
      placed++;
    }
    return placed > 0;
  }

  get grogs(): number { return this.all.filter((a) => a.kind === GROG).length; }
  /** Grog goes home. */
  recall(): void { for (let i = this.all.length - 1; i >= 0; i--) if (this.all[i]!.kind === GROG) this.all.splice(i, 1); }

  /** A meteor hit. Everyone in the blast is gone, Grog included, and those nearby run. */
  blast(x: number, y: number, z: number, radius: number): { gone: number; grog: boolean } {
    const at = unit(x, y, z);
    let gone = 0, grog = false;
    for (let i = this.all.length - 1; i >= 0; i--) {
      const a = this.all[i]!, d = gap(a.p, at);
      if (d < radius * (a.kind === GROG ? BLAST_GROG : BLAST)) { gone++; grog ||= a.kind === GROG; this.all.splice(i, 1); }
      else if (d < radius * 5 && a.kind !== GROG) { a.f = tangent(a.p, a.p[0] - at[0], a.p[1] - at[1], a.p[2] - at[2]); a.hurry = 1; }
    }
    return { gone, grog };
  }

  step(dt: number): void {
    const { w } = this, young: Animal[] = [];
    const foxes = this.all.filter((a) => a.kind === FOX), grogs = this.all.filter((a) => a.kind === GROG);
    const eaten = new Set<Animal>();
    for (let i = this.all.length - 1; i >= 0; i--) {
      const a = this.all[i]!, way = WAYS[a.kind]!, here = w.grid.cellAt(...a.p);
      if (a.kind === GROG) { this.rampage(a, dt); continue; }
      const burnt = way.home !== 'air' && (w.flame[here]! > 0.5 || w.lava[here]! > 0.6);
      if (eaten.has(a) || burnt || a.food <= 0 || !this.near(a, here)) { this.all.splice(i, 1); continue; }
      a.size = Math.min(1.15, a.size + dt * 0.02);
      this.feed(a, way, here, dt);
      if (a.food > 0.95 && this.all.length + young.length < MOST_ANIMALS && this.rand() < dt * 0.012) {
        a.food = 0.6;
        young.push({ ...a, p: [...a.p], f: [...a.f], size: 0.45, food: 0.6, id: this.nextId++ });
      }

      // Hunters look for the nearest sheep. Prey looks out for hunters. Nobody likes Grog.
      let prey: Animal | null = null;
      if (way.eats === 'sheep') {
        let close = 0.32;
        for (const s of this.all) if (s.kind === SHEEP && !eaten.has(s)) { const d = gap(a.p, s.p); if (d < close) { close = d; prey = s; } }
        if (prey && close < 0.016 && a.food < 0.85) { eaten.add(prey); a.food = 1; prey = null; }
      }
      const threats = way.home === 'air' ? [] : [...grogs, ...(a.kind === SHEEP ? foxes : [])];
      const flock = a.kind === BIRD ? this.heading(a) : null;

      let best = -1e9, turn = 0, danger = 0;
      for (const angle of [0, 0.5, -0.5, 1.2, -1.2, 2.4, -2.4]) {
        const d = spin(a.p, a.f, angle), ahead = (r: number) => unit(a.p[0] + d[0] * r, a.p[1] + d[1] * r, a.p[2] + d[2] * r);
        const to = ahead(way.reach), near = w.grid.cellAt(...ahead(way.reach * 0.4)), far = w.grid.cellAt(...to);
        const heat = way.home === 'air' ? 0 : Math.max(w.flame[near]!, w.flame[far]!, w.lava[near]!, w.lava[far]!);
        danger = Math.max(danger, heat);
        let score = this.rand() * 0.35 - Math.abs(angle) * 0.12 - heat * 9;
        if (!this.suits(a.kind, near)) score -= 6;
        if (!this.suits(a.kind, far)) score -= 2;
        if (way.eats === 'plants') score += w.green[far]! * (1.3 - a.food) + w.river[far]! * a.thirst * 2 - Math.max(0, w.above(far) - w.above(here)) * 14;
        if (way.home === 'cold') score += w.ice[far]! * 0.5;
        if (prey && a.food < 0.85) score += (gap(a.p, prey.p) - gap(to, prey.p)) * 40;
        for (const t of threats) {
          const now = gap(a.p, t.p);
          if (now < (t.kind === GROG ? 0.17 : 0.09)) { danger = 1; score += (gap(to, t.p) - now) * 60; }
        }
        if (flock) score += (d[0] * flock[0] + d[1] * flock[1] + d[2] * flock[2]) * 0.5;
        if (score > best) { best = score; turn = angle; }
      }
      a.hurry = danger > 0.1 || (prey && a.food < 0.85) ? 1 : Math.max(0, a.hurry - dt * 0.6);
      const speed = way.speed * (1 + a.hurry * (a.kind === FOX ? 1.6 : 2.2));
      a.f = spin(a.p, a.f, turn * Math.min(1, dt * 5));
      const next = move(a.p, a.f, speed * dt);
      if (best > -5 && this.suits(a.kind, w.grid.cellAt(...next))) a.p = next;
      a.f = tangent(a.p, ...a.f);
    }
    this.all.push(...young);
  }

  private feed(a: Animal, way: Way, here: number, dt: number): void {
    const { w } = this;
    let gain = 0.02;
    if (way.eats === 'plants') {
      const g = w.green[here]!;
      gain = g > 0.15 ? 0.05 : -0.028;
      a.thirst = w.river[here]! > 0.2 ? 0 : clamp(a.thirst + dt * 0.02, 0, 1);
      if (g > 0.15) w.eat(here, (a.kind === SHEEP ? 0.05 : 0.09) * dt);
    } else if (way.eats === 'sheep') gain = -0.012;
    else if (way.home === 'cold') gain = w.tempOf(here) < 4 ? 0.03 : -0.04;
    a.food = clamp(a.food + gain * dt, 0, 1);
  }

  /** Run, smash, repeat. If there is only sea ahead, leap over it. */
  private rampage(a: Animal, dt: number): void {
    const { w } = this;
    if (a.leap > 0) {
      a.leap -= dt;
      a.p = move(a.p, a.f, 0.24 * dt); a.f = tangent(a.p, ...a.f);
      if (a.leap <= 0) { a.leap = 0; a.hurry = 1; if (w.above(w.grid.cellAt(...a.p)) < -0.02) a.leap = 0.9; else this.smashes.push([...a.p]); }
      if (a.leap > 0) a.hurry = 2;
      return;
    }
    a.wait -= dt;
    let best = -1e9, turn = 0;
    for (const angle of [0, 0.6, -0.6, 1.3, -1.3]) {
      const d = spin(a.p, a.f, angle), far = w.grid.cellAt(...move(a.p, d, 0.08));
      const score = this.rand() * 1.1 - Math.abs(angle) * 0.2 + (w.above(far) > 0 ? 2 : 0) + w.green[far]! * 0.4 + Math.max(0, w.above(far)) * 5;
      if (score > best) { best = score; turn = angle; }
    }
    a.f = spin(a.p, a.f, turn * Math.min(1, dt * 6));
    const next = move(a.p, a.f, WAYS[GROG]!.speed * dt);
    if (w.above(w.grid.cellAt(...move(a.p, a.f, 0.03))) < -0.004 || this.rand() < dt * 0.12) { a.leap = 0.9; a.hurry = 2; return; }
    a.p = next; a.f = tangent(a.p, ...a.f); a.hurry = 1;
    if (a.wait <= 0) { a.wait = 1.1 + this.rand() * 1.3; this.smashes.push([...move(a.p, a.f, 0.02)]); }
  }

  /** Where the nearby flock is heading, leaning towards its middle. */
  private heading(a: Animal): Vec | null {
    let n = 0; const h: Vec = [0, 0, 0];
    for (const o of this.all) {
      if (o === a || o.kind !== BIRD) continue;
      const d = gap(a.p, o.p);
      if (d > 0.22) continue;
      n++;
      const pull = d < 0.03 ? -8 : 3;
      for (const k of [0, 1, 2] as const) h[k] += o.f[k] + (o.p[k] - a.p[k]) * pull;
    }
    return n ? unit(...h) : null;
  }

  /** False once the ground an animal needs is gone, for example land that sank. */
  private near(a: Animal, here: number): boolean {
    if (this.suits(a.kind, here)) return true;
    const nb = this.w.grid.neighbors;
    for (let k = 0; k < 4; k++) { let c = nb[here * 4 + k]!; for (let j = 0; j < 4; j++) { if (this.suits(a.kind, c)) return true; c = nb[c * 4 + k]!; } }
    return false;
  }

  pack(): Float32Array {
    const out = new Float32Array(this.all.length * PACKED);
    this.all.forEach((a, i) => { out.set([...a.p, ...a.f, a.kind, a.size, a.hurry, a.id], i * PACKED); });
    return out;
  }
}

function gap(a: Vec, b: Vec): number { const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; return Math.sqrt(x * x + y * y + z * z); }
function unit(x: number, y: number, z: number): Vec {
  const l = 1 / Math.sqrt(x * x + y * y + z * z + 1e-18);
  return [x * l, y * l, z * l];
}
function move(p: Vec, d: Vec, r: number): Vec { return unit(p[0] + d[0] * r, p[1] + d[1] * r, p[2] + d[2] * r); }
function tangent(p: Vec, x: number, y: number, z: number): Vec {
  const r = x * p[0] + y * p[1] + z * p[2];
  return unit(x - r * p[0] + 1e-9, y - r * p[1], z - r * p[2]);
}
/** Turn a facing direction around "up". Small-angle safe and good enough for wandering. */
function spin(p: Vec, f: Vec, angle: number): Vec {
  if (!angle) return f;
  const q = angle * angle, c = 1 - q / 2 + (q * q) / 24, s = angle * (1 - q / 6 + (q * q) / 120);
  const sx = p[1] * f[2] - p[2] * f[1], sy = p[2] * f[0] - p[0] * f[2], sz = p[0] * f[1] - p[1] * f[0];
  return unit(f[0] * c + sx * s, f[1] * c + sy * s, f[2] * c + sz * s);
}
