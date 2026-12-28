// Drives the installed Chrome through the app and saves laptop and phone-sized pictures.
// Usage: npm run dev (in one terminal), then npm run shots [laptop|phone]
// The two sizes are independent, so they can run at the same time. Time frames separately.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const url = process.env.URL_BASE ?? 'http://localhost:5173/';
const out = process.env.OUT ?? 'shots';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

for (const v of [
  { name: 'laptop', width: 1440, height: 900, scale: 2, press: [830, 400], to: [905, 520] },
  { name: 'phone', width: 393, height: 852, scale: 3, touch: true, press: [215, 360], to: [265, 440] },
].filter((v) => !process.argv[2] || v.name === process.argv[2])) {
  const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, deviceScaleFactor: v.scale, hasTouch: !!v.touch, isMobile: !!v.touch });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(v.name, m.type(), m.text().slice(0, 1500)); });
  page.on('pageerror', (e) => console.log(v.name, 'PAGE ERROR', e.message));
  await page.goto(url);
  await page.waitForSelector('body.ready', { timeout: 20000 });
  console.log(v.name, 'first planet ms', await page.evaluate(() => Math.round(window.performance.getEntriesByName('first-planet')[0].startTime)));
  await wait(900); await page.screenshot({ path: `${out}/${v.name}-0-glaze.png` });
  await wait(2600); await page.screenshot({ path: `${out}/${v.name}-1-open.png` });
  await page.mouse.move(...v.press); await page.mouse.down(); await wait(1300);
  await page.mouse.move(...v.to, { steps: 40 }); await wait(700);
  await page.screenshot({ path: `${out}/${v.name}-2-press.png` });
  await page.mouse.up(); await wait(1500);
  await page.screenshot({ path: `${out}/${v.name}-3-after.png` });
  await wait(6500); await page.screenshot({ path: `${out}/${v.name}-4-regrown.png` });
  console.log(v.name, await page.evaluate(() => window.planet ? { level: window.planet.level, frameMs: window.planet.frameMs.toFixed(1), gpu: (() => { const gl = window.planet.renderer.getContext(); gl.getExtension('WEBGL_debug_renderer_info'); return gl.getParameter(37446); })() } : 'no debug handle'));
  await ctx.close();
}
await browser.close();
