// Opens the built app in the installed Chrome WITHOUT a local server: requests to a
// made-up address are answered straight from the build folder.
import { chromium } from 'playwright-core';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const FOLDER = process.env.BUILD ?? 'dist-check';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
export const url = 'https://planet.test/';
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const launch = () => chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });

export async function context(browser, options) {
  const ctx = await browser.newContext(options);
  await ctx.route('**/*', async (route) => {
    const { hostname, pathname } = new URL(route.request().url());
    if (hostname !== 'planet.test') return route.abort();
    const file = normalize(pathname === '/' ? '/index.html' : pathname);
    try { await route.fulfill({ body: await readFile(join(FOLDER, file)), contentType: TYPES[extname(file)] ?? 'application/octet-stream' }); }
    catch { await route.fulfill({ status: 404, body: 'missing' }); }
  });
  return ctx;
}
