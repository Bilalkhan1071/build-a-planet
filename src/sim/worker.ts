import { buildDetailNoise } from './detailNoise';
import { TILE_CELLS } from './grid';
import { toHalf } from './half';
import { Planet } from './planet';
import type { FromWorker, TilePatch, ToWorker } from './protocol';

interface Scope {
  postMessage(message: FromWorker, transfer: Transferable[]): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
}
const scope = self as unknown as Scope;

const TICK_MS = 1000 / 60;
let planet: Planet | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let paused = false;
let last = 0;
let strokeFromSea = false;
let lakeFound = false;

const send = (m: FromWorker, transfer: Transferable[] = []) => scope.postMessage(m, transfer);

const tellHistory = (p: Planet) => { send({ type: 'history', canUndo: p.canUndo, canRedo: p.canRedo }); };

function pack(p: Planet, tiles: ArrayLike<number>): TilePatch {
  const count = tiles.length * TILE_CELLS * 4;
  const s = new Float32Array(count), t = new Float32Array(count), m = new Float32Array(count);
  for (let k = 0; k < tiles.length; k++) p.writeTile(tiles[k]!, s, t, m, k * TILE_CELLS * 4);
  const half = (f: Float32Array) => { const out = new Uint16Array(count); for (let i = 0; i < count; i++) out[i] = toHalf(f[i]!); return out; };
  return { tiles: Uint16Array.from(tiles), surface: half(s), touch: half(t), matter: half(m) };
}

const buffers = (p: TilePatch): Transferable[] => [p.tiles.buffer, p.surface.buffer, p.touch.buffer, p.matter.buffer];

function tick(): void {
  timer = null;
  if (!planet || paused) return;
  const now = performance.now();
  const changed = planet.settle(Math.min((now - last) / 1000, 0.05));
  last = now;
  if (changed.length) {
    const patch = pack(planet, changed);
    send({ type: 'patch', patch }, buffers(patch));
    timer = setTimeout(tick, TICK_MS);
  }
}

/** The worker sleeps completely once the planet has settled. */
function wake(): void {
  if (timer !== null || paused) return;
  last = performance.now();
  timer = setTimeout(tick, 0);
}

scope.onmessage = ({ data: m }) => {
  if (m.type === 'create') {
    const t0 = performance.now();
    planet = new Planet(m.seed);
    const patch = pack(planet, Array.from({ length: planet.grid.tiles }, (_, i) => i));
    send({ type: 'world', n: planet.grid.n, patch, millis: performance.now() - t0 }, buffers(patch));
    const data = buildDetailNoise(64);
    send({ type: 'noise', size: 64, data }, [data.buffer]);
    void planet.grid.neighbors; // build now, while nobody is pressing
  } else if (m.type === 'dabs' && planet) {
    const at = m.dabs[0];
    if (m.tool) {
      planet.begin(m.tool);
      strokeFromSea = m.tool === 'raise' && !!at && planet.heightNear(at.x, at.y, at.z) < -0.006;
    }
    for (const dab of m.dabs) planet.apply(dab);
    if (strokeFromSea && at && planet.heightNear(at.x, at.y, at.z) > 0.003) {
      strokeFromSea = false;
      send({ type: 'found', what: 'island' });
    }
    if (!lakeFound && planet.lakeSize > 90) { lakeFound = true; send({ type: 'found', what: 'lake' }); }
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
