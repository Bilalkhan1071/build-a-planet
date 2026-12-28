/** 32-bit float to the 16-bit "half" floats every WebGL2 device can blend. */
const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);

export function toHalf(value: number): number {
  f32[0] = value;
  const x = u32[0]!;
  const sign = (x >>> 16) & 0x8000;
  const exp = ((x >>> 23) & 0xff) - 112;
  const man = x & 0x7fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    return sign | (((man | 0x800000) >>> (14 - exp)) + (((man | 0x800000) >>> (13 - exp)) & 1));
  }
  if (exp >= 31) return sign | 0x7bff;
  return (sign | (exp << 10) | (man >>> 13)) + ((man >>> 12) & 1);
}

export function fromHalf(h: number): number {
  const s = h & 0x8000 ? -1 : 1, e = (h >>> 10) & 31, m = h & 1023;
  return e === 0 ? s * m * 2 ** -24 : s * (1 + m / 1024) * 2 ** (e - 15);
}
