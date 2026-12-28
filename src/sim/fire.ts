import { clamp, smoothstep } from './dmath';
import type { Grid } from './grid';

export interface Fuel {
  grid: Grid;
  green: Float32Array;
  /** 0 to 1. */
  rainAt: (cell: number) => number;
  /** Wind at a cell, written to `out`. */
  windAt: (cell: number, out: Float64Array) => void;
  /** Called when a cell's fire or ash changes. */
  touch: (cell: number) => void;
}

/** This many burning cells make a fire hot enough to throw embers over gaps. */
export const BIG = 140;

/**
 * Wildfire. Flames move cell to cell, faster downwind and through dry growth.
 * Little fires in wet woods fizzle. Big ones run hotter and throw embers ahead,
 * so they can cross rivers and bare ground into the next forest.
 * Chance comes from a hash of cell and step, so runs are repeatable.
 */
export class Fire {
  readonly flame: Float32Array;
  readonly ash: Float32Array;
  private burning: number[] = [];
  private step = 0;
  private readonly w = new Float64Array(3);

  constructor(private readonly fuel: Fuel) {
    this.flame = new Float32Array(fuel.grid.cells);
    this.ash = new Float32Array(fuel.grid.cells);
  }

  get size(): number { return this.burning.length; }
  get cells(): readonly number[] { return this.burning; }

  private chance(cell: number, salt: number): number {
    let h = Math.imul(cell ^ Math.imul(this.step + 1, 0x9e3779b1), 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  }

  light(cell: number): void {
    if (this.flame[cell]! > 0 || this.fuel.green[cell]! < 0.25) return;
    this.flame[cell] = 1;
    this.burning.push(cell);
    this.fuel.touch(cell);
  }

  douse(cell: number): void { if (this.flame[cell]! > 0) { this.flame[cell] = 0; this.fuel.touch(cell); } }

  clear(): void { for (const c of this.burning) this.douse(c); this.burning = []; }

  /** One step. The worker runs 28 a second, so a patch burns for about a second. */
  spread(): void {
    this.step++;
    const { grid, green } = this.fuel, nb = grid.neighbors, d = grid.dir, w = this.w;
    const was = this.burning, fierce = smoothstep(10, BIG * 2, was.length);
    this.burning = [];
    for (const c of was) {
      if (this.flame[c]! <= 0) continue;
      const wet = this.fuel.rainAt(c);
      this.flame[c] = this.flame[c]! - 0.035 - 0.07 * smoothstep(0.55, 0.95, wet) * (1 - fierce);
      green[c] = green[c]! * 0.91;
      this.ash[c] = Math.min(1, this.ash[c]! + 0.05);
      this.fuel.touch(c);
      this.fuel.windAt(c, w);
      const pace = Math.sqrt(w[0]! * w[0]! + w[1]! * w[1]! + w[2]! * w[2]!);
      for (let k = 0; k < 4; k++) {
        const o = nb[c * 4 + k]!;
        if (this.flame[o]! > 0 || green[o]! < 0.25) continue;
        const ahead = ((d[o * 3]! - d[c * 3]!) * w[0]! + (d[o * 3 + 1]! - d[c * 3 + 1]!) * w[1]! + (d[o * 3 + 2]! - d[c * 3 + 2]!) * w[2]!) / (0.0061 * (pace + 0.05));
        const dry = 1 - smoothstep(0.42, 0.95, this.fuel.rainAt(o));
        const p = green[o]! * (0.008 + 0.2 * dry + 0.08 * fierce * (0.1 + 0.9 * dry)) * (1 + 1.5 * clamp(ahead, -0.6, 1) * Math.min(1, pace * 2));
        if (this.chance(o, k) < p) this.light(o);
      }
      if (was.length > BIG && this.chance(c, 9) < 0.004) this.ember(c);
      if (this.flame[c]! > 0) this.burning.push(c); else this.flame[c] = 0;
    }
  }

  /** A spark rides the wind and starts a new fire if it lands on something dry enough. */
  private ember(from: number): void {
    const { grid, green } = this.fuel, nb = grid.neighbors, d = grid.dir, w = this.w;
    let at = from;
    const hops = 8 + Math.floor(this.chance(from, 11) * 26);
    for (let h = 0; h < hops; h++) {
      let best = at, far = 0;
      for (let k = 0; k < 4; k++) {
        const o = nb[at * 4 + k]!;
        const go = (d[o * 3]! - d[at * 3]!) * w[0]! + (d[o * 3 + 1]! - d[at * 3 + 1]!) * w[1]! + (d[o * 3 + 2]! - d[at * 3 + 2]!) * w[2]! + (this.chance(at, 20 + k) - 0.5) * 0.0025;
        if (go > far) { far = go; best = o; }
      }
      at = best;
    }
    if (green[at]! > 0.4 && this.fuel.rainAt(at) < 0.72) this.light(at);
  }
}
