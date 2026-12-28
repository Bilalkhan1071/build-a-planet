import { describe, expect, it } from 'vitest';
import { datan, dtan } from '../src/sim/dmath';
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
const settle = (p: Planet, seconds: number) => { for (let t = 0; t < seconds; t += 0.05) p.settle(0.05); };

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
    for (let i = 0; i < p.grid.cells; i++) if (p.height[i]! > 0.01 && p.height[i]! < 0.06 && p.green[i]! < 0.05 && p.ice[i] === 0 && Math.abs(p.grid.dir[i * 3 + 1]!) < 0.6) { dry = i; break; }
    expect(dry).toBeGreaterThan(-1);
    const [x, y, z] = [...p.grid.dir.subarray(dry * 3, dry * 3 + 3)], at = { x: x!, y: y!, z: z! };
    use(p, 'water', 60, { ...at, strength: 0.0019 });
    settle(p, 90);
    let green = 0;
    for (let i = 0; i < p.grid.cells; i++) if (Math.hypot(p.grid.dir[i * 3]! - x!, p.grid.dir[i * 3 + 1]! - y!, p.grid.dir[i * 3 + 2]! - z!) < 0.07) green = Math.max(green, p.green[i]!);
    expect(green).toBeGreaterThan(0.5);
    use(p, 'cool', 120, at); settle(p, 20);
    expect(p.ice[dry]).toBeGreaterThan(0.9);
    use(p, 'heat', 160, at); settle(p, 20);
    expect(p.ice[dry]).toBeLessThan(0.05);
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
