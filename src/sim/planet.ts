import { clamp, mix, smoothstep } from './dmath';
import { FACES, Grid, TILE_CELLS } from './grid';
import { addWater, type Water } from './water';
import { createNoise, fbm, ridged, type Noise3 } from './noise';
import { greenTarget, iceTarget, rainAt, warmthAt } from './standInClimate';

export const GRID_N = 256;
export const MAX_HEIGHT = 0.21;
export const MIN_HEIGHT = -0.1;

export type Tool = 'raise' | 'carve' | 'smooth' | 'water' | 'heat' | 'cool';

/** One press of a tool. */
export interface Dab {
  x: number; y: number; z: number;
  /** Direction of travel, used to line up the fingerprint. */
  tx: number; ty: number; tz: number;
  radius: number;
  strength: number;
  print: boolean;
}

/** Everything done between putting a finger down and lifting it. The unit of undo. */
export interface Stroke { tool: Tool; dabs: Dab[] }

interface Memory { stroke: Stroke; tiles: Map<number, Float32Array> }
const UNDO_LIMIT = 80;

/**
 * Authoritative planet state. Heights are in planet radii, with sea level at 0.
 * The truth is `height`, `water`, `damp` and `warm`, changed only by strokes.
 * The rest is cosmetic: it eases towards the truth and never feeds back into it.
 */
export class Planet {
  readonly grid: Grid;
  readonly height: Float32Array;
  readonly rain: Float32Array;
  readonly rough: Float32Array;
  readonly green: Float32Array;
  readonly ice: Float32Array;
  /** Depth of fresh water standing on the land. */
  readonly water: Float32Array;
  /** Extra moisture and warmth added by hand. */
  readonly damp: Float32Array;
  readonly warm: Float32Array;
  /** Ember glow left by the torch. */
  readonly glow: Float32Array;
  readonly bulge: Float32Array;
  readonly wet: Float32Array;
  readonly printU: Float32Array;
  readonly printV: Float32Array;
  readonly print: Float32Array;
  /** Tiles still settling. */
  readonly active: Uint8Array;
  /** Set when a pour first makes a proper lake. */
  lakeSize = 0;
  private readonly noise: Noise3;
  private done: Memory[] = [];
  private undone: Memory[] = [];
  /** Strokes too old to undo, kept because they are still part of the planet. */
  private readonly kept: Stroke[] = [];
  private open: Memory | null = null;
  private readonly basin: Water;

  constructor(readonly seed: number, n = GRID_N) {
    const g = (this.grid = new Grid(n));
    const make = () => new Float32Array(g.cells);
    this.height = make(); this.rain = make(); this.rough = make(); this.green = make(); this.ice = make();
    this.water = make(); this.damp = make(); this.warm = make(); this.glow = make();
    this.bulge = make(); this.wet = make(); this.printU = make(); this.printV = make(); this.print = make();
    this.active = new Uint8Array(g.tiles);
    this.noise = createNoise(seed);
    this.basin = { grid: g, height: this.height, water: this.water, touch: (cell) => { this.remember(Math.floor(cell / TILE_CELLS)); }, seen: new Uint32Array(g.cells), stamp: 0 };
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
    if (this.water[i]! > 0) return 0;
    const h = this.height[i]!;
    return greenTarget(h, warmthAt(this.grid.dir[i * 3 + 1]!, h, this.warm[i]!) + this.rough[i]! * 0.2, this.rain[i]! + this.damp[i]!);
  }

  private targetIce(i: number): number {
    return iceTarget(warmthAt(this.grid.dir[i * 3 + 1]!, this.height[i]!, this.warm[i]!), this.rough[i]!);
  }

  private forTilesNear(x: number, y: number, z: number, radius: number, fn: (tile: number) => void): void {
    const { tileDir, tileReach, tiles } = this.grid;
    for (let t = 0; t < tiles; t++) {
      const dx = tileDir[t * 3]! - x, dy = tileDir[t * 3 + 1]! - y, dz = tileDir[t * 3 + 2]! - z;
      const reach = radius + tileReach[t]!;
      if (dx * dx + dy * dy + dz * dz < reach * reach) fn(t);
    }
  }

  /** Copy a tile the first time a stroke changes it, so undo costs only what was touched. */
  private remember(tile: number): void {
    this.active[tile] = 1;
    if (!this.open || this.open.tiles.has(tile)) return;
    this.open.tiles.set(tile, this.copyTile(tile));
  }

  private copyTile(tile: number): Float32Array {
    const at = tile * TILE_CELLS, out = new Float32Array(TILE_CELLS * 4);
    this.truth.forEach((f, k) => { out.set(f.subarray(at, at + TILE_CELLS), k * TILE_CELLS); });
    return out;
  }

  private get truth(): Float32Array[] { return [this.height, this.water, this.damp, this.warm]; }

  get canUndo(): boolean { return this.done.length > 0; }
  get canRedo(): boolean { return this.undone.length > 0; }
  /** Every stroke still standing, in order. With the seed, this is the whole planet. */
  get strokes(): Stroke[] { return [...this.kept, ...this.done.map((m) => m.stroke)]; }

  begin(tool: Tool): void {
    this.end();
    this.open = { stroke: { tool, dabs: [] }, tiles: new Map() };
  }

  end(): void {
    if (this.open?.tiles.size) {
      this.done.push(this.open);
      if (this.done.length > UNDO_LIMIT) this.kept.push(this.done.shift()!.stroke);
      this.undone = [];
    }
    this.open = null;
  }

  undo(): boolean { this.end(); return this.swap(this.done, this.undone); }
  redo(): boolean { this.end(); return this.swap(this.undone, this.done); }

  private swap(from: Memory[], to: Memory[]): boolean {
    const m = from.pop();
    if (!m) return false;
    const { height, water, bulge } = this;
    for (const [tile, saved] of m.tiles) {
      const at = tile * TILE_CELLS, now = this.copyTile(tile);
      const shown = new Float32Array(TILE_CELLS);
      for (let k = 0; k < TILE_CELLS; k++) shown[k] = height[at + k]! + water[at + k]! + bulge[at + k]!;
      this.truth.forEach((f, k) => { f.set(saved.subarray(k * TILE_CELLS, (k + 1) * TILE_CELLS), at); });
      for (let k = 0; k < TILE_CELLS; k++) {
        const i = at + k;
        // The clay springs back instead of jumping.
        bulge[i] = shown[k]! - height[i]! - water[i]!;
        if (now[k] !== height[i]) this.print[i] = 0;
      }
      m.tiles.set(tile, now);
      this.active[tile] = 1;
    }
    to.push(m);
    return true;
  }

  /** Replay strokes from a log. */
  replay(strokes: Stroke[]): void {
    for (const s of strokes) { this.begin(s.tool); for (const d of s.dabs) this.apply(d); this.end(); }
  }

  /** Use the current stroke's tool once. */
  apply(dab: Dab): void {
    if (!this.open) return;
    const { tool, dabs } = this.open.stroke;
    dabs.push(dab);
    if (tool === 'smooth') this.smooth(dab);
    else if (tool === 'raise' || tool === 'carve') this.shape(dab, tool === 'raise');
    else this.weather(dab, tool);
  }

  /** Calls fn(cell, falloff) for each cell in the brush. Falloff is 1 in the middle and 0 at the rim. */
  private brush(dab: Dab, fn: (i: number, fall: number, dx: number, dy: number, dz: number) => void): void {
    const { dir } = this.grid, r2 = dab.radius * dab.radius;
    this.forTilesNear(dab.x, dab.y, dab.z, dab.radius, (tile) => {
      const end = (tile + 1) * TILE_CELLS;
      let first = true;
      for (let i = tile * TILE_CELLS; i < end; i++) {
        const dx = dir[i * 3]! - dab.x, dy = dir[i * 3 + 1]! - dab.y, dz = dir[i * 3 + 2]! - dab.z;
        const d2 = (dx * dx + dy * dy + dz * dz) / r2;
        if (d2 >= 1) continue;
        if (first) { this.remember(tile); first = false; }
        fn(i, (1 - d2) * (1 - d2), dx, dy, dz);
      }
    });
  }

  /** Push clay up under the finger, or scoop it away. */
  private shape(dab: Dab, up: boolean): void {
    const { dir } = this.grid;
    const { x, y, z, radius } = dab;
    // Fingerprint frame: `t` along the stroke, `s` across it.
    const sx = y * dab.tz - z * dab.ty, sy = z * dab.tx - x * dab.tz, sz = x * dab.ty - y * dab.tx;
    const printR = radius * 0.62;
    const lake: number[] = [];
    this.brush(dab, (i, fall, dx, dy, dz) => {
      const h = this.height[i]!;
      let dh: number;
      if (up) {
        // Crests stay fixed in place, so a held press grows a sharp range instead of a dome.
        const crest = ridged(this.noise, dir[i * 3]! * 6.2 + 40, dir[i * 3 + 1]! * 6.2, dir[i * 3 + 2]! * 6.2, 4);
        const give = h < 0 ? 1.9 : 0.22 + 2.5 * crest * crest * crest;
        dh = dab.strength * fall * give * (1 - clamp(h / MAX_HEIGHT, 0, 1));
      } else {
        dh = -dab.strength * fall * (h > 0 ? 1 + h * 9 : 0.8) * (1 - clamp(h / MIN_HEIGHT, 0, 1));
      }
      this.height[i] = h + dh;
      this.bulge[i] = clamp(this.bulge[i]! + dh * 0.3, -0.016, 0.016);
      this.wet[i] = Math.min(1, this.wet[i]! + fall * 0.12);
      this.green[i] = this.green[i]! * (1 - fall * 0.11);
      this.ice[i] = this.ice[i]! * (1 - fall * 0.09);
      if (this.nearWater(i)) lake.push(i);
      if (dab.print) {
        const u = (dx * sx + dy * sy + dz * sz) / printR;
        const v = (dx * dab.tx + dy * dab.ty + dz * dab.tz) / (printR * 1.3);
        const edge = u * u + v * v;
        if (edge < 1) {
          this.printU[i] = u; this.printV[i] = v;
          this.print[i] = 1 - smoothstep(0.55, 1, edge);
        }
      }
    });
    if (lake.length) this.relevel(lake, 1);
  }

  private nearWater(i: number): boolean {
    if (this.water[i]! > 0) return true;
    const nb = this.grid.neighbors;
    for (let k = 0; k < 4; k++) if (this.water[nb[i * 4 + k]!]! > 0) return true;
    return false;
  }

  /** The land under some lakes changed: lift their water out and let it find its level again. */
  private relevel(cells: number[], keep: number): void {
    const { water, grid } = this, nb = grid.neighbors;
    for (const start of cells) for (let k = -1; k < 4; k++) {
      const from = k < 0 ? start : nb[start * 4 + k]!;
      if (water[from]! <= 0) continue;
      let volume = 0, low = from;
      const queue = [from];
      const take = (c: number) => {
        this.remember(Math.floor(c / TILE_CELLS));
        volume += water[c]!; water[c] = 0;
        if (this.height[c]! < this.height[low]!) low = c;
      };
      take(from);
      for (let q = 0; q < queue.length; q++) for (let e = 0; e < 4; e++) {
        const c = nb[queue[q]! * 4 + e]!;
        if (water[c]! > 0) { take(c); queue.push(c); }
      }
      addWater(this.basin, low, volume * keep);
    }
  }

  private smooth(dab: Dab): void {
    const nb = this.grid.neighbors, cells: number[] = [], falls: number[] = [], lake: number[] = [];
    this.brush(dab, (i, fall) => { cells.push(i); falls.push(fall); });
    const next = new Float32Array(cells.length), h = this.height;
    for (let pass = 0; pass < 4; pass++) {
      cells.forEach((i, k) => {
        const mean = (h[nb[i * 4]!]! + h[nb[i * 4 + 1]!]! + h[nb[i * 4 + 2]!]! + h[nb[i * 4 + 3]!]!) / 4;
        next[k] = mix(h[i]!, mean, Math.min(1, falls[k]! * 1.4));
      });
      cells.forEach((i, k) => { h[i] = next[k]!; });
    }
    cells.forEach((i, k) => {
      this.wet[i] = Math.min(0.55, this.wet[i]! + falls[k]! * 0.03);
      this.print[i] = this.print[i]! * (1 - falls[k]! * 0.2);
      if (this.nearWater(i)) lake.push(i);
    });
    if (lake.length) this.relevel(lake, 1);
  }

  private weather(dab: Dab, tool: 'water' | 'heat' | 'cool'): void {
    const lake: number[] = [];
    const push = dab.strength * 6.5;
    let count = 0;
    this.brush(dab, (i, fall) => {
      count++;
      if (tool === 'water') {
        this.damp[i] = Math.min(1, this.damp[i]! + fall * push);
        this.wet[i] = Math.min(0.8, this.wet[i]! + fall * 0.05);
        this.glow[i] = this.glow[i]! * (1 - fall * 0.2);
      } else if (tool === 'heat') {
        this.warm[i] = Math.min(0.8, this.warm[i]! + fall * push);
        this.damp[i] = this.damp[i]! * (1 - fall * 0.01);
        this.glow[i] = Math.min(1, this.glow[i]! + fall * 0.05);
        this.wet[i] = this.wet[i]! * (1 - fall * 0.1);
        if (fall > 0.2 && this.water[i]! > 0) lake.push(i);
      } else {
        this.warm[i] = Math.max(-1.2, this.warm[i]! - fall * push);
        this.glow[i] = this.glow[i]! * (1 - fall * 0.2);
      }
    });
    // Water runs downhill from the middle of the brush and fills whatever hollow it finds.
    if (tool === 'water') this.lakeSize = Math.max(this.lakeSize, addWater(this.basin, this.grid.cellAt(dab.x, dab.y, dab.z), count * dab.strength * 0.6));
    if (lake.length) this.relevel(lake, 0.985); // boiling off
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
        this.bulge[i] = Math.abs(b) < 1e-5 ? 0 : b;
        const w = Math.max(0, this.wet[i]! - dt * 0.17);
        this.wet[i] = w;
        const e = Math.max(0, this.glow[i]! - dt * 0.22);
        this.glow[i] = e;
        const dry = 1 - smoothstep(0.1, 0.65, w);

        const tg = this.targetGreen(i), g = this.green[i]!;
        // Spreads fastest from edges that are already green, so growth creeps inward.
        const pace = (0.05 + g * 1.5) * dry * (0.7 + clamp(this.rough[i]! + 0.3, 0, 1));
        const g2 = g < tg ? Math.min(tg, g + pace * dt) : Math.max(tg, g - dt * 1.2);
        this.green[i] = g2;

        const ti = this.targetIce(i), c = this.ice[i]!;
        const c2 = mix(c, ti, Math.min(1, dt * 2.2 * (0.35 + 0.65 * dry)));
        const frozen = Math.abs(c2 - ti) < 0.004 ? ti : c2;
        this.ice[i] = frozen;

        // Rain and roots soften fingerprints.
        const p = Math.max(0, this.print[i]! - dt * (0.012 + 0.05 * this.rain[i]! + 0.06 * g2));
        this.print[i] = p;

        if (Math.abs(b) >= 1e-5 || w > 0 || e > 0 || p > 0 || g2 !== tg || frozen !== ti) busy = true;
      }
      if (!busy) this.active[tile] = 0;
    }
    return changed;
  }

  /** RGBA layers for the renderer: [surface height, green, ice, wet], [printU, printV, print, rain], [water, warm, glow, -]. */
  writeTile(tile: number, surface: Float32Array, touch: Float32Array, matter: Float32Array, offset: number): void {
    const start = tile * TILE_CELLS;
    for (let k = 0; k < TILE_CELLS; k++) {
      const i = start + k, o = offset + k * 4;
      surface[o] = this.height[i]! + this.water[i]! + this.bulge[i]!;
      surface[o + 1] = this.green[i]!;
      surface[o + 2] = this.ice[i]!;
      surface[o + 3] = this.wet[i]!;
      touch[o] = this.printU[i]!;
      touch[o + 1] = this.printV[i]!;
      touch[o + 2] = this.print[i]!;
      touch[o + 3] = Math.min(1, this.rain[i]! + this.damp[i]!);
      matter[o] = this.water[i]!;
      matter[o + 1] = this.warm[i]!;
      matter[o + 2] = this.glow[i]!;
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

  /** Fingerprint of the true state, for determinism tests. */
  checksum(): number {
    let h = 0x811c9dc5;
    for (const f of this.truth) for (const w of new Uint32Array(f.buffer)) h = Math.imul(h ^ w, 0x01000193);
    return (h ^ FACES) >>> 0;
  }
}
