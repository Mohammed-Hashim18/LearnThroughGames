/**
 * Screenshots every state of the Hollow Knight card preview (scripts/hk-card-preview.html) at
 * 1920 x 1080, so the look can be judged without the game:
 *
 *   node scripts/hk-card-preview.mjs [output folder]   (default: %TEMP%/hk-card-preview)
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const out = resolve(process.argv[2] ?? join(tmpdir(), 'hk-card-preview'));
// Playwright is a dev dependency of the desktop app.
const { chromium } = createRequire(join(root, 'apps/desktop/package.json'))('@playwright/test');

mkdirSync(out, { recursive: true });
const page = pathToFileURL(join(root, 'scripts/hk-card-preview.html')).href;
const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] });
const tab = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await tab.goto(page);
const names = await tab.evaluate(() => window.STATE_NAMES);
for (const name of names) {
  await tab.goto(`${page}?state=${name}`);
  await tab.waitForSelector('body[data-ready="1"]');
  const file = join(out, `${name}.png`);
  await tab.screenshot({ path: file });
  console.log(file);
}
await browser.close();
