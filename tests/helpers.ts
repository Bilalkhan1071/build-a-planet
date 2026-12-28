import type { Dab, Planet, Tool } from '../src/sim/planet';

export const N = 64;
export const dab = (o: Partial<Dab> = {}): Dab =>
  ({ x: 0, y: 0, z: 1, tx: 0, ty: 1, tz: 0, radius: 0.15, strength: 0.002, print: true, ...o });
export const use = (p: Planet, tool: Tool, times: number, o: Partial<Dab> = {}) => {
  p.begin(tool);
  for (let i = 0; i < times; i++) p.apply(dab(o));
  p.end();
};
/** A direction in the middle of dry land, away from the coast. */
export const inland = (p: Planet) => {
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
export const total = (f: Float32Array) => f.reduce((a, b) => a + b, 0);
export const settle = (p: Planet, seconds: number) => { p.solveClimate(); for (let t = 0; t < seconds; t += 0.05) p.settle(0.05); };

