import type { Dab, Tool } from './planet';

export type ToWorker =
  | { type: 'create'; seed: number }
  /** `tool` is set on the first message of a stroke. */
  | { type: 'dabs'; dabs: Dab[]; tool?: Tool }
  | { type: 'lift' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'pause'; paused: boolean };

export interface TilePatch {
  tiles: Uint16Array;
  /** Half floats, 4 per cell, tile after tile. */
  surface: Uint16Array;
  touch: Uint16Array;
  matter: Uint16Array;
}

export type FromWorker =
  | { type: 'noise'; size: number; data: Uint8Array }
  | { type: 'world'; n: number; patch: TilePatch; millis: number }
  | { type: 'patch'; patch: TilePatch }
  | { type: 'history'; canUndo: boolean; canRedo: boolean }
  | { type: 'found'; what: 'island' | 'lake' };
