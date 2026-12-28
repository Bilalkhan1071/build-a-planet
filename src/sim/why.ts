import { biomeAt } from './life';
import type { Planet } from './planet';
import { Rivers } from './rivers';

export interface Why { title: string; reason: string; facts: string }

/** Compass name of a direction at a place. East is the way the planet turns. */
export function compass(x: number, z: number, wx: number, wy: number, wz: number): string {
  const flat = Math.hypot(x, z) || 1, east = (wx * z - wz * x) / flat, north = wy / flat;
  const e = Math.abs(east), n = Math.abs(north), slim = 0.4142; // tan(22.5 degrees)
  const v = n < e * slim ? '' : north > 0 ? 'north' : 'south', h = e < n * slim ? '' : east > 0 ? 'east' : 'west';
  return v + h || 'east';
}

/**
 * Explains a place using only numbers from the simulation. It walks upwind
 * through the solved climate to see what the air met on its way here: sea,
 * long stretches of land, or a range that wrung the rain out.
 */
export function explain(p: Planet, x: number, y: number, z: number): Why {
  const i = p.grid.cellAt(x, y, z), { climate } = p, k = climate.grid;
  const h = p.above(i), temp = p.tempOf(i), rain = p.rainOf(i), hand = p.warm[i]!, damp = p.damp[i]!;
  const at = p.climateCell(i), nb = k.neighbors, w = climate.wind;

  // --- walk upwind ---
  let c = at, land = 0, metSea = false, ridge = 0, ridgeRain = 0, ridgeSteps = 0;
  for (let s = 0; s < 22; s++) {
    let best = c, most = 0;
    for (let e = 0; e < 4; e++) {
      const o = nb[c * 4 + e]!, d = k.dir;
      const from = -((d[o * 3]! - d[c * 3]!) * w[c * 3]! + (d[o * 3 + 1]! - d[c * 3 + 1]!) * w[c * 3 + 1]! + (d[o * 3 + 2]! - d[c * 3 + 2]!) * w[c * 3 + 2]!);
      if (from > most) { most = from; best = o; }
    }
    if (best === c) break;
    c = best;
    if (climate.open[c]! > 0.6) { metSea = true; break; }
    land++;
    if (climate.height[c]! > ridge) { ridge = climate.height[c]!; ridgeSteps = s + 1; }
    ridgeRain = Math.max(ridgeRain, climate.rain[c]!);
  }
  const o = at * 3, windy = Math.hypot(w[o]!, w[o + 1]!, w[o + 2]!);
  const from = compass(x, z, -w[o]!, -w[o + 1]!, -w[o + 2]!);
  const high = h > 0.045, polar = Math.abs(y) > 0.8, middle = Math.abs(y) < 0.3;
  const shadow = ridge > Math.max(h, 0) + 0.022 && ridgeRain > climate.rain[at]! * 1.5 && ridgeSteps < 14;
  const sinking = climate.rising[at]! < -0.35, rising = climate.rising[at]! > 0.5;
  const weak = p.globals.sun < 0.85, strong = p.globals.sun > 1.15, tipped = p.globals.tilt > 55;

  const cold = (): string => {
    if (hand < -0.25) return 'You chilled this spot, and it stayed cold.';
    if (high && temp + h * 230 > -4) return 'It is high up, and air gets colder the higher you go.';
    if (weak) return 'The sun is too weak to keep it warm.';
    if (tipped && middle) return 'The planet is tipped over, so the middle gets the least sun.';
    return polar ? 'Sunlight only skims the poles, so little warmth arrives.' : 'It is far from the warm middle, so sunlight comes in low and weak.';
  };
  const dry = (): string => {
    if (temp > 47) return hand > 0.2 ? 'You baked it. Nothing can grow in this heat.' : strong ? 'The sun is so strong that the ground bakes.' : 'It is too hot for plants.';
    if (shadow) return `The mountains to the ${from} take most of the rain.`;
    if (sinking) return 'Dry air sinks here, and sinking air does not make clouds.';
    if (temp < 6) return 'The air is too cold to carry much water.';
    if (land > 7) return `Wind from the ${from} crosses a lot of land and drops its rain on the way.`;
    return 'The wind that gets here has little water left to give.';
  };
  const wet = (): string => {
    if (damp > 0.12 && rain - damp < 0.44) return 'You watered it, and plants moved in.';
    if (p.riverNear(i) > 0.3 && rain < 0.5) return 'A river waters the ground here.';
    if (rising) return 'Warm, wet air rises here and rains straight back down.';
    if (metSea && climate.lift[at]! > 0.05) return `Wet wind from the ${from} climbs these slopes and drops its rain.`;
    if (metSea && land < 8) return `Wind from the ${from} brings rain in from the sea.`;
    return 'Enough rain falls here for roots to hold on.';
  };

  let title: string, reason: string;
  const river = Rivers.size(p.rivers.flow[i]!);
  if (p.lava[i]! > 0.25) { title = 'Lava'; reason = 'Fresh from the volcano. It will cool into new land.'; }
  else if (p.fire.flame[i]! > 0) { title = 'Wildfire'; reason = `Dry plants are burning, and the wind pushes the fire ${compass(x, z, w[o]!, w[o + 1]!, w[o + 2]!)}.`; }
  else if (h < 0) {
    if (p.ice[i]! > 0.5) { title = 'Frozen sea'; reason = cold(); }
    else if (h > -0.012) { title = 'Shallows'; reason = 'The clay is just under the water, so the glaze looks pale.'; }
    else { title = 'Deep sea'; reason = temp > 18 ? 'Warm water. A lot of the planet’s rain starts here.' : 'Cool water gives the wind only a little rain to carry.'; }
  } else if (p.water[i]! > 0) { title = p.ice[i]! > 0.5 ? 'Frozen lake' : 'Lake'; reason = p.ice[i]! > 0.5 ? cold() : 'Water ran downhill and found a hollow with no way out.'; }
  else if (p.fire.ash[i]! > 0.3) { title = 'Burnt ground'; reason = 'A fire came through. The ash will feed what grows next.'; }
  else if (river > 0.35 && p.ice[i]! < 0.5) {
    const share = Math.max(1, Math.round((p.rivers.flow[i]! / Math.max(1, p.totalRunoff)) * 100));
    title = 'River'; reason = `It gathers about ${share}% of all the rain that runs off the land.`;
  } else {
    title = biomeAt(temp, rain);
    if (title === 'Ice' || title === 'Tundra') reason = cold();
    else if (title === 'Desert') reason = dry();
    else if (title === 'Grassland') reason = shadow ? `The mountains to the ${from} take some of the rain, so only grass grows.` : p.riverNear(i) > 0.3 ? 'A river helps, but there is not enough rain for trees.' : 'There is enough rain for grass, but not for trees.';
    else reason = wet();
  }
  const facts = `${Math.round(temp)}°`.replace('-', '−') + ` · ${rain < 0.26 ? 'little rain' : rain < 0.5 ? 'some rain' : 'lots of rain'}` + (windy > 0.12 ? ` · wind from the ${from}` : ' · still air');
  return { title, reason, facts };
}
