/** Seeded 3D gradient noise using integer hashing, roughly in [-1, 1]. */
export type Noise3 = (x: number, y: number, z: number) => number;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function grad(h: number, x: number, y: number, z: number): number {
  const k = h & 15;
  const u = k < 8 ? x : y;
  const v = k < 4 ? y : k === 12 || k === 14 ? x : z;
  return ((k & 1) === 0 ? u : -u) + ((k & 2) === 0 ? v : -v);
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** `period` (a power of two up to 256) makes the noise tile, for textures. */
export function createNoise(seed: number, period = 256): Noise3 {
  const rand = mulberry32(seed);
  const p = new Uint8Array(512);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = p[i]!; p[i] = p[j]!; p[j] = t;
  }
  for (let i = 0; i < 256; i++) p[i + 256] = p[i]!;
  const m = period - 1;

  return (x, y, z) => {
    const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
    const X = fx & m, Y = fy & m, Z = fz & m;
    const X1 = (X + 1) & m, Y1 = (Y + 1) & m, Z1 = (Z + 1) & m;
    x -= fx; y -= fy; z -= fz;
    const u = fade(x), v = fade(y), w = fade(z);
    const a = p[X]!, b = p[X1]!;
    const aa = p[a + Y]!, ab = p[a + Y1]!, ba = p[b + Y]!, bb = p[b + Y1]!;
    const x00 = grad(p[aa + Z]!, x, y, z), x10 = grad(p[ba + Z]!, x - 1, y, z);
    const x01 = grad(p[ab + Z]!, x, y - 1, z), x11 = grad(p[bb + Z]!, x - 1, y - 1, z);
    const y00 = grad(p[aa + Z1]!, x, y, z - 1), y10 = grad(p[ba + Z1]!, x - 1, y, z - 1);
    const y01 = grad(p[ab + Z1]!, x, y - 1, z - 1), y11 = grad(p[bb + Z1]!, x - 1, y - 1, z - 1);
    const a0 = x00 + (x10 - x00) * u, a1 = x01 + (x11 - x01) * u;
    const b0 = y00 + (y10 - y00) * u, b1 = y01 + (y11 - y01) * u;
    const c0 = a0 + (a1 - a0) * v, c1 = b0 + (b1 - b0) * v;
    return c0 + (c1 - c0) * w;
  };
}

export function fbm(n: Noise3, x: number, y: number, z: number, octaves: number): number {
  let sum = 0, amp = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += amp * n(x, y, z);
    x = x * 2.03 + 17.1; y = y * 2.03 + 9.2; z = z * 2.03 + 4.7;
    amp *= 0.5;
  }
  return sum;
}

/** Sharp-crested noise in [0, 1], for mountain ranges. */
export function ridged(n: Noise3, x: number, y: number, z: number, octaves: number): number {
  let sum = 0, amp = 0.5, prev = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    const r = 1 - Math.abs(n(x, y, z));
    const s = r * r * prev;
    sum += s * amp; norm += amp;
    prev = s;
    x = x * 2.07 + 5.3; y = y * 2.07 + 1.9; z = z * 2.07 + 8.1;
    amp *= 0.5;
  }
  return sum / norm;
}
