import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type ElectronApplication, _electron as electron, type Page, test } from '@playwright/test';
import WebSocket from 'ws';
import { stopApp } from './stop.ts';

/**
 * Screenshots of the main screens, for slides and UI work (not a test): UI_SHOTS=<label> saves
 * them in test-results/ui-shots/<label>/. Skipped otherwise. Pages open inside the main window,
 * so the whole window is captured (the page and its side menu together).
 *
 *   $env:UI_SHOTS='slides'; npx playwright test e2e/ui-shots.spec.ts
 */
const label = process.env.UI_SHOTS;
test.skip(!label, 'set UI_SHOTS=<label> to take UI screenshots');
test.setTimeout(120_000);

const appDir = resolve(import.meta.dirname, '..');
const examples = resolve(appDir, '../../content/examples');
const out = join(appDir, 'test-results', 'ui-shots', label ?? 'none');

let app: ElectronApplication;
let home: string;

async function windowTitled(title: string): Promise<Page> {
  for (let i = 0; i < 100; i++) {
    for (const page of app.windows()) {
      if ((await page.title().catch(() => '')) === title) return page;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no window titled "${title}"`);
}

/** The whole main window as the player sees it, pages inside it included. */
async function shootWindow(name: string) {
  const shots = await app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'Game Learning');
    if (!win) throw new Error('no main window');
    const scale = (await win.webContents.executeJavaScript('devicePixelRatio')) as number;
    const base = (await win.capturePage()).toPNG().toString('base64');
    // The page shown next to the side menu is its own view inside the window.
    const views = [];
    for (const view of win.contentView.children) {
      const v = view as unknown as {
        getVisible?: () => boolean;
        getBounds: () => { x: number; y: number; width: number; height: number };
        webContents?: Electron.WebContents;
      };
      if (!v.webContents || (v.getVisible && !v.getVisible())) continue;
      const b = v.getBounds();
      if (b.width < 10 || b.height < 10) continue;
      views.push({ ...b, png: (await v.webContents.capturePage()).toPNG().toString('base64') });
    }
    return { base, views, scale };
  });
  writeFileSync(join(out, `${name}.png`), Buffer.from(shots.base, 'base64'));
  // Pasted onto the window by e2e/ui-shots-join.py (positions in CSS pixels × scale).
  shots.views.forEach((v, i) => {
    writeFileSync(join(out, `${name}.view${i}.png`), Buffer.from(v.png, 'base64'));
    writeFileSync(
      join(out, `${name}.view${i}.json`),
      JSON.stringify({ x: v.x * shots.scale, y: v.y * shots.scale }),
    );
  });
}

async function launch(pack: string, settings: Record<string, unknown> = {}) {
  home = mkdtempSync(join(tmpdir(), 'gl-ui-shots-'));
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({
      preset: 'gentle',
      xpBadge: 'always',
      whyChance: 0,
      questionScreen: 'overlay',
      cooldownSeconds: 0,
      ...settings,
    }),
  );
  app = await electron.launch({
    args: [appDir, `--user-data-dir=${join(home, 'electron')}`],
    env: { ...process.env, GAME_LEARNING_HOME: home, GL_PACK: join(examples, pack) },
  });
}

async function connectGame(): Promise<WebSocket> {
  const discovery = JSON.parse(readFileSync(join(home, 'hub.json'), 'utf8')) as {
    port: number;
    token: string;
  };
  const game = new WebSocket(`ws://127.0.0.1:${discovery.port}/`);
  await new Promise((r) => game.once('open', r));
  game.send(
    JSON.stringify({
      type: 'hello',
      protocol: '1',
      role: 'game',
      token: discovery.token,
      integration: { id: 'hollow-knight', name: 'Hollow Knight', version: '0' },
      game: { id: 'hollow-knight', name: 'Hollow Knight' },
      capabilities: { events: ['player.died', 'player.rested'], effects: ['currency.grant'] },
    }),
  );
  await new Promise((r) => setTimeout(r, 300));
  return game;
}

const died = (id: string) =>
  JSON.stringify({ type: 'event', id, name: 'player.died', at: new Date().toISOString() });

const _LABELS = {
  en: { settings: 'Settings', progress: 'My progress', newPack: 'New pack', home: 'Home' },
  ar: { settings: 'الإعدادات', progress: 'تقدّمي', newPack: '', home: '' },
};

test.beforeAll(() => mkdirSync(out, { recursive: true }));
test.afterEach(() => stopApp(app));

for (const [lang, pack] of [
  ['en', 'amazing-animals'],
  ['ar', 'arabic-animals'],
] as const) {
  test(`new UI screens (${lang})`, async () => {
    await launch(pack, { uiLanguage: lang });
    const main = await windowTitled('Game Learning');
    await main.setViewportSize({ width: 1280, height: 800 }).catch(() => {});
    await main.waitForTimeout(1200);
    await shootWindow(`${lang}-1-main`);

    // A game connects: the main window shows it as playing; then a question and its answer.
    const overlay = await windowTitled('Game Learning overlay');
    const game = await connectGame();
    await main.waitForTimeout(800);
    await shootWindow(`${lang}-2-main-playing`);
    game.send(died('d1'));
    await overlay.locator('.card .prompt').waitFor();
    await overlay.waitForTimeout(700);
    await overlay.screenshot({ path: join(out, `${lang}-3-question.png`) });
    await overlay.locator('.card .choice:not(.submit)').first().click();
    await overlay.waitForTimeout(900);
    await overlay.screenshot({ path: join(out, `${lang}-4-feedback.png`) });
    await main.waitForTimeout(500);
    await shootWindow(`${lang}-5-main-after`);

    // The pages inside the main window, from its side menu.
    const items = main.locator('.side-item');
    const count = await items.count();
    const names: string[] = [];
    for (let i = 0; i < count; i++) names.push(((await items.nth(i).textContent()) ?? '').trim());
    let n = 6;
    for (let i = 1; i < count; i++) {
      const name = names[i] ?? '';
      if (!name || /log|سجل/i.test(name)) continue;
      await items.nth(i).click();
      await main.waitForTimeout(1500);
      const slug = name.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase();
      await shootWindow(`${lang}-${n++}-page-${slug}`);
    }
    game.close();
  });
}
