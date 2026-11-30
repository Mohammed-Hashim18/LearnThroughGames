import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type ElectronApplication, _electron as electron, type Page, test } from '@playwright/test';
import { stopApp } from './stop.ts';

/**
 * Screenshots of every page inside the main window, for UI work (not a test):
 * UI_SHOTS=<label> saves them in test-results/ui-shots/<label>/pages/. Skipped otherwise.
 */
const label = process.env.UI_SHOTS;
test.skip(!label, 'set UI_SHOTS=<label> to take UI screenshots');

const appDir = resolve(import.meta.dirname, '..');
const examples = resolve(appDir, '../../content/examples');
const out = join(appDir, 'test-results', 'ui-shots', label ?? 'none', 'pages');

let app: ElectronApplication;

async function windowTitled(title: string): Promise<Page> {
  for (let i = 0; i < 100; i++) {
    for (const page of app.windows()) {
      if ((await page.title().catch(() => '')) === title) return page;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no window titled "${title}"`);
}

/** The whole main window as the player sees it (the menu and the page next to it). */
async function shot(name: string) {
  const shots = await app.evaluate(async ({ BrowserWindow, WebContentsView }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'Game Learning');
    if (!win) return { main: '', page: '', bounds: '' };
    const main = (await win.capturePage()).toPNG().toString('base64');
    const view = win.contentView.children.find(
      (v) => v instanceof WebContentsView && v.getVisible(),
    ) as Electron.WebContentsView | undefined;
    if (!view) return { main, page: '', bounds: '' };
    const page = (await view.webContents.capturePage()).toPNG().toString('base64');
    return { main, page, bounds: JSON.stringify(view.getBounds()), size: win.getContentSize() };
  });
  writeFileSync(join(out, `${name}.png`), Buffer.from(shots.main, 'base64'));
  if (shots.page) {
    writeFileSync(join(out, `${name}-page.png`), Buffer.from(shots.page, 'base64'));
    console.log(name, shots.bounds, JSON.stringify(shots.size));
  }
}

test.beforeAll(() => mkdirSync(out, { recursive: true }));
test.afterEach(() => stopApp(app));

for (const [lang, pack] of [
  ['en', 'solar-system'],
  ['ar', 'arabic-animals'],
] as const) {
  test(`every page in the main window (${lang})`, async () => {
    const home = mkdtempSync(join(tmpdir(), 'gl-ui-pages-'));
    writeFileSync(
      join(home, 'settings.json'),
      JSON.stringify({ preset: 'gentle', uiLanguage: lang, questionScreen: 'overlay' }),
    );
    app = await electron.launch({
      args: [appDir, `--user-data-dir=${join(home, 'electron')}`],
      env: { ...process.env, GAME_LEARNING_HOME: home, GL_PACK: join(examples, pack) },
    });
    const main = await windowTitled('Game Learning');
    await main.waitForTimeout(900);
    await shot(`${lang}-home`);
    const items = main.locator('.side-item');
    // Progress, map, weekly, new pack, review, phone, settings (Home is the first item).
    for (const [index, name] of [
      [1, 'progress'],
      [2, 'map'],
      [3, 'weekly'],
      [4, 'make-pack'],
      [5, 'review'],
      [6, 'phone'],
      [7, 'settings'],
    ] as const) {
      await items.nth(index).click();
      await main.waitForTimeout(1200);
      await shot(`${lang}-${name}`);
    }
  });
}
