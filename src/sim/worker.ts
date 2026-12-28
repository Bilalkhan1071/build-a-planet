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

const send = (m: FromWorker, transfer: Transferable[] = []) => scope.postMessage(m, transfer);

function pack(p: Planet, tiles: ArrayLike<number>): TilePatch {
  const count = tiles.length * TILE_CELLS * 4;
  const s = new Float32Array(count), t = new Float32Array(count);
  for (let k = 0; k < tiles.length; k++) p.writeTile(tiles[k]!, s, t, k * TILE_CELLS * 4);
  const surface = new Uint16Array(count), touch = new Uint16Array(count);
  for (let i = 0; i < count; i++) { surface[i] = toHalf(s[i]!); touch[i] = toHalf(t[i]!); }
  return { tiles: Uint16Array.from(tiles), surface, touch };
}

const buffers = (p: TilePatch): Transferable[] => [p.tiles.buffer, p.surface.buffer, p.touch.buffer];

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
  } else if (m.type === 'dabs' && planet) {
    const at = m.dabs[0];
    if (m.start && at) strokeFromSea = planet.heightNear(at.x, at.y, at.z) < -0.006;
    for (const dab of m.dabs) planet.raise(dab);
    if (strokeFromSea && at && planet.heightNear(at.x, at.y, at.z) > 0.003) {
      strokeFromSea = false;
      send({ type: 'island' });
    }
    wake();
  } else if (m.type === 'pause') {
    paused = m.paused;
    if (!paused) wake();
  }
};
