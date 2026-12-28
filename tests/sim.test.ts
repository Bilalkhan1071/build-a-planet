import { describe, expect, it } from 'vitest';
import { dasin, datan, dsin, dtan } from '../src/sim/dmath';
import { CLIMATE_N, Climate, DEFAULTS } from '../src/sim/climate';
import { BIG } from '../src/sim/fire';
import { biomeAt } from '../src/sim/life';
import { Grid, TILE_CELLS } from '../src/sim/grid';
import { fromHalf, toHalf } from '../src/sim/half';
import { MAX_HEIGHT, MIN_HEIGHT, Planet, type Dab, type Tool } from '../src/sim/planet';

const N = 64;
const dab = (o: Partial<Dab> = {}): Dab =>
  ({ x: 0, y: 0, z: 1, tx: 0, ty: 1, tz: 0, radius: 0.15, strength: 0.002, print: true, ...o });
const use = (p: Planet, tool: Tool, times: number, o: Partial<Dab> = {}) => {
  p.begin(tool);
  for (let i = 0; i < times; i++) p.apply(dab(o));
  p.end();
};
/** A direction in the middle of dry land, away from the coast. */
const inland = (p: Planet) => {
  let best = 0, low = -1;
  for (let i = 0; i < p.grid.cells; i += 7) {
    let m = 1;
    for (let j = 0; j < p.grid.cells; j += 11) {
      const d = Math.hypot(...[0, 1, 2].map((k) => p.grid.dir[i * 3 + k]! - p.grid.dir[j * 3 + k]!));
      if (d < 0.22) m = Math.min(m, p.height[j]!);
    }
    if (m > low) { low = m; best = i; }
  }
  const [x, y, z] = [...p.grid.dir.subarray(best * 3, best * 3 + 3)];
  return { x: x!, y: y!, z: z!, tx: 0, ty: 0, tz: 0 };
};
const total = (f: Float32Array) => f.reduce((a, b) => a + b, 0);
const settle = (p: Planet, seconds: number) => { p.solveClimate(); for (let t = 0; t < seconds; t += 0.05) p.settle(0.05); };

describe('grid', () => {
  const g = new Grid(N);
  it('uses unit directions that cover the ball evenly', () => {
    const sum = [0, 0, 0];
    for (let i = 0; i < g.cells; i++) {
      const [x, y, z] = [g.dir[i * 3]!, g.dir[i * 3 + 1]!, g.dir[i * 3 + 2]!];
      expect(Math.abs(Math.hypot(x, y, z) - 1)).toBeLessThan(1e-6);
      sum[0]! += x; sum[1]! += y; sum[2]! += z;
    }
    for (const s of sum) expect(Math.abs(s / g.cells)).toBeLessThan(1e-4);
  });
  it('links neighbors both ways, even across cube edges', () => {
    const nb = g.neighbors;
    for (let c = 0; c < g.cells; c++) for (let k = 0; k < 4; k++) {
      const o = nb[c * 4 + k]!;
      expect([0, 1, 2, 3].some((j) => nb[o * 4 + j] === c)).toBe(true);
    }
  });
  it('finds the cell for a direction', () => {
    for (let c = 0; c < g.cells; c += 13) expect(g.cellAt(g.dir[c * 3]!, g.dir[c * 3 + 1]!, g.dir[c * 3 + 2]!)).toBe(c);
  });
  it('has no pinched cells, including at the poles', () => {
    let lo = Infinity, hi = 0;
    for (let c = 0; c < g.cells; c++) {
      if (c % 16 === 15) continue; // neighbor lives in the next tile
      const d = Math.hypot(...[0, 1, 2].map((k) => g.dir[c * 3 + k]! - g.dir[c * 3 + 3 + k]!));
      lo = Math.min(lo, d); hi = Math.max(hi, d);
    }
    expect(hi / lo).toBeLessThan(1.5);
  });
});

describe('exact maths', () => {
  it('matches tan closely', () => {
    for (let x = -0.785; x < 0.785; x += 0.01) expect(Math.abs(dtan(x) - Math.tan(x))).toBeLessThan(1e-9);
  });
  it('matches sin and asin', () => {
    for (let x = -9; x < 9; x += 0.03) expect(Math.abs(dsin(x) - Math.sin(x))).toBeLessThan(1e-7);
    for (let y = -1; y <= 1; y += 0.01) expect(Math.abs(dasin(y) - Math.asin(y))).toBeLessThan(1e-6);
  });
  it('inverts tan', () => {
    for (let x = -0.785; x < 0.785; x += 0.01) expect(Math.abs(datan(dtan(x)) - x)).toBeLessThan(1e-9);
  });
  it('round-trips half floats', () => {
    for (const v of [0, 1, -0.085, 0.21, 0.0031, -1]) expect(Math.abs(fromHalf(toHalf(v)) - v)).toBeLessThan(1.3e-4);
  });
});

describe('planet', () => {
  it('is identical for the same seed and edits, however fast time ran', () => {
    const a = new Planet(5, N), b = new Planet(5, N);
    for (let i = 0; i < 20; i++) {
      const tool = (['raise', 'carve', 'smooth', 'water', 'heat', 'cool'] as const)[i % 6]!;
      use(a, tool, 5, { strength: 0.001 + i * 1e-4 }); a.settle(0.016);
      use(b, tool, 5, { strength: 0.001 + i * 1e-4 });
    }
    b.settle(3);
    expect(a.checksum()).toBe(b.checksum());
    expect(new Planet(6, N).checksum()).not.toBe(new Planet(5, N).checksum());
  });
  it('has sea, land, green and ice', () => {
    const p = new Planet(5, N);
    const share = (f: (i: number) => boolean) => Array.from({ length: p.grid.cells }, (_, i) => i).filter(f).length / p.grid.cells;
    const land = share((i) => p.height[i]! > 0);
    expect(land).toBeGreaterThan(0.2); expect(land).toBeLessThan(0.7);
    expect(share((i) => p.green[i]! > 0.5)).toBeGreaterThan(0.05);
    expect(share((i) => p.ice[i]! > 0.5)).toBeGreaterThan(0.02);
  });
  it('raises clay only under the finger, and never past the limit', () => {
    const p = new Planet(5, N), before = p.height.slice();
    use(p, 'raise', 600);
    for (let i = 0; i < p.grid.cells; i++) {
      const far = Math.hypot(p.grid.dir[i * 3]!, p.grid.dir[i * 3 + 1]!, p.grid.dir[i * 3 + 2]! - 1) > 0.151;
      if (far) expect(p.height[i]).toBe(before[i]);
      else expect(p.height[i]).toBeGreaterThanOrEqual(before[i]!);
      expect(p.height[i]).toBeLessThanOrEqual(MAX_HEIGHT);
    }
  });
  it('dries out, regrows and then goes to sleep', () => {
    const p = new Planet(5, N);
    use(p, 'raise', 10);
    expect(Math.max(...p.wet)).toBeGreaterThan(0.5);
    settle(p, 240);
    expect(p.active.some((a) => a)).toBe(false);
    expect(Math.max(...p.wet)).toBe(0);
    expect(p.active.length * TILE_CELLS).toBe(p.grid.cells);
  });
});

describe('tools', () => {
  it('carves down to a floor', () => {
    const p = new Planet(5, N), before = p.height.slice();
    use(p, 'carve', 900);
    expect(total(p.height)).toBeLessThan(total(before));
    expect(Math.min(...p.height)).toBeGreaterThanOrEqual(MIN_HEIGHT - 1e-6);
  });
  it('smooths bumps without inventing much clay', () => {
    const p = new Planet(5, N), at = inland(p);
    use(p, 'raise', 60, at);
    const rough = () => { let s = 0; const nb = p.grid.neighbors; for (let i = 0; i < p.grid.cells; i++) for (let k = 0; k < 4; k++) s += Math.abs(p.height[i]! - p.height[nb[i * 4 + k]!]!); return s; };
    const r0 = rough(), t0 = total(p.height);
    use(p, 'smooth', 60, at);
    expect(rough()).toBeLessThan(r0);
    expect(Math.abs(total(p.height) - t0)).toBeLessThan(Math.abs(t0) * 0.05 + 1);
  });
  it('fills a hollow with a level lake that drains when its side is cut', () => {
    const p = new Planet(5, N), at = inland(p);
    use(p, 'raise', 40, { ...at, radius: 0.3 });
    use(p, 'carve', 25, { ...at, radius: 0.12 });
    use(p, 'water', 60, { ...at, radius: 0.1 });
    const c = p.grid.cellAt(at.x, at.y, at.z);
    expect(p.water[c]).toBeGreaterThan(0.001);
    const level = p.height[c]! + p.water[c]!, nb = p.grid.neighbors;
    for (let k = 0; k < 4; k++) { const o = nb[c * 4 + k]!; if (p.water[o]! > 0) expect(p.height[o]! + p.water[o]!).toBeCloseTo(level, 5); }
    for (let i = 0; i < p.grid.cells; i++) if (p.water[i]! > 0) expect(p.height[i]).toBeGreaterThanOrEqual(0);
    use(p, 'raise', 300, { ...at, radius: 0.3 });
    expect(p.water.every((w) => w >= 0 && Number.isFinite(w))).toBe(true);
  });
  it('turns dry land green with water, and melts or freezes it', () => {
    const p = new Planet(5, N);
    let dry = -1;
    for (let i = 0; i < p.grid.cells; i++) if (p.above(i) > 0.006 && p.above(i) < 0.05 && p.rainOf(i) < 0.2 && p.tempOf(i) > 14 && p.tempOf(i) < 32) { dry = i; break; }
    expect(dry).toBeGreaterThan(-1);
    const [x, y, z] = [...p.grid.dir.subarray(dry * 3, dry * 3 + 3)], at = { x: x!, y: y!, z: z! };
    use(p, 'water', 60, { ...at, strength: 0.0019 });
    settle(p, 90);
    let green = 0;
    for (let i = 0; i < p.grid.cells; i++) if (Math.hypot(p.grid.dir[i * 3]! - x!, p.grid.dir[i * 3 + 1]! - y!, p.grid.dir[i * 3 + 2]! - z!) < 0.07) green = Math.max(green, p.green[i]!);
    expect(green).toBeGreaterThan(0.5);
    use(p, 'cool', 160, at); settle(p, 20);
    expect(p.ice[dry]).toBeGreaterThan(0.9);
    use(p, 'heat', 200, at); settle(p, 20);
    expect(p.ice[dry]).toBeLessThan(0.05);
  });
});

describe('climate', () => {
  /** A strip of land in the northern trade winds, with or without a range down the middle. */
  const strip = (range: number) => {
    const k = new Climate(), d = k.grid.dir;
    const lon = (c: number) => Math.atan2(d[c * 3]!, d[c * 3 + 2]!); // grows eastwards
    for (let c = 0; c < k.grid.cells; c++) {
      const land = Math.abs(lon(c)) < 0.5;
      k.open[c] = land ? 0 : 1;
      k.height[c] = land ? 0.01 + range * Math.max(0, 1 - Math.abs(lon(c)) / 0.09) : -0.05;
    }
    for (const step of k.solve(DEFAULTS)) void step;
    const mean = (lo: number, hi: number) => { let s = 0, n = 0; for (let c = 0; c < k.grid.cells; c++) { const y = d[c * 3 + 1]!; if (y > 0.2 && y < 0.36 && lon(c) > lo && lon(c) < hi) { s += k.rain[c]!; n++; } } return s / n; };
    return { windward: mean(0.02, 0.12), lee: mean(-0.4, -0.12) };
  };
  it('puts a rain shadow behind mountains', () => {
    const flat = strip(0), tall = strip(0.12);
    expect(tall.windward).toBeGreaterThan(flat.windward * 1.15);
    expect(tall.lee).toBeLessThan(flat.lee * 0.85);
  });
  it('is warm at the equator, cold at the poles, and flips when tipped over', () => {
    const upright = Climate.sunlight(23), tipped = Climate.sunlight(85);
    expect(upright[0]).toBeGreaterThan(upright[32]! * 1.8);
    expect(tipped[32]).toBeGreaterThan(tipped[0]!);
  });
  it('reacts to every dial', () => {
    const p = new Planet(5, N), base = p.climate.rain.slice(), warm = p.climate.temp.slice(), ice = total(p.ice);
    p.setGlobals({ ...DEFAULTS, spin: 3 }); p.solveClimate();
    expect(p.climate.rain).not.toEqual(base);
    p.setGlobals({ ...DEFAULTS, tilt: 80 }); p.solveClimate();
    expect(p.climate.temp).not.toEqual(warm);
    p.setGlobals({ ...DEFAULTS, sun: 0.7 }); settle(p, 30);
    expect(total(p.ice)).toBeGreaterThan(ice * 1.6);
    const land = () => { let k = 0; for (let i = 0; i < p.grid.cells; i++) if (p.above(i) > 0) k++; return k; };
    const before = land();
    p.setGlobals({ ...DEFAULTS, sea: 0.03 });
    expect(land()).toBeLessThan(before);
  });
  it('depends only on land and dials, not on how they came about', () => {
    const a = new Planet(5, N), b = new Planet(5, N), at = inland(a);
    use(a, 'raise', 40, at); settle(a, 3); a.setGlobals({ ...DEFAULTS, sun: 1.3 }); a.solveClimate(); a.setGlobals(DEFAULTS); a.solveClimate();
    use(b, 'raise', 40, at); b.solveClimate();
    expect(a.climate.rain).toEqual(b.climate.rain);
    expect(a.climate.temp).toEqual(b.climate.temp);
    expect(a.climate.rain.length).toBe(6 * CLIMATE_N ** 2);
  });
  it('sorts places into the right lands', () => {
    expect([biomeAt(-20, 0.5), biomeAt(-5, 0.5), biomeAt(25, 0.1), biomeAt(15, 0.35), biomeAt(10, 0.6), biomeAt(26, 0.8)])
      .toEqual(['Ice', 'Tundra', 'Desert', 'Grassland', 'Forest', 'Jungle']);
  });
});

describe('fire', () => {
  /** A planet-wide forest with chosen rain, optionally split by a bare gap. */
  const burn = (rain: number, sparks: number, gap = false) => {
    const p = new Planet(5, N), nb = p.grid.neighbors, d = p.grid.dir;
    p.green.fill(1); p.damp.fill(0); p.climate.rain.fill(rain);
    if (gap) for (let i = 0; i < p.grid.cells; i++) if (Math.abs(d[i * 3 + 1]!) < 0.07) p.green[i] = 0;
    let start = p.grid.cellAt(0.6, 0.25, 0.75);
    for (let k = 0; k < sparks; k++) { p.fire.light(start); start = nb[start * 4 + (k % 3 === 0 ? 1 : 3)]!; }
    let south = false;
    for (let s = 0; s < 500 && p.fire.size; s++) p.fire.spread();
    let burnt = 0;
    for (let i = 0; i < p.grid.cells; i++) if (p.fire.ash[i]! > 0) { burnt++; if (d[i * 3 + 1]! < -0.07) south = true; }
    return { burnt: burnt / p.grid.cells, south };
  };
  it('runs through dry forest but fizzles in wet forest', () => {
    expect(burn(0.4, 6).burnt).toBeGreaterThan(0.2);
    expect(burn(0.95, 6).burnt).toBeLessThan(0.01);
  });
  it('jumps gaps once it is big', () => {
    expect(BIG).toBeGreaterThan(50);
    expect(burn(0.4, 6, true).south).toBe(true);
  });
  it('leaves the finished planet unchanged once everything regrows', () => {
    const p = new Planet(5, N), sum = p.checksum(), green = total(p.green);
    let c = 0; while (p.green[c]! < 0.7 || p.rainOf(c) > 0.7) c++;
    p.fire.light(c);
    for (let s = 0; s < 400; s++) { p.fire.spread(); if (s % 4 === 0) p.settle(0.1); }
    for (let k = 0; k < 900; k++) p.settle(0.3);
    expect(p.checksum()).toBe(sum);
    expect(Math.abs(total(p.green) - green)).toBeLessThan(green * 0.01);
  });
});

describe('undo', () => {
  const work = (p: Planet) => { const at = inland(p); (['raise', 'water', 'carve', 'heat', 'smooth', 'cool', 'water'] as const).forEach((t, i) => { use(p, t, 30, { ...at, radius: 0.1 + i * 0.02 }); }); };
  it('returns exactly to the start, and forward again', () => {
    const p = new Planet(5, N), start = p.checksum();
    work(p);
    const end = p.checksum();
    let steps = 0;
    while (p.undo()) { steps++; p.settle(0.05); }
    expect(steps).toBe(7);
    expect(p.checksum()).toBe(start);
    while (p.redo()) p.settle(0.05);
    expect(p.checksum()).toBe(end);
  });
  it('covers the dials, one drag at a time', () => {
    const p = new Planet(5, N), start = p.checksum();
    p.begin('dials');
    for (const sun of [1.1, 1.2, 1.3]) p.setGlobals({ ...DEFAULTS, sun });
    p.end();
    const q = new Planet(5, N); q.replay(p.strokes);
    expect(q.checksum()).toBe(p.checksum());
    p.undo();
    expect(p.checksum()).toBe(start);
    p.redo();
    expect(p.globals.sun).toBe(1.3);
  });
  it('forgets the redo branch after a new stroke', () => {
    const p = new Planet(5, N);
    work(p); p.undo();
    use(p, 'raise', 3);
    expect(p.canRedo).toBe(false);
  });
  it('keeps every stroke in the log, even those too old to undo', () => {
    const p = new Planet(5, N), q = new Planet(5, N);
    for (let i = 0; i < 95; i++) use(p, 'raise', 1);
    expect(p.strokes.length).toBe(95);
    q.replay(p.strokes);
    expect(q.checksum()).toBe(p.checksum());
  });
  it('can rebuild the planet from its seed and strokes', () => {
    const p = new Planet(5, N), q = new Planet(5, N);
    work(p); p.undo();
    q.replay(p.strokes);
    expect(q.checksum()).toBe(p.checksum());
  });
});
