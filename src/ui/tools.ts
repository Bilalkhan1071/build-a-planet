import type { Spray } from '../render/crumbs';
import type { Tool as SimTool } from '../sim/planet';

export type Tool = SimTool | 'animals' | 'spin';
/** In shelf order. The first nine answer to the number keys. */
export const TOOLS: Tool[] = ['raise', 'carve', 'smooth', 'water', 'heat', 'cool', 'volcano', 'meteor', 'smash', 'animals', 'spin'];
export type BrushTool = SimTool | 'animals';

interface Feel {
  /** Brush outline color, linear light. */
  tint: [number, number, number];
  spray: Spray | null;
  /** Body of the sound: filter center, sharpness, loudness. */
  tone: number; edge: number; level: number;
  /** Small notes sprinkled on top: base pitch and how many a second. */
  notes?: { pitch: number; rate: number };
}

const CLAY: Spray['colors'] = [[0.2, 0.062, 0.034], [0.36, 0.12, 0.06], [0.52, 0.18, 0.09]];

export const FEEL: Record<BrushTool, Feel> = {
  volcano: { tint: [1, 0.3, 0.04], tone: 95, edge: 1.4, level: 0.75, notes: { pitch: 120, rate: 5 },
    spray: { colors: [[1, 0.2, 0.02], [1, 0.5, 0.08], [0.12, 0.05, 0.04]], glow: 0.9, rate: 85, size: 0.013, up: 0.5, gravity: 0.95, from: 0 } },
  meteor: { tint: [1, 0.45, 0.1], tone: 0, edge: 1, level: 0, spray: null },
  smash: { tint: [0.05, 0.035, 0.03], tone: 0, edge: 1, level: 0, spray: null },
  animals: { tint: [0.93, 0.9, 0.8], tone: 0, edge: 1, level: 0, spray: null },
  raise: { tint: [0.93, 0.9, 0.8], tone: 230, edge: 2.4, level: 0.34,
    spray: { colors: CLAY, glow: 0, rate: 46, size: 0.012, up: 0.27, gravity: 0.95, from: 0 } },
  carve: { tint: [0.05, 0.035, 0.03], tone: 620, edge: 1.3, level: 0.3,
    spray: { colors: CLAY, glow: 0, rate: 80, size: 0.016, up: 0.36, gravity: 0.95, from: 0 } },
  smooth: { tint: [0.85, 0.62, 0.16], tone: 420, edge: 0.8, level: 0.16, spray: null },
  water: { tint: [0.1, 0.42, 0.75], tone: 950, edge: 0.9, level: 0.26, notes: { pitch: 620, rate: 9 },
    spray: { colors: [[0.03, 0.16, 0.42], [0.12, 0.4, 0.55], [0.5, 0.7, 0.75]], glow: 0.35, rate: 90, size: 0.011, up: -0.12, gravity: 1.3, from: 0.2 } },
  heat: { tint: [1, 0.24, 0.03], tone: 150, edge: 1.1, level: 0.5, notes: { pitch: 190, rate: 7 },
    spray: { colors: [[1, 0.22, 0.02], [1, 0.45, 0.06], [0.9, 0.12, 0.01]], glow: 1, rate: 60, size: 0.008, up: 0.2, gravity: -0.12, from: 0 } },
  cool: { tint: [0.62, 0.86, 0.95], tone: 2600, edge: 0.7, level: 0.09, notes: { pitch: 2100, rate: 6 },
    spray: { colors: [[0.85, 0.92, 0.95], [0.6, 0.78, 0.85]], glow: 0.55, rate: 55, size: 0.009, up: -0.05, gravity: 0.16, from: 0.15 } },
};
