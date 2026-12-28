import { clamp, smoothstep } from './dmath';
import type { Grid } from './grid';

export interface Land {
  grid: Grid;
  height: Float32Array;
  water: Float32Array;
  sea: number;
  /** Rain that runs off a cell. Frozen or dry ground gives none. */
  runoff: (cell: number) => number;
}

/**
 * Rivers. The sea floods inland in imagination, always over the lowest ground
 * first ("priority flood"). The order in which land is reached tells every cell
 * which way its water leaves, even across hollows. Adding rain up along those
 * paths, from the far ends to the coast, gives the size of each river.
 */
export class Rivers {
  /** Rain gathered from everywhere upstream, in cells of a 256 grid. */
  readonly flow: Float32Array;
  /** Where each cell drains to, or -1 at the sea. */
  readonly to: Int32Array;
  /** Land cells from the coast inwards. */
  readonly order: Int32Array;
  count = 0;
  private readonly level: Float32Array;
  private readonly heap: Int32Array;
  private readonly seen: Uint8Array;
  private size = 0;

  constructor(cells: number) {
    this.flow = new Float32Array(cells);
    this.level = new Float32Array(cells);
    this.to = new Int32Array(cells).fill(-1);
    this.order = new Int32Array(cells);
    this.heap = new Int32Array(cells + 1);
    this.seen = new Uint8Array(cells);
  }

  private lower(a: number, b: number): boolean {
    const d = this.level[a]! - this.level[b]!;
    return d < 0 || (d === 0 && a < b);
  }
  private push(c: number): void {
    const { heap } = this;
    let i = this.size++;
    while (i > 0) { const up = (i - 1) >> 1; if (!this.lower(c, heap[up]!)) break; heap[i] = heap[up]!; i = up; }
    heap[i] = c;
  }
  private pop(): number {
    const { heap } = this, top = heap[0]!, c = heap[--this.size]!;
    let i = 0;
    for (;;) {
      let k = 2 * i + 1;
      if (k >= this.size) break;
      if (k + 1 < this.size && this.lower(heap[k + 1]!, heap[k]!)) k++;
      if (!this.lower(heap[k]!, c)) break;
      heap[i] = heap[k]!; i = k;
    }
    heap[i] = c;
    return top;
  }

  *solve(land: Land): Generator<undefined, void> {
    const { grid, height, water, sea } = land, nb = grid.neighbors, { level, seen, to, order, flow } = this;
    seen.fill(0); this.size = 0; this.count = 0;
    let deepest = 0;
    for (let c = 0; c < grid.cells; c++) {
      if (height[c]! < height[deepest]!) deepest = c;
      if (height[c]! >= sea) continue;
      seen[c] = 1; to[c] = -1; flow[c] = 0;
      for (let k = 0; k < 4; k++) if (height[nb[c * 4 + k]!]! >= sea) { level[c] = sea; this.push(c); break; }
    }
    if (!this.size) { seen[deepest] = 1; to[deepest] = -1; level[deepest] = height[deepest]!; this.push(deepest); } // a world without a sea
    yield;

    let work = 0;
    while (this.size) {
      const c = this.pop(), l = level[c]!;
      if (height[c]! >= sea) order[this.count++] = c;
      for (let k = 0; k < 8; k++) {
        // Four straight neighbors, then four diagonal ones, so rivers do not run in stairs.
        const o = k < 4 ? nb[c * 4 + k]! : nb[nb[c * 4 + ((k - 4) & 1)]! * 4 + 2 + ((k - 4) >> 1)]!;
        if (seen[o]) continue;
        seen[o] = 1; to[o] = c;
        level[o] = Math.max(height[o]! + water[o]!, l + 1e-7);
        this.push(o);
      }
      if (++work % 9000 === 0) yield;
    }
    const share = 393216 / grid.cells;
    for (let i = 0; i < this.count; i++) flow[order[i]!] = land.runoff(order[i]!) * share;
    yield;
    for (let i = this.count - 1; i >= 0; i--) { const c = order[i]!, t = to[c]!; if (t >= 0) flow[t] = flow[t]! + flow[c]!; }
  }

  /** How much like a river a cell looks, 0 to 1. */
  static size(flow: number): number { return smoothstep(4, 21, Math.sqrt(flow)); }

  /**
   * One step of wear. Fast, full water cuts; slow water drops what it carries.
   * Calls change(cell, amount).
   */
  wear(land: Land, change: (cell: number, dh: number) => void): void {
    const { height, water, grid, sea } = land, nb = grid.neighbors, load = new Float32Array(grid.cells);
    const step = 1.6 / Math.sqrt(grid.cells / 6);
    for (let i = this.count - 1; i >= 0; i--) {
      const c = this.order[i]!, t = this.to[c]!;
      if (t < 0) continue;
      const h = height[c]!, drop = Math.max(0, h - Math.max(height[t]! + water[t]!, sea)), slope = drop / step;
      let dh = 0;
      if (water[c]! <= 0) {
        const cut = Math.min(0.00013 * Math.sqrt(this.flow[c]!) * slope, drop * 0.45);
        const settle = Math.min(load[c]! * 0.1 * (1 - smoothstep(0.02, 0.3, slope)), 0.0012);
        // Loose slopes creep a little on their own.
        const mean = (height[nb[c * 4]!]! + height[nb[c * 4 + 1]!]! + height[nb[c * 4 + 2]!]! + height[nb[c * 4 + 3]!]!) / 4;
        dh = settle - cut + clamp(mean - h, -0.006, 0.006) * 0.14;
        // Banks slump in after the water, so valleys open out instead of becoming slots.
        let slump = 0;
        if (cut > 1e-6) for (let k = 0; k < 4; k++) {
          const o = nb[c * 4 + k]!, over = height[o]! - h;
          if (over > 0 && water[o]! <= 0 && height[o]! >= sea) { const s = Math.min(cut * 0.45, over * 0.25); change(o, -s); slump += s; }
        }
        load[t] = load[t]! + load[c]! + cut + slump - settle;
      } else load[t] = load[t]! + load[c]! * 0.3; // lakes catch most of the mud
      if (dh !== 0) change(c, dh);
    }
    // River mouths build deltas.
    for (let c = 0; c < grid.cells; c++) if (load[c]! > 0 && height[c]! < sea) change(c, Math.min(load[c]! * 0.35, Math.max(0, sea + 0.0025 - height[c]!)));
  }
}
