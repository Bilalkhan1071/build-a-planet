import { clamp } from './dmath';
import { createNoise } from './noise';

/** Tiling 3D texture: rgb = slope of the noise, a = its value. One lookup gives bumps and color. */
export function buildDetailNoise(size: number): Uint8Array {
  const a = createNoise(7, 4), b = createNoise(8, 8), c = createNoise(9, 16);
  const v = new Float32Array(size ** 3);
  let i = 0;
  for (let z = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, w = y / size, t = z / size;
    v[i++] = a(u * 4, w * 4, t * 4) + 0.5 * b(u * 8, w * 8, t * 8) + 0.25 * c(u * 16, w * 16, t * 16);
  }
  const m = size - 1;
  const at = (x: number, y: number, z: number) => v[(z & m) * size * size + (y & m) * size + (x & m)]!;
  const out = new Uint8Array(size ** 3 * 4);
  const byte = (f: number) => Math.round(clamp(f * 0.5 + 0.5, 0, 1) * 255);
  i = 0;
  for (let z = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    out[i++] = byte((at(x + 1, y, z) - at(x - 1, y, z)) * 2.2);
    out[i++] = byte((at(x, y + 1, z) - at(x, y - 1, z)) * 2.2);
    out[i++] = byte((at(x, y, z + 1) - at(x, y, z - 1)) * 2.2);
    out[i++] = byte(at(x, y, z) * 0.95);
  }
  return out;
}
