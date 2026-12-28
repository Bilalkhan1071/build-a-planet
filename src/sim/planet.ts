import { clamp, mix, smoothstep } from './dmath';
import { FACES, Grid, TILE_CELLS } from './grid';
import { createNoise, fbm, ridged, type Noise3 } from './noise';
import { greenTarget, iceTarget, rainAt, warmthAt } from './standInClimate';

export const GRID_N = 256;
export const MAX_HEIGHT = 0.21;

/** One press of the clay tool. The ordered list of these is the edit history. */
export interface Dab {
  x: number; y: number; z: number;
  /** Direction of travel, used to line up the fingerprint. */
  tx: number; ty: number; tz: number;
  radius: number;
  strength: number;
  print: boolean;
}

/**
 * Authoritative planet state. Heights are in planet radii, with sea level at 0.
 * `height` is the truth. `bulge`, `wet` and `print*` are cosmetic: they fade
 * with time and never feed back into it.
 */
export class Planet {
  readonly grid: Grid;
  readonly height: Float32Array;
  readonly rain: Float32Array;
  readonly rough: Float32Array;
  readonly green: Float32Array;
  readonly ice: Float32Array;
  readonly bulge: Float32Array;
  readonly wet: Float32Array;
  readonly printU: Float32Array;
  readonly printV: Float32Array;
  readonly print: Float32Array;
  /** Tiles still settling. */
  readonly active: Uint8Array;
  private readonly noise: Noise3;

  constructor(readonly seed: number, n = GRID_N) {
    const g = (this.grid = new Grid(n));
    const make = () => new Float32Array(g.cells);
    this.height = make(); this.rain = make(); this.rough = make(); this.green = make(); this.ice = make();
    this.bulge = make(); this.wet = make(); this.printU = make(); this.printV = make(); this.print = make();
    this.active = new Uint8Array(g.tiles);
    this.noise = createNoise(seed);
    this.generate();
  }

  private generate(): void {
    const { grid, noise } = this;
    for (let i = 0; i < grid.cells; i++) {
      const x = grid.dir[i * 3]!, y = grid.dir[i * 3 + 1]!, z = grid.dir[i * 3 + 2]!;
      // Bend the coordinates first so coastlines curl instead of looking like blobs.
      const wx = fbm(noise, x * 1.7 + 11, y * 1.7, z * 1.7, 3);
      const wy = fbm(noise, x * 1.7, y * 1.7 + 23, z * 1.7, 3);
      const wz = fbm(noise, x * 1.7, y * 1.7, z * 1.7 + 37, 3);
      const px = x + wx * 0.75, py = y + wy * 0.75, pz = z + wz * 0.75;
      const land = fbm(noise, px * 1.35 + 3, py * 1.35 + 5, pz * 1.35 + 7, 6) * 1.7 - 0.06;
      let h: number;
      if (land > 0) {
        const range = ridged(noise, px * 2.3 + 40, py * 2.3, pz * 2.3, 5);
        const belt = smoothstep(0.04, 0.4, land);
        const peak = range * range * belt * 0.17;
        h = 0.003 + land * 0.045 + peak / (1 + peak * 5);
      } else {
        h = 0.003 + Math.max(land * 0.22, -0.085);
      }
      this.height[i] = h;
      this.rough[i] = fbm(noise, x * 7 + 60, y * 7, z * 7, 3);
      this.rain[i] = rainAt(y, fbm(noise, x * 2.1 + 80, y * 2.1, z * 2.1, 4));
      this.green[i] = this.targetGreen(i);
      this.ice[i] = this.targetIce(i);
    }
  }

  private targetGreen(i: number): number {
    const h = this.height[i]!;
    return greenTarget(h, warmthAt(this.grid.dir[i * 3 + 1]!, h) + this.rough[i]! * 0.2, this.rain[i]!);
  }

  private targetIce(i: number): number {
    return iceTarget(warmthAt(this.grid.dir[i * 3 + 1]!, this.height[i]!), this.rough[i]!);
  }

  private forTilesNear(x: number, y: number, z: number, radius: number, fn: (tile: number) => void): void {
    const { tileDir, tileReach, tiles } = this.grid;
    for (let t = 0; t < tiles; t++) {
      const dx = tileDir[t * 3]! - x, dy = tileDir[t * 3 + 1]! - y, dz = tileDir[t * 3 + 2]! - z;
      const reach = radius + tileReach[t]!;
      if (dx * dx + dy * dy + dz * dz < reach * reach) fn(t);
    }
  }

  /** Push clay up under the finger. */
  raise(dab: Dab): void {
    const { dir } = this.grid;
    const { x, y, z, radius } = dab;
    // Fingerprint frame: `t` along the stroke, `s` across it.
    const sx = y * dab.tz - z * dab.ty, sy = z * dab.tx - x * dab.tz, sz = x * dab.ty - y * dab.tx;
    const printR = radius * 0.62;

    this.forTilesNear(x, y, z, radius, (tile) => {
      let touched = false;
      const end = (tile + 1) * TILE_CELLS;
      for (let i = tile * TILE_CELLS; i < end; i++) {
        const cx = dir[i * 3]!, cy = dir[i * 3 + 1]!, cz = dir[i * 3 + 2]!;
        const dx = cx - x, dy = cy - y, dz = cz - z;
        const d2 = (dx * dx + dy * dy + dz * dz) / (radius * radius);
        if (d2 >= 1) continue;
        touched = true;
        const fall = (1 - d2) * (1 - d2);
        const h = this.height[i]!;
        // Crests fixed in place, so a held press grows a range instead of a dome.
        const crest = ridged(this.noise, cx * 7.5 + 40, cy * 7.5, cz * 7.5, 3);
        const give = h < 0 ? 1.9 : 0.35 + 1.5 * crest * crest;
        const dh = dab.strength * fall * give * (1 - clamp(h / MAX_HEIGHT, 0, 1));
        this.height[i] = h + dh;
        this.bulge[i] = Math.min(this.bulge[i]! + dh * 0.3, 0.016);
        this.wet[i] = Math.min(1, this.wet[i]! + fall * 0.12);
        this.green[i] = this.green[i]! * (1 - fall * 0.11);
        this.ice[i] = this.ice[i]! * (1 - fall * 0.09);
        if (dab.print) {
          const u = (dx * sx + dy * sy + dz * sz) / printR;
          const v = (dx * dab.tx + dy * dab.ty + dz * dab.tz) / (printR * 1.3);
          const edge = u * u + v * v;
          if (edge < 1) {
            this.printU[i] = u; this.printV[i] = v;
            this.print[i] = 1 - smoothstep(0.55, 1, edge);
          }
        }
      }
      if (touched) this.active[tile] = 1;
    });
  }

  /** Let fresh clay sag, dry and re-green. Returns the tiles that changed. */
  settle(dt: number): number[] {
    const changed: number[] = [];
    const sag = Math.max(0, 1 - dt * 3.2);
    for (let tile = 0; tile < this.grid.tiles; tile++) {
      if (!this.active[tile]) continue;
      changed.push(tile);
      let busy = false;
      const end = (tile + 1) * TILE_CELLS;
      for (let i = tile * TILE_CELLS; i < end; i++) {
        const b = this.bulge[i]! * sag;
        this.bulge[i] = b < 1e-5 ? 0 : b;
        const w = Math.max(0, this.wet[i]! - dt * 0.17);
        this.wet[i] = w;
        const dry = 1 - smoothstep(0.1, 0.65, w);

        const tg = this.targetGreen(i), g = this.green[i]!;
        // Spreads fastest from edges that are already green, so growth creeps inward.
        const pace = (0.05 + g * 1.5) * dry * (0.7 + clamp(this.rough[i]! + 0.3, 0, 1));
        const g2 = g < tg ? Math.min(tg, g + pace * dt) : Math.max(tg, g - dt * 1.2);
        this.green[i] = g2;

        const ti = this.targetIce(i), c = this.ice[i]!;
        const c2 = mix(c, ti, Math.min(1, dt * 0.9 * dry));
        const frozen = Math.abs(c2 - ti) < 0.004 ? ti : c2;
        this.ice[i] = frozen;

        // Rain and roots soften fingerprints.
        const p = Math.max(0, this.print[i]! - dt * (0.012 + 0.05 * this.rain[i]! + 0.06 * g2));
        this.print[i] = p;

        if (b >= 1e-5 || w > 0 || p > 0 || g2 !== tg || frozen !== ti) busy = true;
      }
      if (!busy) this.active[tile] = 0;
    }
    return changed;
  }

  /** Two RGBA layers for the renderer: [height, green, ice, wet] and [printU, printV, print, rain]. */
  writeTile(tile: number, surface: Float32Array, touch: Float32Array, offset: number): void {
    const start = tile * TILE_CELLS;
    for (let k = 0; k < TILE_CELLS; k++) {
      const i = start + k, o = offset + k * 4;
      surface[o] = this.height[i]! + this.bulge[i]!;
      surface[o + 1] = this.green[i]!;
      surface[o + 2] = this.ice[i]!;
      surface[o + 3] = this.wet[i]!;
      touch[o] = this.printU[i]!;
      touch[o + 1] = this.printV[i]!;
      touch[o + 2] = this.print[i]!;
      touch[o + 3] = this.rain[i]!;
    }
  }

  heightNear(x: number, y: number, z: number): number {
    let best = -2, h = 0;
    this.forTilesNear(x, y, z, 0.001, (tile) => {
      for (let i = tile * TILE_CELLS; i < (tile + 1) * TILE_CELLS; i++) {
        const d = this.grid.dir[i * 3]! * x + this.grid.dir[i * 3 + 1]! * y + this.grid.dir[i * 3 + 2]! * z;
        if (d > best) { best = d; h = this.height[i]!; }
      }
    });
    return h;
  }

  /** Fingerprint of the true terrain, for determinism tests. */
  checksum(): number {
    const words = new Uint32Array(this.height.buffer);
    let h = 0x811c9dc5;
    for (const w of words) h = Math.imul(h ^ w, 0x01000193);
    return (h ^ FACES) >>> 0;
  }
}
