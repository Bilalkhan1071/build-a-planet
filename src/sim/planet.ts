import { HALF_PI, clamp, mix, smoothstep } from './dmath';
import { FACES, Grid, TILE, TILE_CELLS } from './grid';
import { Animals } from './animals';
import { Rivers, type Land } from './rivers';
import { addWater, type Water } from './water';
import { createNoise, fbm, ridged, type Noise3 } from './noise';
import { Climate, DEFAULTS, type Globals } from './climate';
import { Fire } from './fire';
import { greenTarget, iceTarget, tempAt } from './life';

export const GRID_N = 256;
export const MAX_HEIGHT = 0.21;
export const MIN_HEIGHT = -0.1;

export type Tool = 'raise' | 'carve' | 'smooth' | 'water' | 'heat' | 'cool' | 'volcano' | 'meteor' | 'smash';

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
export interface Stroke { tool: Tool | 'dials' | 'time'; dabs: Dab[]; globals?: Globals }

/** Inside a 'time' stroke, a dab with no size stands for one age passing. The rest are Grog's smashes. */
const AGE: Dab = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, radius: 0, strength: 0, print: false };

interface Memory { stroke: Stroke; tiles: Map<number, Float32Array>; globals: Globals | null }
/** Cosmetic state at the start of a stroke, needed only if it turns out to be a tap. */
interface Glance { lava: Map<number, Float32Array>; vents: { cell: number; left: number }[] }
const UNDO_LIMIT = 80;
/** Also bounded by memory: 4 KB a tile, so about 60 MB. */
const UNDO_TILES = 15000;

/**
 * Authoritative planet state. Heights are in planet radii, with sea level at 0.
 * The truth is `height`, `water`, `damp`, `warm` and the dials, changed only by
 * strokes. Climate is worked out from the truth.
 * The rest is cosmetic: it eases towards the truth and never feeds back into it.
 */
export class Planet {
  readonly grid: Grid;
  readonly height: Float32Array;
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
  /** River size as shown, and as last worked out. */
  readonly river: Float32Array;
  readonly riverGoal: Float32Array;
  /** Molten rock, 1 = fresh. */
  readonly lava: Float32Array;
  readonly rivers: Rivers;
  readonly animals: Animals;
  totalRunoff = 1;
  /** Places still smoking, and for how many more seconds. */
  readonly vents: { cell: number; left: number }[] = [];
  readonly climate = new Climate();
  readonly fire: Fire;
  globals: Globals = { ...DEFAULTS };
  /** For each cell: its climate cell, two climate neighbors, and how much each counts. */
  private readonly blendAt: Int32Array;
  private readonly blend: Float32Array;
  private solving: Generator<undefined, void> | null = null;
  private stale = true;
  private readonly knownTemp: Float32Array;
  private readonly knownRain: Float32Array;
  private clock = 0;
  private readonly since: Float64Array;
  private cursor = 0;
  /** Set when a pour first makes a proper lake. */
  lakeSize = 0;
  private readonly noise: Noise3;
  private done: Memory[] = [];
  private undone: Memory[] = [];
  /** Strokes too old to undo, kept because they are still part of the planet. */
  private readonly kept: Stroke[] = [];
  private open: Memory | null = null;
  private glance: Glance = { lava: new Map(), vents: [] };
  private readonly basin: Water;

  constructor(readonly seed: number, n = GRID_N) {
    const g = (this.grid = new Grid(n));
    const make = () => new Float32Array(g.cells);
    this.height = make(); this.rough = make(); this.green = make(); this.ice = make();
    this.water = make(); this.damp = make(); this.warm = make(); this.glow = make();
    this.river = make(); this.riverGoal = make(); this.lava = make(); this.rivers = new Rivers(g.cells);
    this.bulge = make(); this.wet = make(); this.printU = make(); this.printV = make(); this.print = make();
    this.active = new Uint8Array(g.tiles);
    this.noise = createNoise(seed);
    this.basin = { grid: g, height: this.height, water: this.water, sea: 0, touch: (cell) => { this.remember(Math.floor(cell / TILE_CELLS)); }, trace: (c) => { this.river[c] = Math.max(this.river[c]!, 0.5); this.wake(Math.floor(c / TILE_CELLS)); }, seen: new Uint32Array(g.cells), stamp: 0 };
    this.since = new Float64Array(g.tiles);
    this.blendAt = new Int32Array(g.cells * 3);
    this.blend = new Float32Array(g.cells * 2);
    this.linkClimate();
    this.knownTemp = new Float32Array(this.climate.temp.length);
    this.knownRain = new Float32Array(this.climate.rain.length);
    this.fire = new Fire({
      grid: g, green: this.green,
      rainAt: (c) => this.rainOf(c),
      windAt: (c, out) => { const w = this.climate.wind, o = this.blendAt[c * 3]! * 3; out[0] = w[o]!; out[1] = w[o + 1]!; out[2] = w[o + 2]!; },
      touch: (c) => { this.wake(Math.floor(c / TILE_CELLS)); },
    });
    this.animals = new Animals({
      grid: g, green: this.green, flame: this.fire.flame, river: this.river, water: this.water, ice: this.ice, lava: this.lava,
      above: (c) => this.above(c), tempOf: (c) => this.tempOf(c),
      eat: (c, bite) => { this.green[c] = Math.max(0, this.green[c]! - bite); this.wake(Math.floor(c / TILE_CELLS)); },
    }, seed);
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
    }
    this.solveClimate();
    this.river.set(this.riverGoal);
    for (let i = 0; i < grid.cells; i++) { this.green[i] = this.targetGreen(i); this.ice[i] = this.targetIce(i); }
    this.active.fill(0);
  }

  private linkClimate(): void {
    const { grid, climate } = this, ratio = grid.n / climate.grid.n, nb = climate.grid.neighbors;
    for (let tile = 0; tile < grid.tiles; tile++) {
      const { tx, ty } = grid.tileOrigin(tile);
      for (let k = 0; k < TILE_CELLS; k++) {
        const i = tile * TILE_CELLS + k;
        const fx = ((tx + (k % TILE)) % ratio + 0.5) / ratio - 0.5, fy = ((ty + Math.floor(k / TILE)) % ratio + 0.5) / ratio - 0.5;
        const c = climate.grid.cellAt(grid.dir[i * 3]!, grid.dir[i * 3 + 1]!, grid.dir[i * 3 + 2]!);
        this.blendAt[i * 3] = c;
        this.blendAt[i * 3 + 1] = nb[c * 4 + (fx < 0 ? 0 : 1)]!;
        this.blendAt[i * 3 + 2] = nb[c * 4 + (fy < 0 ? 2 : 3)]!;
        this.blend[i * 2] = Math.abs(fx); this.blend[i * 2 + 1] = Math.abs(fy);
      }
    }
  }

  climateCell(i: number): number { return this.blendAt[i * 3]!; }

  private fromClimate(f: Float32Array, i: number): number {
    const a = this.blend[i * 2]!, b = this.blend[i * 2 + 1]!;
    return f[this.blendAt[i * 3]!]! * (1 - a - b) + f[this.blendAt[i * 3 + 1]!]! * a + f[this.blendAt[i * 3 + 2]!]! * b;
  }

  /** Height above today's sea. */
  above(i: number): number { return this.height[i]! - this.globals.sea; }
  tempOf(i: number): number { return tempAt(this.fromClimate(this.climate.temp, i), this.above(i) + this.water[i]!, this.warm[i]!); }
  rainOf(i: number): number { return clamp(this.fromClimate(this.climate.rain, i) + this.damp[i]!, 0, 1); }

  private gatherClimate(): void {
    const { climate, grid } = this, per = grid.cells / climate.grid.cells;
    climate.height.fill(0); climate.open.fill(0); climate.warm.fill(0);
    for (let i = 0; i < grid.cells; i++) {
      const c = this.blendAt[i * 3]!, h = this.above(i);
      climate.height[c]! += h / per;
      climate.warm[c]! += this.warm[i]! / per;
      if (h < 0 || this.water[i]! > 0) climate.open[c]! += 1 / per;
    }
  }

  get climatePending(): boolean { return this.stale || this.solving !== null; }

  /** Work on the climate until `enough` says stop. Returns true when a new climate is ready. */
  thinkClimate(enough: () => boolean): boolean {
    if (!this.solving) {
      if (!this.stale) return false;
      this.stale = false;
      this.gatherClimate();
      this.solving = this.workOut();
    }
    while (!enough()) {
      if (!this.solving.next().done) continue;
      this.solving = null;
      this.wakeChanged();
      return true;
    }
    return false;
  }

  private get land(): Land {
    return { grid: this.grid, height: this.height, water: this.water, sea: this.globals.sea,
      runoff: (c) => { const r = this.rainOf(c); return r * r * smoothstep(-9, 1, this.tempOf(c)); } };
  }

  /** Climate first, then the rivers its rain makes. */
  private *workOut(): Generator<undefined, void> {
    yield* this.climate.solve({ ...this.globals });
    yield* this.rivers.solve(this.land);
    const { rivers, riverGoal, grid } = this, nb = grid.neighbors, next = new Float32Array(grid.cells);
    let sum = 0;
    for (let i = 0; i < rivers.count; i++) {
      const c = rivers.order[i]!;
      if (rivers.to[c]! >= 0 && this.above(rivers.to[c]!) < 0) sum += rivers.flow[c]!;
      if (this.water[c]! > 0) continue;
      const size = Rivers.size(rivers.flow[c]!);
      next[c] = Math.max(next[c]!, size);
      if (size > 0.55) for (let k = 0; k < 4; k++) { const o = nb[c * 4 + k]!; if (this.above(o) > 0) next[o] = Math.max(next[o]!, (size - 0.45) * 1.1); } // big rivers are wide
    }
    this.totalRunoff = Math.max(1, sum);
    yield;
    for (let t = 0; t < grid.tiles; t++) {
      let moved = false;
      for (let i = t * TILE_CELLS; i < (t + 1) * TILE_CELLS; i++) if (Math.abs(next[i]! - riverGoal[i]!) > 0.03) { moved = true; break; }
      if (moved) this.wake(t);
    }
    riverGoal.set(next);
  }

  /** River water within a step of this cell. */
  riverNear(i: number): number {
    const nb = this.grid.neighbors, g = this.riverGoal;
    return Math.max(g[i]!, g[nb[i * 4]!]!, g[nb[i * 4 + 1]!]!, g[nb[i * 4 + 2]!]!, g[nb[i * 4 + 3]!]!);
  }

  /** True while someone's stroke is in progress. Time politely waits. */
  get busy(): boolean { return this.open !== null && this.open.stroke.tool !== 'time'; }

  /**
   * Let an age of wind and water pass. Uses the finished climate and rivers, so
   * the same number of ages always wears a planet the same way.
   */
  age(): void {
    if (this.climatePending) this.solveClimate();
    if (this.open?.stroke.tool !== 'time') this.begin('time');
    this.open!.stroke.dabs.push(AGE);
    const lakes: number[] = [];
    this.rivers.wear(this.land, (c, dh) => {
      this.remember(Math.floor(c / TILE_CELLS));
      this.height[c] = clamp(this.height[c]! + dh, MIN_HEIGHT, MAX_HEIGHT);
      if (this.nearWater(c)) lakes.push(c);
    });
    if (lakes.length) this.relevel(lakes, 1);
  }

  /** Grog hits the ground. Shares the quiet background stroke with time, so one undo mends it all. */
  stomp(x: number, y: number, z: number): Dab {
    if (this.open?.stroke.tool !== 'time') this.begin('time');
    const dab: Dab = { x, y, z, tx: 0, ty: 0, tz: 0, radius: 0.052, strength: 1, print: false };
    this.open!.stroke.dabs.push(dab);
    this.chip(dab, this.open!.stroke.dabs.length);
    return dab;
  }

  solveClimate(): void { do this.thinkClimate(() => false); while (this.climatePending); }

  /** Only land whose climate really changed needs to settle again. */
  private wakeChanged(): void {
    const { climate, grid } = this;
    const moved = climate.temp.map((t, c) => (Math.abs(t - this.knownTemp[c]!) > 0.3 || Math.abs(climate.rain[c]! - this.knownRain[c]!) > 0.006 ? 1 : 0));
    for (let c = 0; c < moved.length; c++) if (moved[c]) { this.knownTemp[c] = climate.temp[c]!; this.knownRain[c] = climate.rain[c]!; }
    for (let tile = 0; tile < grid.tiles; tile++) {
      for (let k = 0; k < TILE_CELLS; k += 1) if (moved[this.blendAt[(tile * TILE_CELLS + k) * 3]!]) { this.wake(tile); break; }
    }
  }

  private wake(tile: number): void {
    if (this.active[tile]) return;
    this.active[tile] = 1;
    this.since[tile] = this.clock;
  }

  private targetGreen(i: number): number {
    if (this.water[i]! > 0 || this.above(i) <= 0.0015) return 0;
    return greenTarget(this.tempOf(i) + this.rough[i]! * 5, this.rainOf(i) + this.rough[i]! * 0.12 + this.riverNear(i) * 0.24) * (1 - this.fire.ash[i]!) * (1 - Math.min(1, this.lava[i]! * 2));
  }

  private targetIce(i: number): number { return iceTarget(this.tempOf(i), this.rough[i]!); }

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
    this.wake(tile);
    this.stale = true;
    if (!this.open || this.open.tiles.has(tile)) return;
    this.open.tiles.set(tile, this.copyTile(tile));
    this.glance.lava.set(tile, this.lava.slice(tile * TILE_CELLS, (tile + 1) * TILE_CELLS));
  }

  private copyTile(tile: number): Float32Array {
    const at = tile * TILE_CELLS, out = new Float32Array(TILE_CELLS * 4);
    this.truth.forEach((f, k) => { out.set(f.subarray(at, at + TILE_CELLS), k * TILE_CELLS); });
    return out;
  }

  /** Rock thrown into orbit so far. Around 0.25 a ring starts to show; 1 is a full one. */
  get ring(): number {
    let sum = 0;
    for (const s of this.strokes) if (s.tool === 'meteor' || s.tool === 'smash') for (const d of s.dabs) sum += (d.radius / 0.105) ** 2 * (s.tool === 'meteor' ? 0.09 : 0.045);
    return Math.min(1.2, sum);
  }

  private get truth(): Float32Array[] { return [this.height, this.water, this.damp, this.warm]; }

  get canUndo(): boolean { return this.done.length > 0 || this.open !== null; }
  get canRedo(): boolean { return this.undone.length > 0; }
  /** Every stroke still standing, in order. With the seed, this is the whole planet. */
  get strokes(): Stroke[] { return [...this.kept, ...this.done.map((m) => m.stroke)]; }

  begin(tool: Tool | 'dials' | 'time'): void {
    this.end();
    this.open = { stroke: { tool, dabs: [] }, tiles: new Map(), globals: null };
    this.glance = { lava: new Map(), vents: this.vents.map((v) => ({ ...v })) };
  }

  /** Turn the dials. Counts as part of the current stroke, so one drag is one undo. */
  setGlobals(g: Globals): void {
    if (this.open) {
      this.open.globals ??= { ...this.globals };
      this.open.stroke.globals = { ...g };
    }
    this.useGlobals(g);
  }

  private useGlobals(g: Globals): void {
    const seaMoved = g.sea !== this.globals.sea;
    this.globals = { ...g };
    this.basin.sea = g.sea;
    this.stale = true;
    if (seaMoved) for (let t = 0; t < this.grid.tiles; t++) this.wake(t);
  }

  end(): void {
    if (this.open && (this.open.tiles.size || this.open.globals)) {
      this.done.push(this.open);
      let tiles = this.done.reduce((n, m) => n + m.tiles.size, 0);
      while (this.done.length > 1 && (this.done.length > UNDO_LIMIT || tiles > UNDO_TILES)) { const old = this.done.shift()!; tiles -= old.tiles.size; this.kept.push(old.stroke); }
      this.undone = [];
    }
    this.open = null;
  }

  /** Drop the stroke in progress as if it never happened, keeping redo intact. Used when a press turns out to be a tap. */
  cancel(): void {
    const m = this.open;
    if (!m) return;
    this.open = null;
    this.restore(m);
    // Fires, lava and smoke that were already there carry on.
    for (const [tile, lava] of this.glance.lava) this.lava.set(lava, tile * TILE_CELLS);
    this.vents.splice(0, this.vents.length, ...this.glance.vents);
  }

  undo(): boolean { this.end(); return this.swap(this.done, this.undone); }
  redo(): boolean { this.end(); return this.swap(this.undone, this.done); }

  private swap(from: Memory[], to: Memory[]): boolean {
    const m = from.pop();
    if (!m) return false;
    this.fire.clear();
    this.restore(m);
    for (const tile of m.tiles.keys()) this.lava.fill(0, tile * TILE_CELLS, (tile + 1) * TILE_CELLS);
    for (let v = this.vents.length - 1; v >= 0; v--) if (m.tiles.has(Math.floor(this.vents[v]!.cell / TILE_CELLS))) this.vents.splice(v, 1);
    to.push(m);
    return true;
  }

  /** Trade places with a remembered state. */
  private restore(m: Memory): void {
    const { height, water, bulge } = this;
    this.stale = true;
    if (m.globals) { const now = { ...this.globals }; this.useGlobals(m.globals); m.globals = now; }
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
      this.wake(tile);
    }
  }

  /** Replay strokes from a log. */
  replay(strokes: Stroke[]): void {
    for (const s of strokes) { this.begin(s.tool); if (s.globals) this.setGlobals(s.globals); for (const d of s.dabs) { if (s.tool !== 'time') this.apply(d); else if (d.radius === 0) this.age(); else this.stomp(d.x, d.y, d.z); } this.end(); }
  }

  /** Use the current stroke's tool once. */
  apply(dab: Dab): void {
    if (!this.open) return;
    const { tool, dabs } = this.open.stroke;
    dabs.push(dab);
    if (tool === 'smooth') this.smooth(dab);
    else if (tool === 'raise' || tool === 'carve') this.shape(dab, tool === 'raise');
    else if (tool === 'volcano') this.erupt(dab, dabs.length);
    else if (tool === 'meteor') this.strike(dab);
    else if (tool === 'smash') this.chip(dab, dabs.length);
    else if (tool !== 'dials' && tool !== 'time') this.weather(dab, tool);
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
        const give = this.above(i) < 0 ? 1.9 : 0.5 + 2.3 * crest * crest * crest;
        dh = dab.strength * fall * give * (1 - clamp(h / MAX_HEIGHT, 0, 1));
      } else {
        dh = -dab.strength * fall * (this.above(i) > 0 ? 1 + h * 9 : 0.8) * (1 - clamp(h / MIN_HEIGHT, 0, 1));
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

  /** Repeatable pick from 0 to 1. */
  private pick(a: number, b: number): number {
    let h = Math.imul(a + 0x9e37, 0x85ebca6b) ^ Math.imul(b + this.seed, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  }

  /** Grow a cone with a crater on top, and send lava down its sides. */
  private erupt(dab: Dab, turn: number): void {
    const lake: number[] = [], wide = { ...dab, radius: dab.radius * 1.25 };
    this.brush(wide, (i, fall) => {
      const d = 1 - Math.sqrt(fall); // 0 in the middle, 1 at the rim (squared distance)
      const x = Math.sqrt(d), cone = Math.max(0, 1 - x), mouth = x < 0.13 ? 0.35 : 1;
      const h = this.height[i]!, up = this.above(i);
      // Steep sides, a set height for its width, and warm ground all over.
      const peak = (dab.radius * 1.15 + 0.055) * cone * mouth, room = up < 0 ? 1.6 : clamp((peak - up) / (dab.radius * 0.5), 0, 1);
      const dh = dab.strength * 1.9 * Math.min(1, cone * 1.5) * mouth * room * (1 - clamp(h / MAX_HEIGHT, 0, 1));
      this.warm[i] = Math.max(this.warm[i]!, Math.min(0.42, this.warm[i]! + 0.012 * Math.min(1, cone * 2)));
      this.height[i] = h + dh;
      this.wet[i] = Math.max(0, this.wet[i]! - 0.05);
      this.green[i] = this.green[i]! * (1 - cone * 0.1);
      this.ice[i] = this.ice[i]! * (1 - cone * 0.12);
      if (cone > 0.1) this.fire.ash[i] = Math.min(1, this.fire.ash[i]! + 0.06); // cinders
      if (x < 0.15) { this.lava[i] = 1; this.fire.douse(i); }
      if (this.nearWater(i)) lake.push(i);
    });
    const { grid } = this, nb = grid.neighbors;
    for (let s = 0; s < 2; s++) {
      let at = grid.cellAt(dab.x, dab.y, dab.z), left = 0.011;
      // Climb out of the crater in a direction that drifts slowly, so flows form tongues.
      const way = Math.floor(this.pick(Math.floor(turn / 26), s) * 4), hops = Math.round(dab.radius * 0.24 / (HALF_PI / grid.n));
      for (let k = 0; k < hops; k++) at = nb[at * 4 + way]!;
      for (let k = 0; k < 150 && left > 0; k++) {
        this.remember(Math.floor(at / TILE_CELLS));
        const under = this.above(at) < 0, add = Math.min(left, under ? 0.0016 : 0.00035);
        this.height[at] = Math.min(MAX_HEIGHT, this.height[at]! + add);
        left -= add;
        this.lava[at] = 1;
        for (let e = 0; e < 4; e++) { const o = nb[at * 4 + e]!; this.remember(Math.floor(o / TILE_CELLS)); this.lava[o] = Math.max(this.lava[o]!, 0.75); this.fire.light(o); }
        if (this.nearWater(at)) lake.push(at);
        let best = at, low = this.height[at]!;
        for (let e = 0; e < 4; e++) { const o = nb[at * 4 + e]!, h = this.height[o]! + this.pick(o, turn * 151 + k) * 0.0022; if (h < low) { low = h; best = o; } }
        if (best === at) { this.height[at] = Math.min(MAX_HEIGHT, this.height[at]! + Math.min(left, 0.002)); break; }
        at = best;
      }
    }
    this.smoke(grid.cellAt(dab.x, dab.y, dab.z), 14);
    if (lake.length) this.relevel(lake, 0.99);
  }

  private smoke(cell: number, seconds: number): void {
    const old = this.vents.find((v) => v.cell === cell || this.climateCell(v.cell) === this.climateCell(cell));
    if (old) old.left = Math.max(old.left, seconds); else if (this.vents.length < 24) this.vents.push({ cell, left: seconds });
  }

  /** A crater: a bowl, a raised rim, and a lot of heat. */
  private strike(dab: Dab): void {
    const lake: number[] = [], deep = dab.radius * 0.55, wide = { ...dab, radius: dab.radius * 1.75 };
    this.brush(wide, (i, fall) => {
      const x = Math.sqrt(1 - Math.sqrt(fall)) * 1.75 + this.rough[i]! * 0.12;
      const bowl = x < 0.8 ? -(1 - (x / 0.8) * (x / 0.8)) : 0, rim = 0.34 * smoothstep(0.55, 0.85, x) * (1 - smoothstep(0.9, 1.6, x));
      this.height[i] = clamp(this.height[i]! + deep * (bowl + rim), MIN_HEIGHT, MAX_HEIGHT);
      this.lava[i] = Math.max(this.lava[i]!, 1 - smoothstep(0.3, 0.75, x));
      this.glow[i] = Math.max(this.glow[i]!, 1 - smoothstep(0.6, 1.2, x));
      this.warm[i] = Math.min(0.8, this.warm[i]! + 0.16 * (1 - smoothstep(0.2, 1, x)));
      this.fire.ash[i] = Math.max(this.fire.ash[i]!, 1 - smoothstep(0.9, 1.5, x));
      if (x > 0.9) this.fire.light(i); else this.green[i] = 0;
      this.ice[i] = this.ice[i]! * smoothstep(0.8, 1.6, x);
      if (this.nearWater(i)) lake.push(i);
    });
    this.smoke(this.grid.cellAt(dab.x, dab.y, dab.z), 9);
    if (lake.length) this.relevel(lake, 0.8);
  }

  /** Knock a rough-edged chunk out of the crust. */
  private chip(dab: Dab, turn: number): void {
    const { dir } = this.grid, lake: number[] = [];
    this.brush(dab, (i, fall) => {
      const n = this.noise(dir[i * 3]! * 19 + turn * 3.7, dir[i * 3 + 1]! * 19, dir[i * 3 + 2]! * 19);
      if (fall + n * 0.35 < 0.24) return;
      const cut = dab.radius * (0.13 + 0.1 * n + 0.07 * fall);
      this.height[i] = clamp(this.height[i]! - cut, MIN_HEIGHT, MAX_HEIGHT);
      this.wet[i] = 0; this.print[i] = 0;
      this.green[i] = this.green[i]! * 0.15; this.ice[i] = this.ice[i]! * 0.2;
      this.glow[i] = Math.max(this.glow[i]!, 0.42 * fall);
      if (this.nearWater(i)) lake.push(i);
    });
    if (lake.length) this.relevel(lake, 0.9);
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
        this.fire.douse(i);
      } else if (tool === 'heat') {
        this.warm[i] = Math.min(0.8, this.warm[i]! + fall * push);
        this.damp[i] = this.damp[i]! * (1 - fall * 0.01);
        this.glow[i] = Math.min(1, this.glow[i]! + fall * 0.05);
        this.wet[i] = this.wet[i]! * (1 - fall * 0.1);
        if (this.glow[i]! > 0.45) this.fire.light(i);
        if (fall > 0.2 && this.water[i]! > 0) lake.push(i);
      } else {
        this.warm[i] = Math.max(-1.2, this.warm[i]! - fall * push);
        this.glow[i] = this.glow[i]! * (1 - fall * 0.2);
        this.fire.douse(i);
      }
    });
    // Water runs downhill from the middle of the brush and fills whatever hollow it finds.
    if (tool === 'water') this.lakeSize = Math.max(this.lakeSize, addWater(this.basin, this.grid.cellAt(dab.x, dab.y, dab.z), count * dab.strength * 0.6));
    if (lake.length) this.relevel(lake, 0.985); // boiling off
  }

  /**
   * Let fresh clay sag, dry and re-green. Returns the tiles that changed. At most
   * `most` tiles are handled per call, taking turns, so a planet-wide change
   * never causes a hitch.
   */
  settle(step: number, most = Infinity): number[] {
    const changed: number[] = [];
    this.clock += step;
    for (let v = this.vents.length - 1; v >= 0; v--) if ((this.vents[v]!.left -= step) <= 0) this.vents.splice(v, 1);
    for (let k = 0; k < this.grid.tiles && changed.length < most; k++) {
      const tile = this.cursor;
      this.cursor = (tile + 1) % this.grid.tiles;
      if (!this.active[tile]) continue;
      changed.push(tile);
      const dt = Math.min(this.clock - this.since[tile]!, 0.3);
      this.since[tile] = this.clock;
      const sag = Math.max(0, 1 - dt * 3.2);
      let busy = false;
      const end = (tile + 1) * TILE_CELLS;
      for (let i = tile * TILE_CELLS; i < end; i++) {
        const b = this.bulge[i]! * sag;
        this.bulge[i] = Math.abs(b) < 1e-5 ? 0 : b;
        const w = Math.max(0, this.wet[i]! - dt * 0.17);
        this.wet[i] = w;
        const e = Math.max(0, this.glow[i]! - dt * 0.22);
        this.glow[i] = e;
        // Lava cools slowly on land and at once in the sea.
        const l = Math.max(0, this.lava[i]! - dt * (this.above(i) < 0 ? 0.6 : 0.085));
        this.lava[i] = l;
        const rv = this.river[i]!, rg = this.riverGoal[i]!, r2 = Math.abs(rg - rv) < 0.01 ? rg : rv + (rg - rv) * Math.min(1, dt * 2.4);
        this.river[i] = r2;
        const dry = 1 - smoothstep(0.1, 0.65, w);

        // Ash fades and feeds what grows next.
        const a = this.fire.flame[i]! > 0 ? this.fire.ash[i]! : Math.max(0, this.fire.ash[i]! - dt * 0.055);
        this.fire.ash[i] = a;

        const tg = this.targetGreen(i), g = this.green[i]!;
        // Spreads fastest from edges that are already green, so growth creeps inward.
        const pace = (0.05 + g * 1.5) * dry * (0.7 + clamp(this.rough[i]! + 0.3, 0, 1)) * (1 + a);
        const g2 = g < tg ? Math.min(tg, g + pace * dt) : Math.max(tg, g - dt * 1.2);
        this.green[i] = g2;

        const ti = this.targetIce(i), c = this.ice[i]!;
        const c2 = mix(c, ti, Math.min(1, dt * 2.2 * (0.35 + 0.65 * dry)));
        const frozen = Math.abs(c2 - ti) < 0.004 ? ti : c2;
        this.ice[i] = frozen;

        // Rain and roots soften fingerprints.
        const p = Math.max(0, this.print[i]! - dt * (0.012 + 0.05 * this.rainOf(i) + 0.06 * g2));
        this.print[i] = p;

        if (Math.abs(b) >= 1e-5 || w > 0 || e > 0 || a > 0 || l > 0 || r2 !== rg || p > 0 || g2 !== tg || frozen !== ti) busy = true;
      }
      if (!busy) this.active[tile] = 0;
    }
    return changed;
  }

  /** RGBA layers for the renderer: [surface height, green, ice, wet], [printU, printV, print, ash], [water, warm, glow, flame], [river, lava, -, -]. */
  writeTile(tile: number, surface: Float32Array, touch: Float32Array, matter: Float32Array, flow: Float32Array, offset: number): void {
    const start = tile * TILE_CELLS;
    for (let k = 0; k < TILE_CELLS; k++) {
      const i = start + k, o = offset + k * 4;
      surface[o] = this.height[i]! + this.water[i]! + this.bulge[i]! - this.river[i]! * 0.0022 + (this.above(i) > 0 ? this.ice[i]! * 0.004 : 0);
      surface[o + 1] = this.green[i]!;
      surface[o + 2] = this.ice[i]!;
      surface[o + 3] = this.wet[i]!;
      touch[o] = this.printU[i]!;
      touch[o + 1] = this.printV[i]!;
      touch[o + 2] = this.print[i]!;
      touch[o + 3] = this.fire.ash[i]!;
      matter[o + 3] = this.fire.flame[i]!;
      flow[o] = this.river[i]!;
      flow[o + 1] = this.lava[i]!;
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
    for (const w of new Uint32Array(new Float64Array(Object.values(this.globals)).buffer)) h = Math.imul(h ^ w, 0x01000193);
    return (h ^ FACES) >>> 0;
  }
}
