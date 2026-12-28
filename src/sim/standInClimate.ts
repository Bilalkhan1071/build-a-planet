import { clamp, smoothstep } from './dmath';

/**
 * STAND-IN, prototype only. Milestone 3 replaces this with real sunlight, wind
 * and moisture transport. For now warmth comes from latitude and altitude, and
 * rain comes from fixed latitude bands plus noise. Mountains do not yet cast
 * rain shadows, so nothing in the interface may claim that they do.
 */
/** `touched` is heat added or removed by hand. */
export function warmthAt(y: number, height: number, touched: number): number {
  return clamp(1 - 1.02 * y * y - Math.max(height, 0) * 4.2, 0, 1) + touched;
}

export function rainAt(y: number, noise: number): number {
  const a = Math.abs(y);
  const tropics = 1 - smoothstep(0.08, 0.36, a);
  const temperate = smoothstep(0.48, 0.72, a);
  return clamp(0.16 + 0.6 * tropics + 0.5 * temperate + noise * 1.15, 0, 1);
}

export function greenTarget(height: number, warmth: number, rain: number): number {
  if (height <= 0.0015) return 0;
  // Too cold and nothing grows; too hot and it scorches.
  return smoothstep(0.24, 0.62, rain) * smoothstep(0.17, 0.38, warmth) * (1 - smoothstep(1.12, 1.45, warmth));
}

export function iceTarget(warmth: number, roughness: number): number {
  return 1 - smoothstep(0.1, 0.17, warmth + roughness * 0.12);
}
