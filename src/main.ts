import * as THREE from 'three';
import { Sound } from './audio/sound';
import { World, type Layout } from './render/world';
import type { Dab, Tool as SimTool } from './sim/planet';
import type { FromWorker, ToWorker } from './sim/protocol';
import { kiln } from './skins/kiln';
import { Hands } from './ui/hands';
import { Hints } from './ui/hints';
import { Shelf } from './ui/shelf';
import { Sun } from './ui/sun';
import { FEEL, TOOLS } from './ui/tools';

const FINGERS = [0.062, 0.105, 0.17];
const DAB_SECONDS = 1 / 60;
const DAB_STRENGTH = 0.0019;
const FIRST_SEED = 21;

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

function sorry(why?: string): void {
  document.getElementById('sorry')!.hidden = false;
  if (why) document.getElementById('sorry-why')!.textContent = why;
}

function start(): void {
  const world = new World(canvas, kiln);
  const sound = new Sound();
  const hints = new Hints();
  const worker = new Worker(new URL('./sim/worker.ts', import.meta.url), { type: 'module' });
  const tell = (m: ToWorker) => { worker.postMessage(m); };
  const seed = Number(new URLSearchParams(location.search).get('seed')) || FIRST_SEED;

  // Laptop and phone get their own composition.
  const layout = (): Layout => {
    const w = innerWidth, h = innerHeight, aspect = w / h;
    return aspect >= 1 ? { cx: 0.5 + Math.min(0.06, 60 / w), cy: 0.5, radius: Math.min(0.435, aspect * 0.3) }
      : { cx: 0.5, cy: 0.455, radius: Math.min(0.33, aspect * 0.46) };
  };
  const center = () => { const l = layout(); return { x: l.cx * innerWidth, y: l.cy * innerHeight }; };
  const resize = () => { world.resize(innerWidth, innerHeight, layout()); };
  resize();
  const sun = new Sun(world.sun, () => ({ ...center(), r: world.screenRadius / world.zoom }));
  addEventListener('resize', () => { resize(); sun.place(); });

  const upright = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.38, -0.5, -0.3));
  world.planet.quaternion.copy(upright);

  const hands = new Hands(canvas, world, center);
  const shelf = new Shelf(() => { hands.tool = shelf.tool; sound.wake(); sound.tap(); });
  hands.onSpin = () => { hints.didSpin(); };
  hands.onTouch = () => { sound.wake(); };
  addEventListener('pointerup', () => { sound.wake(); }); // iPhones only allow sound once a touch ends

  const bell = document.getElementById('sound')!;
  const undoButton = document.getElementById('undo') as HTMLButtonElement, redoButton = document.getElementById('redo') as HTMLButtonElement;
  const step = (type: 'undo' | 'redo') => {
    if ((type === 'undo' ? undoButton : redoButton).disabled) return;
    tell({ type }); sound.wake(); sound.spring(type === 'undo');
  };
  undoButton.addEventListener('click', () => { step('undo'); });
  redoButton.addEventListener('click', () => { step('redo'); });
  canvas.addEventListener('dblclick', (e) => { if (!world.pick(e.clientX, e.clientY)) hands.settle(upright); });

  const toggleSound = () => {
    sound.setOn(!sound.on);
    bell.setAttribute('aria-pressed', String(sound.on));
    document.getElementById('sound-label')!.textContent = sound.on ? 'Sound on' : 'Sound off';
    sound.tap();
  };
  bell.addEventListener('click', toggleSound);
  addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'z' && !e.altKey) { e.preventDefault(); step(e.shiftKey ? 'redo' : 'undo'); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tool = TOOLS[Number(e.key) - 1];
    if (tool) shelf.pickTool(tool);
    if (e.key === '0') hands.settle(upright);
    if (e.key === '[') shelf.pickSize(shelf.size - 1);
    if (e.key === ']') shelf.pickSize(shelf.size + 1);
    if (e.key === 'm') toggleSound();
  });

  let born = 0;
  worker.onmessage = ({ data: m }: MessageEvent<FromWorker>) => {
    world.receive(m);
    if (m.type === 'noise') {
      born = performance.now();
      document.body.classList.add('ready');
      performance.mark('first-planet');
      setTimeout(() => { hints.welcome(); }, calm.matches ? 300 : 2300);
    } else if (m.type === 'found') { hints[m.what](); sound.bowl(); }
    else if (m.type === 'history') { undoButton.disabled = !m.canUndo; redoButton.disabled = !m.canRedo; }
  };
  worker.onerror = () => { sorry('Something cracked in the kiln. Reloading the page should fix it.'); };
  tell({ type: 'create', seed });

  // --- sculpting ---
  let last: THREE.Vector3 | null = null;
  let owed = 0, pressedFor = 0, sincePrint = 0, crumbs = 0;
  let using: SimTool = 'raise';
  const along = new THREE.Vector3(0, 1, 0);

  const sculpt = (at: THREE.Vector3 | null, dt: number): void => {
    if (!at) {
      if (last) { sound.work(null); tell({ type: 'lift' }); }
      last = null; owed = 0;
      return;
    }
    const radius = FINGERS[shelf.size]! / Math.sqrt(world.zoom);
    const first = !last;
    const from = last ?? at.clone();
    const moved = from.distanceTo(at);
    if (first) { using = shelf.tool === 'spin' ? 'raise' : shelf.tool; if (using === 'raise' || using === 'carve') sound.thump(); sincePrint = 1; owed = DAB_SECONDS; pressedFor = 0; }
    if (moved > 0.002) along.copy(at).sub(from);
    along.projectOnPlane(at);
    if (along.lengthSq() < 1e-9) along.set(0.3, 1, 0.2).projectOnPlane(at);
    along.normalize();
    owed += dt; pressedFor += dt; sincePrint += moved / radius;

    const count = Math.min(Math.floor(owed / DAB_SECONDS), 6);
    owed -= count * DAB_SECONDS;
    const dabs: Dab[] = [];
    for (let i = 1; i <= count; i++) {
      const p = from.clone().lerp(at, i / count).normalize();
      const print = sincePrint > 1 && i === count;
      if (print) sincePrint = 0;
      dabs.push({ x: p.x, y: p.y, z: p.z, tx: along.x, ty: along.y, tz: along.z, radius, strength: DAB_STRENGTH, print });
    }
    if (count > 0) { tell(first ? { type: 'dabs', dabs, tool: using } : { type: 'dabs', dabs }); last = at.clone(); }
    if (first) last = at.clone();

    const h = Math.max(world.fields?.heightAt(at) ?? 0, 0);
    const feel = FEEL[using];
    sound.work(feel, (moved / Math.max(dt, 0.008)) * 0.5, h / 0.21, dt);
    if (feel.spray && !calm.matches) {
      crumbs += dt * feel.spray.rate;
      if (first || crumbs >= 1) {
        world.crumbs.toss(at.clone().multiplyScalar(1 + h), at, radius, first ? 12 : Math.floor(crumbs), feel.spray);
        crumbs = 0;
      }
    }
    if (pressedFor > 0.7) hints.didUse(using);
  };

  // --- loop ---
  const tints = Object.fromEntries(Object.entries(FEEL).map(([k, f]) => [k, new THREE.Vector3(...f.tint)])) as Record<SimTool, THREE.Vector3>;
  const timer = new THREE.Timer();
  timer.connect(document);
  let idle = 9, drift = 0, lost = false, clock = 0, previous = 0;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });
  canvas.addEventListener('webglcontextrestored', () => { lost = false; });
  document.addEventListener('visibilitychange', () => {
    tell({ type: 'pause', paused: document.hidden });
    if (document.hidden) { hands.release(); sound.work(null); sound.rest(); } else sound.resume();
  });

  world.renderer.setAnimationLoop((now) => {
    timer.update(now);
    const dt = Math.min(timer.getDelta(), 0.05);
    if (lost || !born) return;
    if (previous && performance.now() - born > 3500) world.watchSpeed(now - previous);
    previous = now;
    clock += dt;
    world.time = clock;
    world.reveal = calm.matches ? 1 : Math.min(1, (performance.now() - born) / 2400);

    hands.update(dt);
    const busy = hands.press ?? (hands.tool === 'spin' ? null : hands.keyPress);
    idle = busy || hands.spinning || hands.keysActive || hands.hover && world.pick(hands.hover.x, hands.hover.y) && hands.tool !== 'spin' ? 0 : idle + dt;
    // Left alone, the wheel turns slowly. It waits while you work.
    const want = calm.matches || idle < 1.6 ? 0 : 0.075;
    drift += (want - drift) * Math.min(1, dt * 1.6);
    world.planet.rotateY(drift * dt);

    const at = busy ? world.pick(busy.x, busy.y) : null;
    sculpt(at, dt);
    const show = at ?? (hands.hover && hands.tool !== 'spin' && !hands.spinning ? world.pick(hands.hover.x, hands.hover.y) : null);
    world.setBrush(show, FINGERS[shelf.size]! / Math.sqrt(world.zoom), tints[shelf.tool === 'spin' ? 'raise' : shelf.tool], dt);
    canvas.dataset.hold = hands.spinning ? 'spinning' : show ? 'raise' : 'spin';
    world.render(dt);
  });

  if (import.meta.env.DEV) Object.assign(window, { planet: world });
}

const probe = document.createElement('canvas').getContext('webgl2');
if (!probe) sorry();
else {
  probe.getExtension('WEBGL_lose_context')?.loseContext();
  try { start(); } catch (e) { console.error(e); sorry(); }
}
