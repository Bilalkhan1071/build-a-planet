import type { Vector3 } from 'three';
import { biomeAt } from '../sim/life';

export const VIEWS = ['planet', 'warmth', 'wind', 'rain', 'lands'] as const;
export type View = (typeof VIEWS)[number];

const LEGENDS: Record<Exclude<View, 'planet'>, string> = {
  warmth: '<b>How warm it is</b><i class="ramp warmth"></i><span class="ends"><span>\u221240\u00b0</span><span>0\u00b0</span><span>50\u00b0</span></span><small>Each line is 10 degrees.</small>',
  wind: '<b>Where the wind blows</b><i class="ramp wind"></i><span class="ends"><span>Still</span><span>Strong</span></span><small>Streaks drift the way the air moves.</small>',
  rain: '<b>How much rain falls</b><i class="ramp rain"></i><span class="ends"><span>Dry</span><span>Soaked</span></span><small>Look behind the mountains.</small>',
  lands: '<b>What grows there</b><ul>' + ['Ice', 'Tundra', 'Desert', 'Grassland', 'Forest', 'Jungle'].map((b) => `<li><i class="swatch ${b.toLowerCase()}"></i>${b}</li>`).join('') + '</ul>',
};

export function showLegend(view: View): void {
  const el = document.getElementById('legend')!;
  el.hidden = view === 'planet';
  if (view !== 'planet') el.innerHTML = LEGENDS[view];
  document.body.dataset.view = view;
}

export interface Spot { height: number; water: number; temp: number; rain: number; wind: Vector3 }

/** The little label that follows the pointer in a data view. */
export function describe(view: View, s: Spot, here: Vector3): string {
  if (view === 'warmth') return `${Math.round(s.temp)}\u00b0`.replace('-', '\u2212');
  if (view === 'rain') return s.rain < 0.12 ? 'Bone dry' : s.rain < 0.26 ? 'Dry' : s.rain < 0.44 ? 'Some rain' : s.rain < 0.7 ? 'Rainy' : 'Soaked';
  if (view === 'wind') {
    const speed = s.wind.length();
    if (speed < 0.12) return 'Hardly a breath';
    // East is the way the planet turns; north is towards its top.
    const flat = Math.hypot(here.x, here.z) || 1;
    const east = (s.wind.x * here.z - s.wind.z * here.x) / flat, north = s.wind.y / flat;
    const names = ['east', 'northeast', 'north', 'northwest', 'west', 'southwest', 'south', 'southeast'];
    const to = names[(Math.round(Math.atan2(north, east) / (Math.PI / 4)) + 8) % 8]!;
    return `${speed > 0.6 ? 'Strong' : speed > 0.3 ? 'Steady' : 'Light'}, blowing ${to}`;
  }
  if (s.height < 0) return s.temp < -10 ? 'Frozen sea' : 'Sea';
  return s.water > 0.0006 ? 'Lake' : biomeAt(s.temp, s.rain);
}
