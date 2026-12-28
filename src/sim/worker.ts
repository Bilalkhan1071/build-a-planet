import { buildDetailNoise } from './detailNoise';
import { BIG } from './fire';
import { TILE, TILE_CELLS } from './grid';
import { toHalf } from './half';
import { Planet } from './planet';
import type { FromWorker, TilePatch, ToWorker } from './protocol';
import { explain } from './why';

interface Scope {
  postMessage(message: FromWorker, transfer: Transferable[]): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
}
const scope = self as unknown as Scope;

const TICK_MS = 1000 / 60;
const FIRE_STEP = 1 / 28;
/** Tiles settled per tick. A whole planet takes about six ticks. */
const TILES_PER_TICK = 260;
/** Milliseconds per tick spent on climate, so clay always comes first. */
const CLIMATE_MS = 5;
/** More when nobody is sculpting. */
const CLIMATE_MS_IDLE = 13;
const ANIMAL_STEP = 1 / 8;
/** Ages per second with the Time dial right up. */
const FASTEST = 5;
let speed = 0, aged = 0, animalOwed = 0, hadAnimals = false;

let planet: Planet | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let paused = false;
let last = 0;
let strokeFromSea = false;
const found = new Set<string>();
let blazing = false, fireOwed = 0, fireTold = 0, sinceMap = 1;
/** Weather as shown. It eases towards the real answer: wind first, then warmth, then rain. */
let shown: { temp: Float32Array; rain: Float32Array; air: Float32Array; wind: Float32Array; order: Int32Array } | null = null;
let easing = false, smoking = false;

const send = (m: FromWorker, transfer: Transferable[] = []) => { scope.postMessage(m, transfer); };
const tellHistory = (p: Planet) => { send({ type: 'history', canUndo: p.canUndo, canRedo: p.canRedo, globals: p.globals, ring: p.ring }); };
const find = (what: 'island' | 'lake' | 'iceAge') => { if (!found.has(what)) { found.add(what); send({ type: 'found', what }); } };

function pack(p: Planet, tiles: ArrayLike<number>): TilePatch {
  const count = tiles.length * TILE_CELLS * 4;
  const s = new Float32Array(count), t = new Float32Array(count), m = new Float32Array(count), f = new Float32Array(count);
  for (let k = 0; k < tiles.length; k++) p.writeTile(tiles[k]!, s, t, m, f, k * TILE_CELLS * 4);
  const half = (from: Float32Array) => { const out = new Uint16Array(count); for (let i = 0; i < count; i++) out[i] = toHalf(from[i]!); return out; };
  return { tiles: Uint16Array.from(tiles), surface: half(s), touch: half(t), matter: half(m), flow: half(f) };
}

const buffers = (p: TilePatch): Transferable[] => [p.tiles.buffer, p.surface.buffer, p.touch.buffer, p.matter.buffer, p.flow.buffer];

/** Cell for each texel, reading each face row by row. */
function rowOrder(p: Planet): Int32Array {
  const { grid } = p.climate, { n } = grid, out = new Int32Array(grid.cells);
  for (let tile = 0; tile < grid.tiles; tile++) {
    const { face, tx, ty } = grid.tileOrigin(tile);
    for (let k = 0; k < TILE_CELLS; k++) out[face * n * n + (ty + Math.floor(k / TILE)) * n + tx + (k % TILE)] = tile * TILE_CELLS + k;
  }
  return out;
}

function showClimate(p: Planet, dt: number): void {
  const { climate } = p, cells = climate.temp.length;
  if (!shown) {
    shown = { temp: climate.temp.slice(), rain: climate.rain.slice(), air: climate.air.slice(), wind: climate.wind.slice(), order: rowOrder(p) };
  }
  let far = 0;
  const ease = (f: Float32Array, to: Float32Array, rate: number, scale: number) => {
    const k = 1 - Math.max(0, 1 - dt * rate);
    for (let i = 0; i < f.length; i++) { const gap = to[i]! - f[i]!; f[i] = f[i]! + gap * k; far = Math.max(far, Math.abs(gap) * scale); }
  };
  ease(shown.wind, climate.wind, 4, 1);
  ease(shown.temp, climate.temp, 2.4, 0.03);
  ease(shown.air, climate.air, 1.6, 1);
  ease(shown.rain, climate.rain, 1.1, 1);
  easing = far > 0.004;

  const smoke = new Float32Array(cells);
  if (p.fire.size) for (const c of p.fire.cells) smoke[p.climateCell(c)]! += 0.16;
  for (const v of p.vents) {
    const c = p.climateCell(v.cell), thick = Math.min(1, v.left / 5);
    smoke[c]! += thick * 1.6;
    for (let k = 0; k < 4; k++) smoke[climate.grid.neighbors[c * 4 + k]!]! += thick * 0.8;
  }
  const air = new Uint16Array(cells * 4), wind = new Uint16Array(cells * 4);
  for (let i = 0; i < cells; i++) {
    const c = shown.order[i]!, o = i * 4;
    air[o] = toHalf(shown.temp[c]!); air[o + 1] = toHalf(shown.rain[c]!); air[o + 2] = toHalf(shown.air[c]!); air[o + 3] = toHalf(Math.min(1, smoke[c]!));
    for (let k = 0; k < 3; k++) wind[o + k] = toHalf(shown.wind[c * 3 + k]!);
  }
  send({ type: 'climate', n: climate.grid.n, air, wind }, [air.buffer, wind.buffer]);
}

function burn(p: Planet, dt: number): void {
  if (!p.fire.size && !fireTold) { fireOwed = 0; return; }
  for (fireOwed += dt; fireOwed > FIRE_STEP; fireOwed -= FIRE_STEP) p.fire.spread();
  const { size } = p.fire;
  if (!blazing && size > BIG) { blazing = true; send({ type: 'found', what: 'blaze' }); }
  if (size === 0 && blazing) { blazing = false; send({ type: 'found', what: 'burntOut' }); }
  if (size !== fireTold) { send({ type: 'fire', size }); fireTold = size; }
}

function tick(): void {
  timer = null;
  if (!planet || paused) return;
  const p = planet, now = performance.now(), dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  burn(p, dt);
  const allowed = p.busy ? CLIMATE_MS : CLIMATE_MS_IDLE;
  if (p.thinkClimate(() => performance.now() - now > allowed)) {
    easing = true;
    tellMood(p);
    if (p.climate.frozenShare > 0.45) find('iceAge');
  }
  // Time: each age wears the land a little, then climate and rivers catch up before the next one.
  aged = speed > 0 ? Math.min(aged + dt * speed * FASTEST, 1) : 0;
  if (aged >= 1 && !p.busy && !p.climatePending) { const fresh = !p.canUndo; p.age(); aged = 0; if (fresh) tellHistory(p); }

  const living = p.animals.all.length > 0;
  if (living || hadAnimals) {
    for (animalOwed += dt; animalOwed > ANIMAL_STEP; animalOwed -= ANIMAL_STEP) {
      p.animals.step(ANIMAL_STEP);
      const data = p.animals.pack();
      send({ type: 'animals', data }, [data.buffer]);
      hadAnimals = living;
    }
    // Grog waits his turn while someone is sculpting.
    if (p.busy) p.animals.smashes = [];
    for (const at of p.animals.smashes) {
      const first = !p.canUndo, dab = p.stomp(...at);
      send({ type: 'stomp', x: dab.x, y: dab.y, z: dab.z, radius: dab.radius });
      if (first) tellHistory(p);
    }
    p.animals.smashes = [];
  }
  const changed = p.settle(dt, TILES_PER_TICK);
  if (changed.length) {
    const patch = pack(p, changed);
    send({ type: 'patch', patch }, buffers(patch));
  }
  sinceMap += dt;
  if ((easing || fireTold || smoking || p.vents.length) && sinceMap > 0.05) { smoking = p.vents.length > 0; showClimate(p, sinceMap); sinceMap = 0; }
  // The worker sleeps completely once the planet has settled.
  if (changed.length || p.climatePending || easing || fireTold || smoking || p.vents.length || living || hadAnimals || speed > 0) timer = setTimeout(tick, TICK_MS);
}

const tellLoose = (p: Planet) => { send({ type: 'loose', loose: p.animals.grogs > 0 }); };

function tellMood(p: Planet): void {
  let temp = 0, green = 0, ice = 0, rain = 0, n = 0, land = 0;
  for (let i = 0; i < p.grid.cells; i += 211) {
    n++; temp += p.tempOf(i); ice += p.ice[i]!; rain += p.rainOf(i);
    if (p.above(i) > 0) { land++; green += p.green[i]!; }
  }
  send({ type: 'mood', mood: { temp: temp / n, green: green / Math.max(1, land), ice: ice / n, rain: rain / n } });
}

function wake(): void {
  if (timer !== null || paused) return;
  last = performance.now();
  timer = setTimeout(tick, 0);
}

let noiseSent = false;
scope.onmessage = ({ data: m }) => {
  if (m.type === 'create') {
    const t0 = performance.now();
    planet = new Planet(m.seed);
    shown = null; blazing = false; fireTold = 0; strokeFromSea = false; found.clear(); speed = 0; hadAnimals = true;
    const patch = pack(planet, Array.from({ length: planet.grid.tiles }, (_, i) => i));
    showClimate(planet, 1);
    send({ type: 'world', n: planet.grid.n, patch, millis: performance.now() - t0 }, buffers(patch));
    if (!noiseSent) {
      const data = buildDetailNoise(64);
      send({ type: 'noise', size: 64, data }, [data.buffer]);
      noiseSent = true;
    }
    tellHistory(planet);
    tellMood(planet);
    tellLoose(planet);
    wake();
  } else if (m.type === 'dabs' && planet) {
    const at = m.dabs[0];
    if (m.tool) {
      planet.begin(m.tool);
      strokeFromSea = m.tool === 'raise' && !!at && planet.heightNear(at.x, at.y, at.z) < planet.globals.sea - 0.006;
    }
    for (const dab of m.dabs) planet.apply(dab);
    if (m.tool === 'meteor' && at) {
      const hit = planet.animals.blast(at.x, at.y, at.z, at.radius);
      if (hit.gone) send({ type: 'blasted', ...hit });
      if (hit.grog) tellLoose(planet);
    }
    if (strokeFromSea && at && planet.heightNear(at.x, at.y, at.z) > planet.globals.sea + 0.003) { strokeFromSea = false; find('island'); }
    if (planet.lakeSize > 90) find('lake');
    wake();
  } else if (m.type === 'dials' && planet) {
    if (m.start) planet.begin('dials');
    planet.setGlobals(m.globals);
    wake();
  } else if (m.type === 'ask' && planet) {
    if (m.cancel) { planet.cancel(); tellHistory(planet); }
    send({ type: 'why', why: explain(planet, m.x, m.y, m.z) });
    wake();
  } else if (m.type === 'time') {
    speed = m.speed;
    if (speed === 0 && planet && !planet.busy && !planet.animals.grogs) { planet.end(); tellHistory(planet); }
    wake();
  } else if (m.type === 'drop' && planet) {
    const ok = planet.animals.drop(m.kind, m.x, m.y, m.z);
    send({ type: 'dropped', kind: m.kind, ok });
    tellLoose(planet);
    wake();
  } else if (m.type === 'recall' && planet) {
    planet.animals.recall();
    tellLoose(planet);
    wake();
  } else if (m.type === 'lift' && planet) {
    planet.end();
    tellHistory(planet);
  } else if ((m.type === 'undo' || m.type === 'redo') && planet) {
    // Undoing his mess sends Grog home too, or he would only start again.
    if (m.type === 'undo' && planet.animals.grogs) { planet.animals.recall(); tellLoose(planet); }
    planet[m.type]();
    tellHistory(planet);
    wake();
  } else if (m.type === 'pause') {
    paused = m.paused;
    if (!paused) wake();
  }
};
