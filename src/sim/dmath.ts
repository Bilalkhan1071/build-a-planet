/**
 * Deterministic maths. Browsers may round Math.sin, Math.tan and friends
 * differently, but + - * / and Math.sqrt are exact by the IEEE-754 standard.
 * Everything the simulation relies on is built from those.
 */
export const HALF_PI = 1.5707963267948966;

/** tan(x) for |x| <= PI/4, from the Taylor series of sin and cos. */
export function dtan(x: number): number {
  const q = x * x;
  const sin = x * (1 - (q / 6) * (1 - (q / 20) * (1 - (q / 42) * (1 - (q / 72) * (1 - q / 110)))));
  const cos = 1 - (q / 2) * (1 - (q / 12) * (1 - (q / 30) * (1 - (q / 56) * (1 - (q / 90) * (1 - q / 132)))));
  return sin / cos;
}

/** atan(q) for |q| near 1 or less: Newton's method on dtan. */
export function datan(q: number): number {
  let x = q * 0.785;
  for (let i = 0; i < 6; i++) { const t = dtan(x); x -= (t - q) / (1 + t * t); }
  return x;
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

const PI = 3.141592653589793;

/** sin(x) for any x, by folding into [-PI/2, PI/2] and using its Taylor series. */
export function dsin(x: number): number {
  x -= Math.floor(x / (2 * PI) + 0.5) * 2 * PI;
  if (x > HALF_PI) x = PI - x;
  else if (x < -HALF_PI) x = -PI - x;
  const q = x * x;
  return x * (1 - (q / 6) * (1 - (q / 20) * (1 - (q / 42) * (1 - (q / 72) * (1 - (q / 110) * (1 - (q / 156) * (1 - q / 210)))))));
}

export function dcos(x: number): number { return dsin(x + HALF_PI); }

/** asin(y) for y in [-1, 1]. */
export function dasin(y: number): number {
  const c = Math.sqrt(Math.max(0, 1 - y * y)), a = Math.abs(y);
  const r = a <= c ? datan(a / c) : HALF_PI - datan(c / a);
  return y < 0 ? -r : r;
}
