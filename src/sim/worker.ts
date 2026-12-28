import { buildDetailNoise } from './detailNoise';
import { BIG } from './fire';
import { TILE, TILE_CELLS } from './grid';
import { toHalf } from './half';
import { Planet } from './planet';
import type { FromWorker, TilePatch, ToWorker } from './protocol';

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

let planet: Planet | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let paused = false;
let last = 0;
let strokeFromSea = false;
const found = new Set<string>();
let blazing = false, fireOwed = 0, fireTold = 0, sinceMap = 1;
/** Weather as shown. It eases towards the real answer: wind first, then warmth, then rain. */
let shown: { temp: Float32Array; rain: Float32Array; air: Float32Array; wind: Float32Array; order: Int32Array } | null = null;
let easing = false;

const send = (m: FromWorker, transfer: Transferable[] = []) => { scope.postMessage(m, transfer); };
const tellHistory = (p: Planet) => { send({ type: 'history', canUndo: p.canUndo, canRedo: p.canRedo, globals: p.globals }); };
const find = (what: 'island' | 'lake' | 'iceAge') => { if (!found.has(what)) { found.add(what); send({ type: 'found', what }); } };

function pack(p: Planet, tiles: ArrayLike<number>): TilePatch {
  const count = tiles.length * TILE_CELLS * 4;
  const s = new Float32Array(count), t = new Float32Array(count), m = new Float32Array(count);
  for (let k = 0; k < tiles.length; k++) p.writeTile(tiles[k]!, s, t, m, k * TILE_CELLS * 4);
  const half = (f: Float32Array) => { const out = new Uint16Array(count); for (let i = 0; i < count; i++) out[i] = toHalf(f[i]!); return out; };
  return { tiles: Uint16Array.from(tiles), surface: half(s), touch: half(t), matter: half(m) };
}

const buffers = (p: TilePatch): Transferable[] => [p.tiles.buffer, p.surface.buffer, p.touch.buffer, p.matter.buffer];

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
  if (p.thinkClimate(() => performance.now() - now > CLIMATE_MS)) {
    easing = true;
    if (p.climate.frozenShare > 0.45) find('iceAge');
  }
  const changed = p.settle(dt, TILES_PER_TICK);
  if (changed.length) {
    const patch = pack(p, changed);
    send({ type: 'patch', patch }, buffers(patch));
  }
  sinceMap += dt;
  if ((easing || fireTold) && sinceMap > 0.05) { showClimate(p, sinceMap); sinceMap = 0; }
  // The worker sleeps completely once the planet has settled.
  if (changed.length || p.climatePending || easing || fireTold) timer = setTimeout(tick, TICK_MS);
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
    shown = null; blazing = false; fireTold = 0; strokeFromSea = false; found.clear();
    const patch = pack(planet, Array.from({ length: planet.grid.tiles }, (_, i) => i));
    showClimate(planet, 1);
    send({ type: 'world', n: planet.grid.n, patch, millis: performance.now() - t0 }, buffers(patch));
    if (!noiseSent) {
      const data = buildDetailNoise(64);
      send({ type: 'noise', size: 64, data }, [data.buffer]);
      noiseSent = true;
    }
    tellHistory(planet);
    void planet.grid.neighbors; // build now, while nobody is pressing
  } else if (m.type === 'dabs' && planet) {
    const at = m.dabs[0];
    if (m.tool) {
      planet.begin(m.tool);
      strokeFromSea = m.tool === 'raise' && !!at && planet.heightNear(at.x, at.y, at.z) < planet.globals.sea - 0.006;
    }
    for (const dab of m.dabs) planet.apply(dab);
    if (strokeFromSea && at && planet.heightNear(at.x, at.y, at.z) > planet.globals.sea + 0.003) { strokeFromSea = false; find('island'); }
    if (planet.lakeSize > 90) find('lake');
    wake();
  } else if (m.type === 'dials' && planet) {
    if (m.start) planet.begin('dials');
    planet.setGlobals(m.globals);
    wake();
  } else if (m.type === 'lift' && planet) {
    planet.end();
    tellHistory(planet);
  } else if ((m.type === 'undo' || m.type === 'redo') && planet) {
    planet[m.type]();
    tellHistory(planet);
    wake();
  } else if (m.type === 'pause') {
    paused = m.paused;
    if (!paused) wake();
  }
};
