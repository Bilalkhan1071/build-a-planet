// Drives the installed Chrome through the app and saves laptop and phone-sized pictures.
// Usage: npm run shots [laptop|phone] [press|tools|views]
// Sizes and scenes are independent, so they can run at the same time. Time frames separately.
import { context, launch, url, wait } from './browser.mjs';
import { mkdirSync } from 'node:fs';

const out = process.env.OUT ?? 'shots';
mkdirSync(out, { recursive: true });
const browser = await launch();

for (const v of [
  { name: 'laptop', width: 1440, height: 900, scale: 2, press: [830, 400], to: [905, 520] },
  { name: 'phone', width: 393, height: 852, scale: 3, touch: true, press: [215, 360], to: [265, 440] },
].filter((v) => !process.argv[2] || v.name === process.argv[2])) {
  const ctx = await context(browser, { viewport: { width: v.width, height: v.height }, deviceScaleFactor: v.scale, hasTouch: !!v.touch, isMobile: !!v.touch });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(v.name, m.type(), m.text().slice(0, 1500)); });
  page.on('pageerror', (e) => console.log(v.name, 'PAGE ERROR', e.message));
  await page.goto(url);
  await page.waitForSelector('body.ready', { timeout: 20000 });
  console.log(v.name, 'first planet ms', await page.evaluate(() => Math.round(window.performance.getEntriesByName('first-planet')[0].startTime)));
  const scene = process.argv[3];
  if (scene === 'views') {
  await wait(2700);
  for (const view of ['warmth', 'wind', 'rain', 'lands']) { await page.click(`[data-view=${view}]`); await page.mouse.move(...v.press); await wait(1300); await page.screenshot({ path: `${out}/${v.name}-8-${view}.png` }); }
  await page.click('[data-view=planet]');
  if (v.touch) await page.click('#world');
  const dial = await page.locator('[data-dial=sun]').boundingBox();
  await page.mouse.move(dial.x + 25, dial.y + 25); await page.mouse.down(); await page.mouse.move(dial.x - 35, dial.y + 45, { steps: 8 }); await page.mouse.up();
  await wait(5000); await page.screenshot({ path: `${out}/${v.name}-9-ice.png` });
  }
  if (scene !== 'tools' && scene !== 'views') {
  await wait(900); await page.screenshot({ path: `${out}/${v.name}-0-glaze.png` });
  await wait(2600); await page.screenshot({ path: `${out}/${v.name}-1-open.png` });
  await page.mouse.move(...v.press); await page.mouse.down(); await wait(1300);
  await page.mouse.move(...v.to, { steps: 40 }); await wait(700);
  await page.screenshot({ path: `${out}/${v.name}-2-press.png` });
  await page.mouse.up(); await wait(1500);
  await page.screenshot({ path: `${out}/${v.name}-3-after.png` });
  await wait(3500); await page.screenshot({ path: `${out}/${v.name}-4-regrown.png` });
  }
  if (scene !== 'press' && scene !== 'views') {
  if (scene) await wait(2500);
  // One of everything, for looking at the tools together.
  const [px, py] = v.press, s = v.name === 'phone' ? 0.55 : 1;
  for (const [tool, dx, dy, ms] of [['carve', -150, 60, 900], ['water', -150, 60, 1500], ['heat', 90, 190, 1300], ['cool', -230, -140, 1500], ['smooth', 60, 60, 900]]) {
    await page.click(`[data-tool=${tool}]`);
    await page.mouse.move(px + dx * s, py + dy * s); await page.mouse.down(); await wait(ms);
    if (tool === 'water' || tool === 'heat') await page.screenshot({ path: `${out}/${v.name}-5-${tool}.png` });
    await page.mouse.up();
  }
  await wait(3500); await page.screenshot({ path: `${out}/${v.name}-6-tools.png` });
  const box = await page.locator('#sun').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  await page.mouse.move(v.width * 0.9, v.height * 0.2, { steps: 5 }); await page.mouse.up(); await wait(400);
  await page.screenshot({ path: `${out}/${v.name}-7-sun.png` });
  }
  console.log(v.name, await page.evaluate(() => window.planet ? { level: window.planet.level, frameMs: window.planet.frameMs.toFixed(1), gpu: (() => { const gl = window.planet.renderer.getContext(); gl.getExtension('WEBGL_debug_renderer_info'); return gl.getParameter(37446); })() } : 'no debug handle'));
  await ctx.close();
}
await browser.close();
