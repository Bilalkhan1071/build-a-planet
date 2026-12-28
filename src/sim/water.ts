import type { Grid } from './grid';

export interface Water {
  grid: Grid;
  height: Float32Array;
  water: Float32Array;
  sea: number;
  /** Called before a cell's water changes. */
  touch: (cell: number) => void;
  /** Called for each cell water runs over on its way down. */
  trace: (cell: number) => void;
  seen: Uint32Array;
  stamp: number;
}

const FLAT = 1e-6;
const BIGGEST = 9000;

/** Smallest-first queue of cells, ordered by water level, then by index so ties are repeatable. */
class Lowest {
  private readonly cells: number[] = [];
  private readonly levels: number[] = [];
  get size(): number { return this.cells.length; }

  private before(a: number, b: number): boolean {
    const d = this.levels[a]! - this.levels[b]!;
    return d < 0 || (d === 0 && this.cells[a]! < this.cells[b]!);
  }
  private swap(a: number, b: number): void {
    [this.cells[a], this.cells[b]] = [this.cells[b]!, this.cells[a]!];
    [this.levels[a], this.levels[b]] = [this.levels[b]!, this.levels[a]!];
  }
  push(cell: number, level: number): void {
    let i = this.cells.push(cell) - 1;
    this.levels.push(level);
    while (i > 0) { const up = (i - 1) >> 1; if (!this.before(i, up)) break; this.swap(i, up); i = up; }
  }
  pop(): [cell: number, level: number] {
    const out: [number, number] = [this.cells[0]!, this.levels[0]!];
    this.swap(0, this.cells.length - 1);
    this.cells.pop(); this.levels.pop();
    for (let i = 0; ;) {
      let m = i;
      for (const c of [2 * i + 1, 2 * i + 2]) if (c < this.size && this.before(c, m)) m = c;
      if (m === i) return out;
      this.swap(i, m); i = m;
    }
  }
}

/**
 * Pour `volume` at a cell. It runs downhill, fills the first hollow it reaches,
 * spills over the lowest lip, and carries on until it is used up or meets the
 * sea. Solving for the finished lake directly, instead of simulating the
 * slosh, means the result never depends on frame rate.
 * Simplification: every cell counts as the same area (they vary by up to 1.4x).
 * Returns the size of the largest lake touched, in cells.
 */
export function addWater(w: Water, start: number, volume: number): number {
  const { height, water } = w, nb = w.grid.neighbors;
  const level = (c: number) => height[c]! + water[c]!;
  let at = start, left = volume, biggest = 0;

  for (let hop = 0; hop < 48 && left > 1e-7; hop++) {
    for (;;) { // downhill
      if (height[at]! < w.sea) return biggest;
      let best = at, low = level(at) - FLAT;
      for (let k = 0; k < 4; k++) { const c = nb[at * 4 + k]!, l = level(c); if (l < low) { best = c; low = l; } }
      if (best === at) break;
      w.trace(at);
      at = best;
    }
    const stamp = ++w.stamp, pool: number[] = [], edge = new Lowest();
    w.seen[at] = stamp;
    edge.push(at, level(at));
    let top = level(at), spill = -1;
    while (edge.size) {
      const [c, l] = edge.pop();
      if (l < top - FLAT || height[c]! < w.sea) { spill = c; break; }
      if (l > top) {
        const need = (l - top) * pool.length;
        if (need >= left) { top += left / pool.length; left = 0; break; }
        left -= need; top = l;
      }
      pool.push(c);
      if (pool.length >= BIGGEST) { left = 0; break; }
      for (let k = 0; k < 4; k++) { const e = nb[c * 4 + k]!; if (w.seen[e] !== stamp) { w.seen[e] = stamp; edge.push(e, level(e)); } }
    }
    let size = 0;
    for (const c of pool) {
      const depth = top - height[c]!;
      if (depth > FLAT) { w.touch(c); water[c] = depth; size++; }
    }
    biggest = Math.max(biggest, size);
    if (spill < 0) break;
    at = spill;
  }
  return biggest;
}
