// Measures real rendering cost. Run it alone: npm run perf (needs npm run dev).
import { chromium } from 'playwright-core';
const url = process.env.URL_BASE ?? 'http://localhost:5173/';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (const v of [{ name: 'laptop 1440x900 @2x', width: 1440, height: 900, scale: 2 }, { name: 'phone-sized 393x852 @3x', width: 393, height: 852, scale: 3 }]) {
  const page = await (await browser.newContext({ viewport: { width: v.width, height: v.height }, deviceScaleFactor: v.scale })).newPage();
  await page.goto(url); await page.waitForSelector('body.ready'); await wait(3500);
  await page.mouse.move(v.width * 0.55, v.height * 0.45); await page.mouse.down();
  const frames = await page.evaluate(() => new Promise((done) => {
    const t = []; let last = window.performance.now();
    const f = () => { const n = window.performance.now(); t.push(n - last); last = n; if (t.length < 240) window.requestAnimationFrame(f); else done(t.slice(5).sort((a, b) => a - b)); };
    window.requestAnimationFrame(f);
  }));
  await page.mouse.up(); await wait(300);
  const cost = await page.evaluate(() => {
    const w = window.planet, gl = w.renderer.getContext(), px = new Uint8Array(4), level = w.level, out = [];
    for (let l = 0; l < 4; l++) {
      w.level = l; w.applyLevel();
      const t = [];
      for (let i = 0; i < 25; i++) { const a = window.performance.now(); w.render(0.001); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(window.performance.now() - a); }
      out.push(t.slice(5).sort((a, b) => a - b)[10].toFixed(1));
    }
    w.level = level; return out;
  });
  const at = (q) => frames[Math.floor(frames.length * q)].toFixed(1);
  console.log(`${v.name} | while sculpting: median ${at(0.5)} ms, p95 ${at(0.95)}, worst ${at(0.999)} | full frame cost by quality level (ms): ${cost.join(', ')}`);
}
await browser.close();
