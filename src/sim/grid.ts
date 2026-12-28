import { clamp, datan, dtan } from './dmath';

/**
 * Cube-sphere grid: six square faces wrapped onto a ball.
 *
 * A latitude/longitude grid squeezes its cells to nothing at the poles, so
 * brushes, rivers and wind all misbehave there. Here every cell is close to
 * the same size, with no special points. Spacing cells by equal angle (the
 * `tan` below) keeps the largest within about 1.4x the area of the smallest.
 *
 * Faces follow the WebGL cube-map order and orientation (+X -X +Y -Y +Z -Z),
 * so a face can be uploaded as is and the GPU blends across seams for free.
 */
export const FACES = 6;
export const TILE = 16;
export const TILE_CELLS = TILE * TILE;

const QUARTER_PI = 0.7853981633974483;

/** Unit direction for face coordinates s, t in [-1, 1], written to `out`. */
export function faceToDir(face: number, s: number, t: number, out: Float64Array | number[]): void {
  const a = dtan(s * QUARTER_PI), b = dtan(t * QUARTER_PI);
  let x: number, y: number, z: number;
  switch (face) {
    case 0: x = 1; y = -b; z = -a; break;
    case 1: x = -1; y = -b; z = a; break;
    case 2: x = a; y = 1; z = b; break;
    case 3: x = a; y = -1; z = -b; break;
    case 4: x = a; y = -b; z = 1; break;
    default: x = -a; y = -b; z = -1;
  }
  const l = 1 / Math.sqrt(x * x + y * y + z * z);
  out[0] = x * l; out[1] = y * l; out[2] = z * l;
}

/** Cells are stored tile by tile, so one tile is one contiguous slice. */
export class Grid {
  readonly cells: number;
  readonly tilesPerSide: number;
  readonly tiles: number;
  readonly dir: Float32Array;
  readonly tileDir: Float32Array;
  /** Angular radius (as a chord length) that covers every cell of a tile. */
  readonly tileReach: Float32Array;

  constructor(readonly n: number) {
    if (n % TILE !== 0) throw new Error(`Grid size must be a multiple of ${TILE}`);
    this.tilesPerSide = n / TILE;
    this.tiles = FACES * this.tilesPerSide * this.tilesPerSide;
    this.cells = this.tiles * TILE_CELLS;
    this.dir = new Float32Array(this.cells * 3);
    this.tileDir = new Float32Array(this.tiles * 3);
    this.tileReach = new Float32Array(this.tiles);

    const d = [0, 0, 0], c = [0, 0, 0];
    for (let tile = 0; tile < this.tiles; tile++) {
      const { face, tx, ty } = this.tileOrigin(tile);
      faceToDir(face, (2 * (tx + TILE / 2)) / n - 1, (2 * (ty + TILE / 2)) / n - 1, c);
      this.tileDir.set(c, tile * 3);
      let reach = 0;
      for (let k = 0; k < TILE_CELLS; k++) {
        const i = tx + (k % TILE), j = ty + Math.floor(k / TILE);
        faceToDir(face, (2 * (i + 0.5)) / n - 1, (2 * (j + 0.5)) / n - 1, d);
        this.dir.set(d, (tile * TILE_CELLS + k) * 3);
        const dx = d[0]! - c[0]!, dy = d[1]! - c[1]!, dz = d[2]! - c[2]!;
        reach = Math.max(reach, Math.sqrt(dx * dx + dy * dy + dz * dz));
      }
      this.tileReach[tile] = reach;
    }
  }

  private links: Int32Array | null = null;

  private indexOf(face: number, i: number, j: number): number {
    const side = this.tilesPerSide;
    const tile = face * side * side + Math.floor(j / TILE) * side + Math.floor(i / TILE);
    return tile * TILE_CELLS + (j % TILE) * TILE + (i % TILE);
  }

  /** The cell containing a direction. */
  cellAt(x: number, y: number, z: number): number {
    const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
    let face: number, a: number, b: number, m: number;
    if (ax >= ay && ax >= az) { m = ax; face = x > 0 ? 0 : 1; a = x > 0 ? -z : z; b = -y; }
    else if (ay >= az) { m = ay; face = y > 0 ? 2 : 3; a = x; b = y > 0 ? z : -z; }
    else { m = az; face = z > 0 ? 4 : 5; a = z > 0 ? x : -x; b = -y; }
    const at = (v: number) => clamp(Math.floor((datan(v / m) / QUARTER_PI + 1) * 0.5 * this.n), 0, this.n - 1);
    return this.indexOf(face, at(a), at(b));
  }

  /** Four neighbors per cell, correct across cube edges. Built on first use. */
  get neighbors(): Int32Array {
    if (this.links) return this.links;
    const { n } = this, out = new Int32Array(this.cells * 4), d = [0, 0, 0];
    const steps = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
    for (let face = 0; face < FACES; face++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const c = this.indexOf(face, i, j) * 4;
      steps.forEach(([di, dj], k) => {
        const i2 = i + di, j2 = j + dj;
        if (i2 >= 0 && j2 >= 0 && i2 < n && j2 < n) { out[c + k] = this.indexOf(face, i2, j2); return; }
        faceToDir(face, (2 * (i2 + 0.5)) / n - 1, (2 * (j2 + 0.5)) / n - 1, d);
        out[c + k] = this.cellAt(d[0]!, d[1]!, d[2]!);
      });
    }
    return (this.links = out);
  }

  /** Face and the texel position of a tile's first cell. */
  tileOrigin(tile: number): { face: number; tx: number; ty: number } {
    const per = this.tilesPerSide * this.tilesPerSide;
    const local = tile % per;
    return {
      face: Math.floor(tile / per),
      tx: (local % this.tilesPerSide) * TILE,
      ty: Math.floor(local / this.tilesPerSide) * TILE,
    };
  }
}
