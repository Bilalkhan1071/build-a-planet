import { HALF_PI, clamp, dasin, dcos, dsin, smoothstep } from './dmath';
import { Grid } from './grid';

export const CLIMATE_N = 64;

/** The dials. All of them are part of the planet and are saved with it. */
export interface Globals {
  /** Sea level, in planet radii. */
  sea: number;
  /** 1 = like our sun. */
  sun: number;
  /** Degrees. */
  tilt: number;
  /** Turns per day, compared with Earth. */
  spin: number;
}
export const DEFAULTS: Globals = { sea: 0, sun: 1, tilt: 23, spin: 1 };

/** Limits of each dial. */
export const RANGE: Record<keyof Globals, [number, number]> = { sea: [-0.045, 0.035], sun: [0.6, 1.4], tilt: [0, 90], spin: [0.2, 3] };

const SPACING = HALF_PI / CLIMATE_N;
const WALK = 96;

/**
 * Yearly-average climate on a coarse copy of the grid.
 *
 *   sunlight -> temperature -> wind belts, bent by mountains
 *            -> damp air carried downwind, dropping rain where it rises
 *
 * Each solve starts from nothing, so the result depends only on the land and
 * the dials, never on how the planet got there. It is a generator so the worker
 * can spread it over several ticks and keep the clay responsive.
 *
 * Simplified: no seasons or storms, no ocean currents, wind does not react to
 * temperature, and all land gives back the same little bit of moisture.
 */
export class Climate {
  readonly grid = new Grid(CLIMATE_N);
  /** Inputs: height above the sea, share of open water, warmth by hand. */
  readonly height = this.field();
  readonly open = this.field();
  readonly warm = this.field();
  /** Outputs. Temperature is at sea level; height is taken off later, cell by cell. */
  readonly temp = this.field();
  readonly rain = this.field();
  readonly air = this.field();
  /** Kept for explanations: +1 where air rises, -1 where it sinks, and how hard wind climbs. */
  readonly rising = this.field();
  readonly lift = this.field();
  /** Share of the planet cold enough for lasting ice. */
  frozenShare = 0;
  readonly wind = new Float32Array(this.grid.cells * 3);
  /** Unit vectors towards each neighbor. */
  private readonly toward = new Float32Array(this.grid.cells * 12);
  private readonly latitude = this.field();

  constructor() {
    const { grid, toward } = this, nb = grid.neighbors, d = grid.dir;
    for (let c = 0; c < grid.cells; c++) {
      const x = d[c * 3]!, y = d[c * 3 + 1]!, z = d[c * 3 + 2]!;
      this.latitude[c] = dasin(y) / HALF_PI;
      for (let k = 0; k < 4; k++) {
        const o = nb[c * 4 + k]! * 3;
        let ex = d[o]! - x, ey = d[o + 1]! - y, ez = d[o + 2]! - z;
        const r = ex * x + ey * y + ez * z;
        ex -= r * x; ey -= r * y; ez -= r * z;
        const l = 1 / Math.sqrt(ex * ex + ey * ey + ez * ez);
        toward.set([ex * l, ey * l, ez * l], c * 12 + k * 3);
      }
    }
  }

  private field(): Float32Array { return new Float32Array(6 * CLIMATE_N * CLIMATE_N); }

  /** Average sunlight over a day and a year, by latitude. 1 = Earth's equator. */
  static sunlight(tilt: number, steps = 33): Float32Array {
    const out = new Float32Array(steps), t = (tilt / 90) * HALF_PI, st = dsin(t);
    for (let i = 0; i < steps; i++) {
      const y = i / (steps - 1), c = Math.sqrt(1 - y * y);
      let sum = 0;
      for (let s = 0; s < 24; s++) {
        const sy = st * dsin(((s + 0.5) / 24) * 4 * HALF_PI), sc = Math.sqrt(1 - sy * sy);
        // North and south share the year, so average both.
        for (let h = 0; h < 24; h++) {
          const x = c * sc * dcos(((h + 0.5) / 24) * 4 * HALF_PI);
          sum += Math.max(0, x + y * sy) + Math.max(0, x - y * sy);
        }
      }
      out[i] = sum / (24 * 24 * 2) / 0.3052;
    }
    return out;
  }

  private blur(f: Float32Array, times: number, keep: (c: number) => number): void {
    const nb = this.grid.neighbors, next = new Float32Array(f.length);
    for (let t = 0; t < times; t++) {
      for (let c = 0; c < f.length; c++) {
        const mean = (f[nb[c * 4]!]! + f[nb[c * 4 + 1]!]! + f[nb[c * 4 + 2]!]! + f[nb[c * 4 + 3]!]!) / 4, k = keep(c);
        next[c] = f[c]! * k + mean * (1 - k);
      }
      f.set(next);
    }
  }

  *solve(g: Globals): Generator<undefined, void> {
    const { grid, height, open, latitude, temp, wind, toward } = this, nb = grid.neighbors, n = grid.cells;

    // --- temperature ---
    const table = Climate.sunlight(g.tilt), last = table.length - 1;
    const light = (y: number) => { const f = Math.abs(y) * last, i = Math.min(last - 1, Math.floor(f)); return table[i]! + (table[i + 1]! - table[i]!) * (f - i); };
    const spill = new Float32Array(this.warm);
    this.blur(spill, 5, () => 0.3);
    // Ice reflects sunlight, which makes more ice. Three rounds is enough to tip a cold planet over.
    const frost = new Float32Array(n);
    for (let round = 0; round < 3; round++) {
      for (let c = 0; c < n; c++) {
        temp[c] = -55 + 83 * light(grid.dir[c * 3 + 1]!) * g.sun * (1 - 0.13 * frost[c]!) + spill[c]! * 14;
        frost[c] = 1 - smoothstep(-16, -4, temp[c]! - Math.max(height[c]!, 0) * 230);
      }
      this.blur(frost, 3, () => 0.4);
    }
    this.blur(temp, 6, (c) => 0.55 - 0.35 * open[c]!); // the sea evens things out
    yield;

    // --- wind ---
    // More spin splits the air into more belts: trade winds, westerlies, polar easterlies.
    const belts = clamp(1 + 2 * Math.sqrt(g.spin), 1.3, 5);
    const { lift, rising: sink } = this;
    for (let c = 0; c < n; c++) {
      const x = grid.dir[c * 3]!, y = grid.dir[c * 3 + 1]!, z = grid.dir[c * 3 + 2]!;
      const lat = latitude[c]!, phase = Math.abs(lat) * belts * 2 * HALF_PI, s = dsin(phase);
      sink[c] = dcos(phase); // +1 where air rises, -1 where it sinks
      const flat = Math.sqrt(Math.max(1e-6, x * x + z * z));
      const ex = z / flat, ez = -x / flat; // east
      const nx = -(x * y) / flat, ny = flat, nz = -(z * y) / flat; // north
      const east = -s * (0.45 + 0.55 * Math.min(1, g.spin)), north = -s * 0.42 * (lat < 0 ? -1 : 1);
      let wx = ex * east + nx * north, wy = ny * north, wz = ez * east + nz * north;

      let gx = 0, gy = 0, gz = 0;
      const h = Math.max(height[c]!, 0);
      for (let k = 0; k < 4; k++) {
        const dh = (Math.max(height[nb[c * 4 + k]!]!, 0) - h) / (2 * SPACING), o = c * 12 + k * 3;
        gx += dh * toward[o]!; gy += dh * toward[o + 1]!; gz += dh * toward[o + 2]!;
      }
      const climb = wx * gx + wy * gy + wz * gz;
      lift[c] = climb;
      // Mountains turn the wind along their flanks.
      const steep = gx * gx + gy * gy + gz * gz;
      if (climb > 0 && steep > 1e-9) {
        const turn = (climb / steep) * smoothstep(0.05, 1.1, Math.sqrt(steep)) * 0.75;
        wx -= gx * turn; wy -= gy * turn; wz -= gz * turn;
      }
      const drag = 1 - 0.28 * (1 - open[c]!) - Math.min(0.35, h * 2.5);
      wind[c * 3] = wx * drag; wind[c * 3 + 1] = wy * drag; wind[c * 3 + 2] = wz * drag;
    }
    yield;

    // --- moisture, carried downwind one cell at a time ---
    const share = new Float32Array(n * 4), hold = new Float32Array(n), soak = new Float32Array(n), shed = new Float32Array(n);
    for (let c = 0; c < n; c++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const o = c * 12 + k * 3;
        const from = -(wind[c * 3]! * toward[o]! + wind[c * 3 + 1]! * toward[o + 1]! + wind[c * 3 + 2]! * toward[o + 2]!);
        sum += share[c * 4 + k] = Math.max(0, from) + 0.045;
      }
      for (let k = 0; k < 4; k++) share[c * 4 + k]! /= sum;
      const t = temp[c]! - Math.max(height[c]!, 0) * 230, warmth = clamp((t + 26) / 54, 0.06, 1.25);
      hold[c] = 0.12 + 0.88 * warmth * warmth; // warm air holds more
      soak[c] = (0.034 + 0.18 * open[c]!) * clamp((temp[c]! + 14) / 34, 0.04, 1.2);
      // Rain falls where air rises: over belts, and up the windward side of mountains.
      shed[c] = clamp(0.026 + 0.03 * sink[c]! + Math.max(0, lift[c]!) * 0.55, 0.006, 0.6);
    }
    yield;
    let q = Float32Array.from(hold, (v, c) => v * 0.55 * open[c]!), next = new Float32Array(n);
    const rain = new Float32Array(n);
    for (let step = 0; step < WALK; step++) {
      for (let c = 0; c < n; c++) {
        const i = c * 4;
        let a = share[i]! * q[nb[i]!]! + share[i + 1]! * q[nb[i + 1]!]! + share[i + 2]! * q[nb[i + 2]!]! + share[i + 3]! * q[nb[i + 3]!]!;
        a += soak[c]! * Math.max(0, hold[c]! - a);
        let r = a * shed[c]!;
        if (a - r > hold[c]!) r += (a - r - hold[c]!) * 0.5; // cooled air wrings itself out
        next[c] = a - r;
        rain[c] = r;
      }
      [q, next] = [next, q];
      if (step % 8 === 7) yield;
    }
    this.blur(rain, 2, () => 0.35);
    for (let c = 0; c < n; c++) this.rain[c] = clamp(Math.sqrt(rain[c]!) * 3.45, 0, 1);
    this.air.set(q);
    let cold = 0;
    for (let c = 0; c < n; c++) if (temp[c]! < -8) cold++;
    this.frozenShare = cold / n;
  }
}
