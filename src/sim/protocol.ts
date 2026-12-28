import type { Dab } from './planet';

export type ToWorker =
  | { type: 'create'; seed: number }
  | { type: 'dabs'; dabs: Dab[]; start: boolean }
  | { type: 'pause'; paused: boolean };

export interface TilePatch {
  tiles: Uint16Array;
  /** Half floats, 4 per cell, tile after tile. */
  surface: Uint16Array;
  touch: Uint16Array;
}

export type FromWorker =
  | { type: 'noise'; size: number; data: Uint8Array }
  | { type: 'world'; n: number; patch: TilePatch; millis: number }
  | { type: 'patch'; patch: TilePatch }
  | { type: 'island' };
