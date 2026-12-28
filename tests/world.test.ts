import { describe, expect, it } from 'vitest';
import { DEFAULTS } from '../src/sim/climate';
import { Planet } from '../src/sim/planet';
import { N, use, inland, total, settle } from './helpers';

describe('rivers and time', () => {
  it('always run downhill to the sea and grow on the way', () => {
    const p = new Planet(5, N), { rivers } = p;
    expect(rivers.count).toBeGreaterThan(1000);
    for (let k = 0; k < rivers.count; k += 7) {
      let c = rivers.order[k]!, hops = 0;
      while (rivers.to[c]! >= 0) {
        const t = rivers.to[c]!;
        if (p.above(t) >= 0) expect(rivers.flow[t]).toBeGreaterThanOrEqual(rivers.flow[c]!);
        c = t;
        expect(++hops).toBeLessThan(p.grid.cells);
      }
      expect(p.above(c)).toBeLessThan(0);
    }
    expect(Math.max(...p.riverGoal)).toBeGreaterThan(0.5);
  });
  it('shrink when the land dries out', () => {
    const p = new Planet(5, N), wet = total(p.riverGoal);
    p.setGlobals({ ...DEFAULTS, sun: 0.6 }); p.solveClimate();
    expect(total(p.riverGoal)).toBeLessThan(wet * 0.6);
  });
  it('wear mountains down the same way every time, and undo', () => {
    const p = new Planet(5, N), q = new Planet(5, N), start = p.checksum(), high = Math.max(...p.height);
    for (let a = 0; a < 12; a++) p.age();
    p.end();
    expect(p.checksum()).not.toBe(start);
    expect(Math.max(...p.height)).toBeLessThanOrEqual(high);
    expect(p.height.every(Number.isFinite)).toBe(true);
    q.replay(p.strokes);
    expect(q.checksum()).toBe(p.checksum());
    p.undo();
    expect(p.checksum()).toBe(start);
  });
});

describe('drama', () => {
  it('volcanoes build land out of the sea and pour lava', () => {
    const p = new Planet(5, N);
    let c = 0; while (p.above(c) > -0.05) c++;
    const [x, y, z] = [...p.grid.dir.subarray(c * 3, c * 3 + 3)];
    use(p, 'volcano', 150, { x: x!, y: y!, z: z!, strength: 0.0019 });
    expect(p.above(c)).toBeGreaterThan(0.005);
    expect(total(p.lava)).toBeGreaterThan(5);
    expect(p.vents.length).toBeGreaterThan(0);
    settle(p, 60);
    expect(total(p.lava)).toBe(0);
  });
  it('undoing a volcano takes its lava and smoke too', () => {
    const p = new Planet(5, N);
    use(p, 'volcano', 60, inland(p));
    expect(total(p.lava)).toBeGreaterThan(0);
    p.undo();
    expect(total(p.lava)).toBe(0);
    expect(p.vents.length).toBe(0);
  });
  it('meteors leave a bowl with a rim', () => {
    const p = new Planet(5, N), at = inland(p), before = p.height.slice();
    use(p, 'meteor', 1, { ...at, radius: 0.17 });
    const c = p.grid.cellAt(at.x, at.y, at.z);
    expect(p.height[c]).toBeLessThan(before[c]! - 0.04);
    expect(p.height.some((h, i) => h > before[i]! + 0.01)).toBe(true);
  });
  it('enough smashing makes a ring, and undo takes it away', () => {
    const p = new Planet(5, N), at = inland(p);
    use(p, 'smash', 1, at);
    expect(p.ring).toBeLessThan(0.25);
    for (let k = 0; k < 9; k++) use(p, 'smash', 1, at);
    expect(p.ring).toBeGreaterThan(0.25);
    while (p.undo());
    expect(p.ring).toBe(0);
  });
});

describe('animals', () => {
  const place = (p: Planet, f: (i: number) => boolean) => { let i = 0; while (!f(i)) i++; return [...p.grid.dir.subarray(i * 3, i * 3 + 3)] as [number, number, number]; };
  const LAND = (p: Planet) => place(p, (i) => p.above(i) > 0.004 && p.green[i]! > 0.8);
  it('only go where they can live', () => {
    const p = new Planet(5, N), sea = place(p, (i) => p.above(i) < -0.05 && p.ice[i] === 0), snow = place(p, (i) => p.above(i) > 0.004 && p.tempOf(i) < -12);
    expect(p.animals.drop(2, ...sea)).toBe(true);
    expect(p.animals.drop(0, ...sea)).toBe(false);
    expect(p.animals.drop(1, ...snow)).toBe(true);
    expect(p.animals.drop(5, ...snow)).toBe(true);
    expect(p.animals.drop(1, ...place(p, (i) => p.above(i) > 0.004 && p.tempOf(i) > 20))).toBe(false);
    expect(p.animals.drop(3, ...LAND(p))).toBe(true);
    expect(p.animals.drop(6, ...sea)).toBe(true);
  });
  it('meteors remove whoever they land on, Grog too, and scare the rest', () => {
    const p = new Planet(5, N), at = LAND(p);
    p.animals.drop(0, ...at); p.animals.drop(7, ...at); p.animals.drop(6, -at[0], -at[1], -at[2]);
    const birds = p.animals.all.filter((a) => a.kind === 6).length;
    const hit = p.animals.blast(...at, 0.105);
    expect(hit.grog).toBe(true);
    expect(hit.gone).toBeGreaterThan(1);
    expect(p.animals.grogs).toBe(0);
    expect(p.animals.all.length).toBe(birds); // the far side is safe
    p.animals.drop(0, ...at);
    const a = p.animals.all.find((s) => s.kind === 0)!, far: [number, number, number] = [at[0] + 0.25, at[1], at[2]];
    p.animals.blast(...far, 0.062);
    expect(p.animals.all).toContain(a);
    expect(a.hurry).toBe(1);
  });
  it('foxes catch sheep', () => {
    const p = new Planet(5, N), at = LAND(p);
    p.animals.drop(0, ...at); p.animals.drop(4, ...at);
    for (const a of p.animals.all) if (a.kind === 4) a.food = 0.4;
    const sheep = () => p.animals.all.filter((a) => a.kind === 0).length, before = sheep();
    let caught = false;
    for (let t = 0; t < 500 && !caught; t++) { p.animals.step(0.125); caught = sheep() < before; }
    expect(caught).toBe(true);
  });
  it('Grog breaks the planet, one undo mends it, and the log replays it', () => {
    const p = new Planet(5, N), start = p.checksum();
    p.animals.drop(7, ...LAND(p));
    let hits = 0;
    for (let t = 0; t < 240; t++) { p.animals.step(0.125); for (const s of p.animals.smashes) { p.stomp(...s); hits++; } p.animals.smashes = []; if (t === 120) p.age(); }
    p.end();
    expect(hits).toBeGreaterThan(8);
    expect(p.checksum()).not.toBe(start);
    const q = new Planet(5, N); q.replay(p.strokes);
    expect(q.checksum()).toBe(p.checksum());
    expect(p.strokes.length).toBe(1);
    p.undo();
    expect(p.checksum()).toBe(start);
    p.animals.recall();
    expect(p.animals.grogs).toBe(0);
  });
  it('stay where they belong, and never touch the land', () => {
    const p = new Planet(5, N), sum = p.checksum();
    for (let k = 0; k < 12; k++) p.animals.drop(0, ...place(p, (i) => i > k * 1500 && p.above(i) > 0.004 && p.green[i]! > 0.8));
    const born = p.animals.all.length;
    for (let t = 0; t < 400; t++) p.animals.step(0.125);
    expect(p.animals.all.length).toBeGreaterThan(born * 0.5);
    for (const a of p.animals.all) expect(p.above(p.grid.cellAt(...a.p))).toBeGreaterThan(0);
    expect(p.checksum()).toBe(sum);
  });
  it('run from fire', () => {
    const p = new Planet(5, N), at = place(p, (i) => p.above(i) > 0.01 && p.green[i]! > 0.8);
    p.animals.drop(0, ...at);
    p.animals.all.length = 1;
    const a = p.animals.all[0]!, nb = p.grid.neighbors;
    const c = nb[nb[p.grid.cellAt(...a.p) * 4]! * 4]!;
    p.fire.flame[c] = 1;
    const d = p.grid.dir, gap = () => Math.hypot(a.p[0] - d[c * 3]!, a.p[1] - d[c * 3 + 1]!, a.p[2] - d[c * 3 + 2]!), g0 = gap();
    for (let t = 0; t < 24; t++) p.animals.step(0.125);
    expect(a.hurry > 0 || gap() > g0).toBe(true);
    expect(gap()).toBeGreaterThan(g0);
  });
});
