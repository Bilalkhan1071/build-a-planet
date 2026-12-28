import { describe, expect, it } from 'vitest';
import { dtan } from '../src/sim/dmath';
import { Grid, TILE_CELLS } from '../src/sim/grid';
import { fromHalf, toHalf } from '../src/sim/half';
import { MAX_HEIGHT, Planet, type Dab } from '../src/sim/planet';

const N = 64;
const dab = (o: Partial<Dab> = {}): Dab =>
  ({ x: 0, y: 0, z: 1, tx: 0, ty: 1, tz: 0, radius: 0.15, strength: 0.002, print: true, ...o });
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
  it('round-trips half floats', () => {
    for (const v of [0, 1, -0.085, 0.21, 0.0031, -1]) expect(Math.abs(fromHalf(toHalf(v)) - v)).toBeLessThan(1.3e-4);
  });
});

describe('planet', () => {
  it('is identical for the same seed and edits, however fast time ran', () => {
    const a = new Planet(5, N), b = new Planet(5, N);
    for (let i = 0; i < 20; i++) {
      a.raise(dab({ strength: 0.001 + i * 1e-4 })); a.settle(0.016);
      b.raise(dab({ strength: 0.001 + i * 1e-4 }));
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
    for (let i = 0; i < 600; i++) p.raise(dab());
    for (let i = 0; i < p.grid.cells; i++) {
      const far = Math.hypot(p.grid.dir[i * 3]!, p.grid.dir[i * 3 + 1]!, p.grid.dir[i * 3 + 2]! - 1) > 0.151;
      if (far) expect(p.height[i]).toBe(before[i]);
      else expect(p.height[i]).toBeGreaterThanOrEqual(before[i]!);
      expect(p.height[i]).toBeLessThanOrEqual(MAX_HEIGHT);
    }
  });
  it('dries out, regrows and then goes to sleep', () => {
    const p = new Planet(5, N);
    for (let i = 0; i < 10; i++) p.raise(dab());
    expect(Math.max(...p.wet)).toBeGreaterThan(0.5);
    settle(p, 240);
    expect(p.active.some((a) => a)).toBe(false);
    expect(Math.max(...p.wet)).toBe(0);
    expect(p.active.length * TILE_CELLS).toBe(p.grid.cells);
  });
});
