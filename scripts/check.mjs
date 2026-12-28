// Behavior checks in a real browser, with no local server. Usage: npm run check
import { context, launch, url, wait } from './browser.mjs';
import { mkdirSync } from 'node:fs';

mkdirSync('shots', { recursive: true });
const browser = await launch();
let failed = 0;
const ok = (name, pass, detail = '') => { if (!pass) failed++; console.log(pass ? 'ok  ' : 'FAIL', name, detail); };

/** Wait for something to become true, instead of guessing how long it takes. */
const until = async (test, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await test()) return true; return false; };

async function open(options = {}, size = [1100, 760]) {
  const ctx = await context(browser, { viewport: { width: size[0], height: size[1] }, ...options });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => ok('no page errors', false, e.message));
  await page.goto(url);
  await page.waitForSelector('body.ready', { timeout: 20000 });
  await wait(400);
  return page;
}
const turn = (page) => page.evaluate(() => window.planet.planet.quaternion.toArray());
const apart = (a, b) => 1 - Math.abs(a.reduce((s, v, i) => s + v * b[i], 0));
const landUnder = (page, x, y) => page.evaluate(([px, py]) => { const d = window.planet.pick(px, py); return d ? { d: d.toArray(), h: window.planet.fields.heightAt(d) } : null; }, [x, y]);
const heightOf = (page, d) => page.evaluate((v) => { const V = window.planet.sun.constructor; return window.planet.fields.heightAt(new V(...v)); }, d);
const find = (page, want) => page.evaluate((sea) => {
  const w = window.planet, cx = window.innerWidth * 0.5, cy = window.innerHeight / 2, r = w.screenRadius;
  for (let y = -0.6; y < 0.6; y += 0.05) for (let x = -0.6; x < 0.6; x += 0.05) {
    const at = [cx + x * r, cy + y * r], d = w.pick(...at);
    if (!d) continue;
    const f = w.fields, V = d.constructor;
    const near = [[0, 0], [0.08, 0], [-0.08, 0], [0, 0.08], [0, -0.08]].map(([a, b]) => f.heightAt(new V(d.x + a, d.y + b, d.z).normalize()));
    if (sea ? near.every((h) => h < -0.02) : near.every((h) => h > 0.004)) return at;
  }
  return null;
}, want === 'sea');

const jobs = [
  async () => { // mouse
    const page = await open({ reducedMotion: 'reduce' });
    const at = await find(page, 'land');
    const before = await landUnder(page, ...at), q0 = await turn(page);
    await page.mouse.move(...at); await page.mouse.down(); await wait(900); await page.mouse.up(); await wait(200);
    const after = await heightOf(page, before.d);
    ok('pressing raises land', after > before.h + 0.01, `${before.h.toFixed(3)} -> ${after.toFixed(3)}`);
    ok('sculpting does not spin', apart(q0, await turn(page)) < 1e-6);
    await page.mouse.move(60, 260); await page.mouse.down(); await page.mouse.move(160, 300, { steps: 8 }); await page.mouse.up();
    const q1 = await turn(page); await wait(250); const q2 = await turn(page);
    ok('dragging the wall spins', apart(q0, q1) > 1e-4);
    ok('spin keeps going after release', apart(q1, q2) > 1e-6);
    ok('spinning does not sculpt', Math.abs((await heightOf(page, before.d)) - after) < 0.006);
  },
  async () => { // island
    const page = await open({ reducedMotion: 'reduce' });
    const at = await find(page, 'sea');
    ok('found open sea', !!at);
    await page.mouse.move(...at); await page.mouse.down(); await wait(3200); await page.mouse.up();
    ok('raising the sea bed makes an island', (await page.textContent('#hint')).includes('island'));
    await page.screenshot({ path: 'shots/check-island.png' });
  },
  async () => { // keyboard
    const page = await open({ reducedMotion: 'reduce' });
    const q0 = await turn(page);
    await page.focus('#stage');
    await page.keyboard.down('ArrowRight'); await wait(300); await page.keyboard.up('ArrowRight'); await wait(2500);
    ok('arrow keys spin', apart(q0, await turn(page)) > 1e-4);
    const size = page.viewportSize(), mid = [size.width * 0.5, size.height / 2];
    const before = await landUnder(page, ...mid);
    await page.keyboard.down(' '); await wait(900); await page.keyboard.up(' '); await wait(200);
    ok('space raises land', (await heightOf(page, before.d)) > before.h + 0.01);
    await page.keyboard.press('s');
    ok('number keys change tool', (await page.getAttribute('[data-tool=spin]', 'aria-checked')) === 'true');
    await page.keyboard.press('m');
    ok('m mutes', (await page.textContent('#sound-label')) === 'Sound off');
    await page.focus('[data-size="1"]'); await page.keyboard.press('ArrowRight');
    ok('arrows move inside a control group', (await page.getAttribute('[data-size="2"]', 'aria-checked')) === 'true');
    await page.screenshot({ path: 'shots/check-focus.png' });
  },
  async () => { // lost graphics
    const page = await open({ reducedMotion: 'reduce' });
    const red = () => page.evaluate(() => { const w = window.planet, gl = w.renderer.getContext(); w.render(0); const p = new Uint8Array(4); gl.readPixels(gl.drawingBufferWidth * 0.5, gl.drawingBufferHeight / 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p); return [...p]; });
    const a = await red();
    await page.evaluate(() => { window.lose = window.planet.renderer.getContext().getExtension('WEBGL_lose_context'); window.lose.loseContext(); });
    await wait(400); await page.evaluate(() => { window.lose.restoreContext(); }); await wait(900);
    const b = await red();
    ok('picture returns after losing the graphics context', a.every((v, i) => Math.abs(v - b[i]) < 40) && b[0] + b[1] + b[2] > 20, `${a} / ${b}`);
    await page.screenshot({ path: 'shots/check-restored.png' });
  },
  async () => { // touch
    const page = await open({ reducedMotion: 'reduce', hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, [393, 852]);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    const q0 = await turn(page), z0 = await page.evaluate(() => window.planet.zoom), before = await landUnder(page, 196, 400);
    await touch('touchStart', [[150, 400]]); await touch('touchStart', [[150, 400], [240, 400]]);
    for (let i = 1; i <= 10; i++) { await touch('touchMove', [[150 - i * 4, 400 + i * 5], [240 + i * 4, 400 + i * 5]]); await wait(16); }
    await touch('touchEnd', []); await wait(500);
    ok('two fingers spin', apart(q0, await turn(page)) > 1e-4);
    ok('two fingers zoom', (await page.evaluate(() => window.planet.zoom)) > z0 * 1.2);
    ok('two fingers barely mark the clay', Math.abs((await heightOf(page, before.d)) - before.h) < 0.004);
    await page.evaluate(() => document.querySelector('[data-tool=animals]').scrollIntoView()); await page.tap('[data-tool=animals]'); await page.tap('#night'); await wait(1500);
    ok('the popup fits a phone', await page.evaluate(() => { const b = document.getElementById('pen').getBoundingClientRect(); const cards = [...document.querySelectorAll('.card')].every((c) => { const r = c.getBoundingClientRect(); return r.left >= b.left && r.right <= b.right && c.scrollWidth <= c.clientWidth + 1; }); return cards && b.width > 200 && b.left >= 0 && b.right <= window.innerWidth && b.top > 0 && b.bottom <= window.innerHeight; }));
    await page.screenshot({ path: 'shots/check-phone-pen.png' });
    ok('page does not scroll sideways', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  },
  async () => { // the other tools, undo and the sun
    const page = await open({ reducedMotion: 'reduce' });
    const at = await find(page, 'land');
    const hold = async (tool, ms) => { await page.click(`[data-tool=${tool}]`); await page.mouse.move(...at); await page.mouse.down(); await wait(ms); await page.mouse.up(); await wait(250); };
    const start = await landUnder(page, ...at);
    ok('undo starts empty', await page.isDisabled('#undo'));
    await hold('carve', 500);
    const carved = await heightOf(page, start.d);
    ok('carving lowers land', carved < start.h - 0.005, `${start.h.toFixed(3)} -> ${carved.toFixed(3)}`);
    await page.click('#undo'); await wait(1700);
    ok('undo puts it back', Math.abs((await heightOf(page, start.d)) - start.h) < 0.001);
    ok('redo is offered', !(await page.isDisabled('#redo')));
    await page.keyboard.press('Shift+Z'); await wait(1700);
    ok('redo carves again', (await heightOf(page, start.d)) < start.h - 0.005);
    for (const t of ['smooth', 'water', 'heat', 'cool']) { await hold(t, 700); }
    ok('every tool can be undone', await page.evaluate(async () => { let n = 0; const b = document.getElementById('undo'); while (!b.disabled && n < 20) { b.click(); n++; await new Promise((r) => setTimeout(r, 120)); } return n; }) === 5);
    const l0 = await page.evaluate(() => window.planet.sun.toArray()), box = await page.locator('#sun').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(1000, 200, { steps: 6 }); await page.mouse.up();
    const l1 = await page.evaluate(() => window.planet.sun.toArray());
    ok('the sun can be dragged', l0[0] < 0 && l1[0] > 0.3);
  },
  async () => { // climate, views, before and after
    const page = await open({ reducedMotion: 'reduce' });
    const warm = () => page.evaluate(() => { const w = window.planet, V = w.sun.constructor; return w.weather.at(new V(1, 0, 0)).temp; });
    const t0 = await warm();
    for (const v of ['warmth', 'wind', 'rain', 'lands']) {
      await page.click(`[data-view=${v}]`); await page.mouse.move(550, 380); await wait(150);
      ok(`${v} view has a legend and a label`, (await page.isVisible('#legend')) && (await page.textContent('#readout')).length > 0);
    }
    await page.keyboard.press('v');
    ok('the legend leaves with the view', !(await page.isVisible('#legend')));
    ok('before starts empty', await page.isDisabled('#before'));
    await page.focus('[data-dial=sun]'); for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown');
    await wait(2600);
    const t1 = await warm();
    ok('a weaker sun cools the planet', t1 < t0 - 8, `${t0.toFixed(0)} -> ${t1.toFixed(0)}`);
    const sunNow = () => page.evaluate(() => window.planet.compareState);
    const box = await page.locator('#before').boundingBox();
    await page.mouse.move(box.x + 20, box.y + 20); await page.mouse.down(); await wait(80);
    ok('holding Before shows the old planet', await sunNow());
    await page.mouse.up(); await wait(80);
    ok('letting go returns to now', !(await sunNow()));
    await page.click('#undo'); await wait(2600);
    ok('undo restores dial and climate', Math.abs((await warm()) - t0) < 1.5 && (await page.textContent('[data-dial=sun] .dial-value')) === '100%');
  },
  async () => { // fire, then a fresh planet
    const page = await open({ reducedMotion: 'reduce' });
    const forest = await page.evaluate(() => {
      const w = window.planet, r = w.screenRadius; let best = null, score = -1;
      for (let y = -0.8; y < 0.8; y += 0.04) for (let x = -0.8; x < 0.8; x += 0.04) {
        const at = [window.innerWidth / 2 + x * r, window.innerHeight / 2 + y * r], d = w.pick(...at);
        if (!d) continue;
        let n = 0;
        for (let k = 0; k < 24; k++) { const e = d.clone(); e.x += Math.cos(k) * 0.02 * (k % 6); e.y += Math.sin(k) * 0.02 * (k % 6); const s = w.weatherAt(e.normalize()); if (s.height > 0.002 && s.rain > 0.44 && s.rain < 0.72 && s.temp > 6) n++; }
        if (n > score) { score = n; best = at; }
      }
      return best;
    });
    const burning = () => page.evaluate(() => window.fireSize());
    await page.click('[data-tool=heat]'); await page.mouse.move(...forest); await page.mouse.down(); await wait(900); await page.mouse.up(); await page.mouse.move(20, 300);
    let peak = 0; for (let i = 0; i < 14; i++) { await wait(180); peak = Math.max(peak, await burning()); if (i === 7) await page.screenshot({ path: 'shots/check-fire.png' }); }
    ok('heating a forest starts a wildfire', peak > 100, `${peak} patches`);
    await page.click('#undo'); await wait(500);
    ok('undo puts the fire out', (await burning()) === 0);
    const h = () => page.evaluate(() => { const w = window.planet, V = w.sun.constructor; return [1, 2, 3, 4].map((k) => w.fields.heightAt(new V(Math.sin(k), 0.2, Math.cos(k)).normalize())).join(); });
    const old = await h();
    await page.click('#fresh'); await wait(100);
    ok('New asks first', (await h()) === old && (await page.textContent('#fresh span')) === 'Sure?');
    await page.click('#fresh'); await wait(2500);
    ok('New makes a different planet', (await h()) !== old);
    await page.screenshot({ path: 'shots/check-new.png' });
  },
  async () => { // asking why, and time
    const page = await open({ reducedMotion: 'reduce' });
    const at = await find(page, 'land'), start = await landUnder(page, ...at);
    await page.mouse.move(...at); await page.mouse.down(); await wait(60); await page.mouse.up(); await wait(900);
    const reason = await page.textContent('#tag p');
    ok('a tap explains the place', (await page.isVisible('#tag')) && reason.length > 15, reason);
    ok('a tap leaves no mark', Math.abs((await heightOf(page, start.d)) - start.h) < 0.0006 && (await page.isDisabled('#undo')));
    await page.screenshot({ path: 'shots/check-why.png' });
    const sum = () => page.evaluate(() => { const w = window.planet, V = w.sun.constructor; let t = 0; for (let k = 0; k < 400; k++) t += Math.abs(w.fields.heightAt(new V(Math.sin(k * 2.4) * Math.sqrt(1 - (k / 200 - 1) ** 2), k / 200 - 1, Math.cos(k * 2.4) * Math.sqrt(1 - (k / 200 - 1) ** 2)).normalize())); return t; });
    const s0 = await sum();
    await page.focus('[data-dial=time]'); await page.keyboard.press('End'); await wait(4000);
    const s1 = await sum();
    ok('time wears the land', Math.abs(s1 - s0) > 0.002, `${s0.toFixed(3)} -> ${s1.toFixed(3)}`);
    await page.click('#undo'); await wait(2500);
    ok('undo brings the old land back and stops time', Math.abs((await sum()) - s0) < 0.0015 && (await page.textContent('[data-dial=time] .dial-value')) === 'Still');
  },
  async () => { // volcano, meteor, animals
    const page = await open({ reducedMotion: 'reduce' });
    const sea = await find(page, 'sea'), land = await find(page, 'land');
    const s0 = await landUnder(page, ...sea), l0 = await landUnder(page, ...land);
    await page.click('[data-tool=volcano]'); await page.mouse.move(...sea); await page.mouse.down(); await wait(3000);
    await page.screenshot({ path: 'shots/check-volcano.png' }); await page.mouse.up(); await wait(300);
    ok('a volcano builds an island', (await heightOf(page, s0.d)) > s0.h + 0.04);
    await page.click('[data-tool=meteor]'); await page.mouse.move(...land); await page.mouse.down(); await page.mouse.up();
    ok('a meteor leaves a crater', await until(async () => (await heightOf(page, l0.d)) < l0.h - 0.02), `${l0.h.toFixed(3)} -> ${(await heightOf(page, l0.d)).toFixed(3)}`);
    await page.screenshot({ path: 'shots/check-meteor.png' });
    const dry = await find(page, 'land');
    await page.click('[data-tool=animals]');
    ok('Animals opens a popup of eight', (await page.locator('#pen .card:visible').count()) === 8);
    await page.screenshot({ path: 'shots/check-pen.png' });
    await page.click('[data-animal=elephant]');
    ok('picking one closes it', !(await page.isVisible('#pen')) && (await page.textContent('[data-tool=animals] span')) === 'Elephants');
    await page.mouse.move(...dry); await page.mouse.down(); await wait(80); await page.mouse.up(); await wait(500);
    ok('animals can be dropped in', (await page.evaluate(() => window.planet.figures.count)) > 0);
  },
  async () => { // a meteor landing mid-stroke, and Before surviving a tap
    const page = await open({ reducedMotion: 'reduce' });
    const land = await find(page, 'land'), sea = await find(page, 'sea');
    const l0 = await landUnder(page, ...land), s0 = await landUnder(page, ...sea);
    await page.keyboard.press('8'); await page.mouse.move(...land); await page.mouse.down(); await page.mouse.up();
    await page.keyboard.press('1'); await page.mouse.move(...sea); await page.mouse.down(); await wait(1100);
    const during = await heightOf(page, s0.d); await wait(700);
    const later = await heightOf(page, s0.d); await page.mouse.up(); await wait(1800);
    ok('sculpting carries on after a meteor lands', later > during + 0.01, `${during.toFixed(3)} -> ${later.toFixed(3)}`);
    ok('and the meteor still hit', (await heightOf(page, l0.d)) < l0.h - 0.02);
    const old = () => page.evaluate((v) => { const V = window.planet.sun.constructor; return window.planet.heightBefore(new V(...v)); }, s0.d);
    const b0 = await old();
    await page.mouse.down(); await wait(60); await page.mouse.up(); await wait(500);
    ok('a tap keeps the Before picture', Math.abs((await old()) - b0) < 1e-6 && (await page.isVisible('#tag')));
  },
  async () => { // Grog, and night
    const page = await open();
    const at = await find(page, 'land');
    await page.keyboard.press('a'); await page.click('[data-animal=grog]');
    await page.mouse.move(...at); await page.mouse.down(); await wait(60); await page.mouse.up(); await page.mouse.move(20, 300);
    await wait(5200);
    ok('Grog is loose and breaking things', (await page.evaluate(() => window.planet.figures.count)) === 1 && !(await page.isDisabled('#undo')));
    await page.screenshot({ path: 'shots/check-grog.png' });
    await page.click('#undo');
    ok('undo sends him home', await until(() => page.evaluate(() => window.planet.figures.count === 0)));
    await page.mouse.move(...at); await page.mouse.down(); await wait(60); await page.mouse.up();
    await until(() => page.evaluate(() => window.planet.figures.count === 1));
    await page.keyboard.press('8'); await page.keyboard.press(']'); await page.mouse.down(); await wait(60); await page.mouse.up();
    ok('a meteor gets rid of Grog', await until(async () => (await page.textContent('#hint')).includes('Grog has left')) && await until(() => page.evaluate(() => window.planet.figures.count === 0)));
    await page.mouse.move(20, 300);
    await page.click('#night'); await wait(2600);
    ok('the night button works both ways', (await page.textContent('#night-label')) === 'Night');
    await page.screenshot({ path: 'shots/check-night.png' });
    await page.keyboard.press('n');
    ok('and back to day', (await page.textContent('#night-label')) === 'Day');
  },
  async () => { // enough smashing makes a ring
    const page = await open();
    const at = await find(page, 'land');
    await page.click('[data-tool=smash]'); await page.click('[data-size="2"]');
    await page.mouse.move(...at); await page.mouse.down(); await wait(2600); await page.mouse.up(); await page.mouse.move(20, 300);
    ok('smashing earns a ring', (await page.evaluate(() => window.planet.ring)) >= 0.25);
    await wait(5500);
    ok('rocks settle into orbit', (await page.evaluate(() => window.planet.debris.orbiting)) > 60);
    await page.screenshot({ path: 'shots/check-ring.png' });
  },
  async () => { // phone on its side
    const page = await open({ reducedMotion: 'reduce', hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, [852, 393]);
    await wait(600); await page.screenshot({ path: 'shots/check-landscape.png' });
  },
];
// Four planets at a time: more would slow each other down and skew the results.
await Promise.all(Array.from({ length: 4 }, async () => { for (let job = jobs.shift(); job; job = jobs.shift()) await job(); }));
await browser.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
