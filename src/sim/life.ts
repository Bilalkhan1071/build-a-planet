import { smoothstep } from './dmath';

/** Degrees lost per unit of height. A tall range (0.1) is about 23 degrees colder than the coast. */
export const LAPSE = 230;
/** Degrees per unit of warmth added by hand. */
export const TOUCH = 45;

export function tempAt(seaLevelTemp: number, height: number, warm: number): number {
  return seaLevelTemp - Math.max(height, 0) * LAPSE + warm * TOUCH;
}

export function greenTarget(temp: number, rain: number): number {
  // Too cold and nothing grows; too hot and it scorches.
  return smoothstep(0.18, 0.48, rain) * smoothstep(-5, 7, temp) * (1 - smoothstep(41, 54, temp));
}

export function iceTarget(temp: number, roughness: number): number {
  return 1 - smoothstep(-13, -7, temp + roughness * 6);
}

export const BIOMES = ['Ice', 'Tundra', 'Desert', 'Grassland', 'Forest', 'Jungle'] as const;
export type Biome = (typeof BIOMES)[number];

/** The shader uses the same limits. Change both together. */
export function biomeAt(temp: number, rain: number): Biome {
  if (temp < -10) return 'Ice';
  if (temp < 1) return 'Tundra';
  if (rain < 0.26 || temp > 47) return 'Desert';
  if (rain < 0.44) return 'Grassland';
  return temp > 19 && rain > 0.6 ? 'Jungle' : 'Forest';
}
