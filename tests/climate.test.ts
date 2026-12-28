import { describe, expect, it } from 'vitest';
import { CLIMATE_N, Climate, DEFAULTS } from '../src/sim/climate';
import { BIG } from '../src/sim/fire';
import { biomeAt } from '../src/sim/life';
import { Planet } from '../src/sim/planet';
import { explain } from '../src/sim/why';
import { N, use, inland, total, settle } from './helpers';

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

describe('explanations', () => {
  const N2 = 64;
  it('agree with the simulation everywhere', () => {
    const p = new Planet(21, N2), titles = new Set<string>(), reasons = new Set<string>();
    for (let i = 0; i < p.grid.cells; i += 5) {
      const [x, y, z] = [...p.grid.dir.subarray(i * 3, i * 3 + 3)], w = explain(p, x!, y!, z!);
      titles.add(w.title); reasons.add(w.reason);
      if (/sea|Shallows/i.test(w.title)) expect(p.above(i)).toBeLessThan(0);
      if (w.title === 'Desert') expect(p.rainOf(i) < 0.26 || p.tempOf(i) > 47).toBe(true);
      if (w.title === 'Ice') expect(p.tempOf(i)).toBeLessThan(-10);
      expect(w.reason.length).toBeGreaterThan(15);
    }
    for (const t of ['Desert', 'Forest', 'Jungle', 'Grassland', 'Ice', 'Tundra', 'River', 'Deep sea']) expect(titles).toContain(t);
    expect([...reasons].some((r) => /mountains to the \w+ take most of the rain/.test(r))).toBe(true);
  });
  it('know what you did', () => {
    const p = new Planet(5, N), at = inland(p);
    use(p, 'cool', 260, at); settle(p, 5);
    expect(explain(p, at.x, at.y, at.z).reason).toMatch(/You chilled/);
  });
});
