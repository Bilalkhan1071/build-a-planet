import * as THREE from 'three';
import { Sound } from './audio/sound';
import { World, type Layout } from './render/world';
import { BLAST_GROG } from './sim/animals';
import type { Dab, Tool as SimTool } from './sim/planet';
import type { FromWorker, Mood, ToWorker } from './sim/protocol';
import type { Why } from './sim/why';
import { kiln } from './skins/kiln';
import { Dials } from './ui/dials';
import { Hands } from './ui/hands';
import { Hints } from './ui/hints';
import { VIEWS, describe, showLegend } from './ui/looks';
import { Pen } from './ui/pen';
import { Shelf } from './ui/shelf';
import { Sun } from './ui/sun';
import { FEEL, TOOLS, type BrushTool } from './ui/tools';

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
  const world = new World(canvas, kiln, calm.matches);
  const sound = new Sound();
  const hints = new Hints();
  const worker = new Worker(new URL('./sim/worker.ts', import.meta.url), { type: 'module' });
  const tell = (m: ToWorker) => { worker.postMessage(m); };
  const seed = Number(new URLSearchParams(location.search).get('seed')) || FIRST_SEED;

  // Laptop and phone get their own composition.
  const layout = (): Layout => {
    const w = innerWidth, h = innerHeight, aspect = w / h;
    return aspect >= 1 ? { cx: 0.5, cy: 0.5, radius: Math.min(0.435, aspect * 0.275) }
      : { cx: 0.5, cy: 0.46, radius: Math.min(0.33, aspect * 0.46) };
  };
  const center = () => { const l = layout(); return { x: l.cx * innerWidth, y: l.cy * innerHeight }; };
  const resize = () => { world.resize(innerWidth, innerHeight, layout()); };
  resize();
  const sun = new Sun(world.sun, () => ({ ...center(), r: world.screenRadius / world.zoom }));
  addEventListener('resize', () => { resize(); sun.place(); });

  const upright = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.38, -0.5, -0.3));
  world.planet.quaternion.copy(upright);

  const hands = new Hands(canvas, world, center);
  const pen = new Pen();
  /** Seconds until a single-blow tool may strike again. A newly picked tool is always ready. */
  let blowWait = 0;
  const shelf = new Shelf(() => { if (hands.tool !== shelf.tool) blowWait = 0; hands.tool = shelf.tool; if (shelf.tool !== 'animals') pen.close(); sound.wake(); sound.tap(); });
  hands.onSpin = () => { hints.didSpin(); };
  hands.onTouch = () => { sound.wake(); hideTag(); pen.close(); };
  // Choosing the Animals tool opens the pen. Pressing it again closes it.
  document.querySelector('[data-tool=animals]')!.addEventListener('click', (e) => { pen.toggle((e as MouseEvent).detail === 0); });
  pen.onPick = (kind) => { sound.tap(); hints.ready(kind); };
  pen.onRecall = () => { tell({ type: 'recall' }); sound.spring(true); };

  const lamp = document.getElementById('night')!;
  const toggleNight = () => {
    world.night = !world.night;
    lamp.setAttribute('aria-pressed', String(world.night));
    document.getElementById('night-label')!.textContent = world.night ? 'Night' : 'Day';
    document.body.classList.toggle('night', world.night);
    sound.wake(); sound.tap();
  };
  lamp.addEventListener('click', toggleNight);
  addEventListener('pointerup', () => { sound.wake(); }); // iPhones only allow sound once a touch ends

  const bell = document.getElementById('sound')!;
  const undoButton = document.getElementById('undo') as HTMLButtonElement, redoButton = document.getElementById('redo') as HTMLButtonElement;
  const step = (type: 'undo' | 'redo') => {
    if ((type === 'undo' ? undoButton : redoButton).disabled) return;
    dials.stopTime();
    hideTag();
    snapshot(); tell({ type }); sound.wake(); sound.spring(type === 'undo');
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
    if (e.key === 'a') { shelf.pickTool('animals'); pen.toggle(true); }
    if (e.key === 'n') toggleNight();
    if (e.key === 's') shelf.pickTool('spin');
    if (e.key === 'Escape') { hideTag(); pen.close(); }
    if (e.key === 'm') toggleSound();
    if (e.key === 'v') shelf.pickView(VIEWS[(VIEWS.indexOf(shelf.view) + 1) % VIEWS.length]!);
    if (e.key === 'b' && !e.repeat) compare(true);
  });

  // --- views, dials, before and after ---
  shelf.onView = () => { world.setView(VIEWS.indexOf(shelf.view), calm.matches); showLegend(shelf.view); sound.wake(); sound.tap(); };
  showLegend('planet');

  const dials = new Dials();
  const takeDials = () => { world.sea = dials.values.sea; world.sun01 = dials.values.sun; sun.strength = dials.values.sun; };
  dials.onTurn = (globals, start) => {
    if (start) snapshot();
    tell({ type: 'dials', globals, start });
    takeDials();
    if (dialHeld === 'tilt') hands.settle(tipped(globals.tilt));
  };
  dials.onTime = (speed) => {
    if (speed > 0 && !timeRuns) snapshot();
    timeRuns = speed > 0;
    tell({ type: 'time', speed });
  };
  let timeRuns = false;
  dials.onDone = () => { tell({ type: 'lift' }); };
  let dialHeld: string | null = null;
  const tipped = (deg: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(0.24, 0, -THREE.MathUtils.degToRad(deg)));
  dials.onHold = (name) => {
    if (name && !dialHeld) { sound.wake(); sound.tap(); }
    dialHeld = name;
    world.showSpindle(name === 'tilt');
  };
  const dialPanel = document.getElementById('dials')!, worldButton = document.getElementById('world')!;
  worldButton.addEventListener('click', () => {
    const open = dialPanel.classList.toggle('open');
    worldButton.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('dials-open', open);
    sound.wake(); sound.tap();
  });

  const beforeButton = document.getElementById('before') as HTMLButtonElement;
  const snapshot = () => { world.compare(false); world.remember(); beforeButton.disabled = !world.canCompare; };
  const compare = (on: boolean) => {
    if (beforeButton.disabled) return;
    world.compare(on);
    beforeButton.classList.toggle('held', on);
  };
  beforeButton.addEventListener('pointerdown', (e) => { beforeButton.setPointerCapture(e.pointerId); compare(true); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) beforeButton.addEventListener(t, () => { compare(false); });
  beforeButton.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); compare(true); } });
  addEventListener('keyup', (e) => { if (e.key === 'b' || e.key === ' ' || e.key === 'Enter') compare(false); });

  // "New" asks once, because it cannot be undone.
  const fresh = document.getElementById('fresh')!;
  let sure = 0;
  const calmDown = () => { clearTimeout(sure); sure = 0; fresh.classList.remove('sure'); fresh.querySelector('span')!.textContent = 'New'; };
  fresh.addEventListener('click', () => {
    if (!sure) {
      fresh.classList.add('sure');
      fresh.querySelector('span')!.textContent = 'Sure?';
      sure = window.setTimeout(calmDown, 3000);
      return;
    }
    calmDown();
    world.forget(); beforeButton.disabled = true;
    dials.stopTime(); hideTag();
    world.debris.clear(); world.figures.clear(); world.ring = 0; ringed = false;
    tell({ type: 'create', seed: 1 + Math.floor(Math.random() * 999999) });
    pouring = true;
    sound.bowl();
  });
  let pouring = false, fireSize = 0, ringed = false;
  let mood: Mood = { temp: 15, green: 0.5, ice: 0.1, rain: 0.4 };

  // --- "why is it like this?" ---
  const tag = document.getElementById('tag')!;
  let tagTimer = 0, asked = { x: 0, y: 0 };
  const hideTag = () => { tag.hidden = true; clearTimeout(tagTimer); };
  const showTag = (why: Why) => {
    tag.querySelector('b')!.textContent = why.title;
    tag.querySelector('p')!.textContent = why.reason;
    tag.querySelector('small')!.textContent = why.facts;
    tag.hidden = true; void tag.offsetWidth; tag.hidden = false; // restart its little swing
    const w = tag.offsetWidth, h = tag.offsetHeight, left = asked.x + 26 + w > innerWidth - 12;
    tag.style.transform = `translate(${left ? Math.max(12, asked.x - w - 26) : asked.x + 26}px, ${Math.min(innerHeight - h - 12, Math.max(12, asked.y - h / 2))}px)`;
    clearTimeout(tagTimer);
    tagTimer = window.setTimeout(hideTag, 9000);
    sound.tap();
  };
  hands.onTap = (x, y) => {
    const at = world.pick(x, y);
    if (!at) return;
    if (shelf.tool === 'meteor' || shelf.tool === 'smash' || shelf.tool === 'animals') {
      if (!struck) strike(at, 0); // down and up between two frames
      return;
    }
    asked = { x, y };
    // The first dab already happened, so it felt instant. A tap takes it back.
    if (last) { world.unremember(); beforeButton.disabled = !world.canCompare; }
    tell({ type: 'ask', x: at.x, y: at.y, z: at.z, cancel: last !== null });
    sound.work(null);
    last = null; owed = 0;
  };
  world.onThunder = () => { sound.thunder(); };
  world.debris.onHit = (at, size) => {
    const up = at.clone().normalize();
    world.crumbs.toss(at, up, size * 2, 3, FEEL.volcano.spray!);
  };
  world.figures.onLand = () => { sound.tap(); };


  let born = 0;
  worker.onmessage = ({ data: m }: MessageEvent<FromWorker>) => {
    world.receive(m);
    if (m.type === 'world' && pouring) { pouring = false; born = performance.now(); }
    if (m.type === 'fire') fireSize = m.size;
    if (m.type === 'noise') {
      born = performance.now();
      pen.paint((kind, canvas) => { world.portrait(kind, canvas); });
      document.body.classList.add('ready');
      performance.mark('first-planet');
      setTimeout(() => { hints.welcome(); }, calm.matches ? 300 : 2300);
    } else if (m.type === 'found') { hints[m.what](); if (m.what !== 'blaze') sound.bowl(); }
    else if (m.type === 'why') showTag(m.why);
    else if (m.type === 'animals') world.figures.receive(m.data);
    else if (m.type === 'dropped') { hints.dropped(m.kind, m.ok); if (!m.ok) sound.spring(true); else if (m.kind === 7) sound.boom(0); }
    else if (m.type === 'blasted') hints.blasted(m.grog);
    else if (m.type === 'loose') pen.setLoose(m.loose);
    else if (m.type === 'stomp') {
      const at = new THREE.Vector3(m.x, m.y, m.z), h = Math.max(0, (world.fields?.heightAt(at) ?? 0) - world.sea);
      world.debris.burst(at, h, m.radius, 9, 0);
      world.crumbs.toss(at.clone().multiplyScalar(1 + h), at, m.radius, 12, FEEL.carve.spray!);
      world.shake(0.16); sound.crack();
    }
    else if (m.type === 'mood') { mood = m.mood; sound.setMood(mood, ringed); }
    else if (m.type === 'history') { takeRing(m.ring); undoButton.disabled = !m.canUndo; redoButton.disabled = !m.canRedo; if (!dialHeld) { dials.set(m.globals); takeDials(); } }
  };
  worker.onerror = () => { sorry('Something cracked in the kiln. Reloading the page should fix it.'); };
  tell({ type: 'create', seed });

  /** The ring belongs to the planet: undo a smash and it thins again. */
  const takeRing = (ring: number) => {
    world.ring = ring;
    world.debris.keep = Math.round(ring * 520);
    if (ring >= 0.25 && !ringed) { ringed = true; hands.stepBack(); hints.ring(); sound.bowl(); sound.setMood(mood, true); }
    if (ring < 0.2 && ringed) { ringed = false; sound.setMood(mood, false); }
  };

  // --- sculpting ---
  let last: THREE.Vector3 | null = null;
  let owed = 0, pressedFor = 0, sincePrint = 0, crumbs = 0;
  let using: SimTool = 'raise';
  const along = new THREE.Vector3(0, 1, 0);

  /** Tools that act in single blows: a falling rock, a hammer, a handful of animals. */
  let struck = false, resume = false;
  const strike = (at: THREE.Vector3 | null, dt: number): void => {
    blowWait -= dt;
    if (!at) { struck = false; return; }
    const tool = shelf.tool, radius = FINGERS[shelf.size]! / Math.sqrt(world.zoom), size = shelf.size;
    if (blowWait > 0 || (struck && tool !== 'smash')) return;
    struck = true;
    if (tool === 'animals') { blowWait = 0.3; if (pen.kind === 7) snapshot(); tell({ type: 'drop', kind: pen.kind, x: at.x, y: at.y, z: at.z }); return; }
    const spot = at.clone(), high = () => Math.max(0, (world.fields?.heightAt(spot) ?? 0) - world.sea);
    const hit = (kind: 'meteor' | 'smash') => {
      snapshot();
      const dab: Dab = { x: spot.x, y: spot.y, z: spot.z, tx: 0, ty: 0, tz: 0, radius, strength: 1, print: false };
      const count = kind === 'meteor' ? 42 + size * 26 : 16 + size * 11;
      world.debris.keep += count; // room for the new pieces until the worker confirms the ring
      world.debris.burst(spot, high(), radius, count, Math.round(count * 0.6));
      tell({ type: 'dabs', dabs: [dab], tool: kind });
      tell({ type: 'lift' });
      resume = last !== null; // a stroke was under way: it carries on as a new one
      world.shake(kind === 'meteor' ? 0.6 + size * 0.2 : 0.35);
      if (kind === 'meteor') world.figures.fling(spot, radius * BLAST_GROG);
      if (kind === 'meteor') sound.boom(size * 0.4); else sound.crack();
      hints.didUse(kind);
    };
    if (tool === 'meteor') {
      blowWait = 0.95;
      sound.whoosh();
      world.debris.meteor(spot.clone().multiplyScalar(1 + high()), radius * 0.42, () => { hit('meteor'); });
    } else { blowWait = 0.32; hit('smash'); }
  };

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
    if (first) { snapshot(); using = shelf.tool as SimTool; if (using === 'raise' || using === 'carve') sound.thump(); sincePrint = 1; owed = DAB_SECONDS; pressedFor = 0; }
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
    if (count > 0) { tell(first || resume ? { type: 'dabs', dabs, tool: using } : { type: 'dabs', dabs }); resume = false; last = at.clone(); }
    if (first) last = at.clone();

    const h = Math.max((world.fields?.heightAt(at) ?? 0) - world.sea, 0);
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
  const readout = document.getElementById('readout')!;
  const tints = Object.fromEntries(Object.entries(FEEL).map(([k, f]) => [k, new THREE.Vector3(...f.tint)])) as Record<BrushTool, THREE.Vector3>;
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
    const want = calm.matches || idle < 1.6 ? 0 : 0.075 * (0.4 + 0.6 * dials.values.spin);
    drift += (want - drift) * Math.min(1, dt * 1.6);
    world.planet.rotateY(drift * dt);

    const at = busy ? world.pick(busy.x, busy.y) : null;
    const blows = shelf.tool === 'meteor' || shelf.tool === 'smash' || shelf.tool === 'animals';
    strike(blows ? at : null, dt);
    sculpt(blows ? null : at, dt);
    if (world.debris.meteorAt) world.crumbs.toss(world.debris.meteorAt, world.debris.meteorAt.clone().normalize(), 0.02, 2, FEEL.heat.spray!);
    const show = at ?? (hands.hover && hands.tool !== 'spin' && !hands.spinning ? world.pick(hands.hover.x, hands.hover.y) : null);
    document.body.classList.toggle('close', world.zoom > 1.12);
    world.setBrush(show, FINGERS[shelf.size]! / Math.sqrt(world.zoom), tints[shelf.tool === 'spin' ? 'raise' : shelf.tool], dt);
    canvas.dataset.hold = hands.spinning ? 'spinning' : show ? 'raise' : 'spin';
    const look = show ?? (hands.hover && shelf.view !== 'planet' ? world.pick(hands.hover.x, hands.hover.y) : null), spot = look && shelf.view !== 'planet' ? world.weatherAt(look) : null;
    const pointer = busy ?? hands.hover;
    readout.hidden = !spot || !pointer || hands.spinning;
    if (spot && pointer && look) {
      readout.textContent = describe(shelf.view, spot, look);
      readout.style.transform = `translate(${Math.min(pointer.x + 18, innerWidth - 190)}px, ${pointer.y - 46}px)`;
    }
    sound.hum();
    sound.blaze(Math.min(1, fireSize / 900), dt);
    world.render(dt);
  });

  if (import.meta.env.DEV || import.meta.env.MODE === 'check') Object.assign(window, { planet: world, fireSize: () => fireSize });
}

const probe = document.createElement('canvas').getContext('webgl2');
if (!probe) sorry();
else {
  probe.getExtension('WEBGL_lose_context')?.loseContext();
  try { start(); } catch (e) { console.error(e); sorry(); }
}
