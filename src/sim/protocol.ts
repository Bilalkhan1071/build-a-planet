import type { Species } from './animals';
import type { Globals } from './climate';
import type { Dab, Tool } from './planet';
import type { Why } from './why';

export type ToWorker =
  | { type: 'create'; seed: number }
  /** `tool` is set on the first message of a stroke. */
  | { type: 'dabs'; dabs: Dab[]; tool?: Tool }
  /** `start` on the first message of a drag. */
  | { type: 'dials'; globals: Globals; start: boolean }
  | { type: 'lift' }
  /** The press turned out to be a tap: undo its mark, if any, and explain the place. */
  | { type: 'ask'; x: number; y: number; z: number; cancel: boolean }
  /** 0 = time stands still, 1 = ages rush by. */
  | { type: 'time'; speed: number }
  | { type: 'drop'; kind: Species; x: number; y: number; z: number }
  | { type: 'recall' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'pause'; paused: boolean };

export interface TilePatch {
  tiles: Uint16Array;
  /** Half floats, 4 per cell, tile after tile. */
  surface: Uint16Array;
  touch: Uint16Array;
  matter: Uint16Array;
  flow: Uint16Array;
}

export interface Mood { temp: number; green: number; ice: number; rain: number }

export type FromWorker =
  | { type: 'noise'; size: number; data: Uint8Array }
  | { type: 'world'; n: number; patch: TilePatch; millis: number }
  | { type: 'patch'; patch: TilePatch }
  /** Coarse weather maps, face by face: [sea-level temp, rain, damp air, smoke] and [wind xyz, -]. */
  | { type: 'climate'; n: number; air: Uint16Array; wind: Uint16Array }
  | { type: 'history'; canUndo: boolean; canRedo: boolean; globals: Globals; ring: number }
  | { type: 'why'; why: Why }
  | { type: 'animals'; data: Float32Array }
  | { type: 'dropped'; kind: Species; ok: boolean }
  /** Grog hit something. */
  | { type: 'stomp'; x: number; y: number; z: number; radius: number }
  | { type: 'loose'; loose: boolean }
  | { type: 'blasted'; gone: number; grog: boolean }
  | { type: 'mood'; mood: Mood }
  | { type: 'fire'; size: number }
  | { type: 'found'; what: 'island' | 'lake' | 'blaze' | 'burntOut' | 'iceAge' };
