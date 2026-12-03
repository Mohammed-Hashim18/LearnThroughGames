import { type ChildProcess, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type ElectronApplication, _electron as electron, type Page, test } from '@playwright/test';
import WebSocket from 'ws';
import { stopApp } from './stop.ts';

/**
 * A screen recording of the main window being used (for the demo video), not a test:
 * DEMO_RECORD=<folder> records the window with ffmpeg (gdigrab) while a script walks through
 * the main pages, and writes cursor.json (where the pointer should be, when) next to it so a
 * pointer can be drawn on afterwards (videos/_scripts/cursor.py). Windows only.
 *
 *   $env:DEMO_RECORD='C:\...\videos\raw-final'; npx playwright test e2e/demo-record.spec.ts
 */
const outDir = process.env.DEMO_RECORD;
test.skip(!outDir || process.platform !== 'win32', 'set DEMO_RECORD=<folder> (Windows)');
test.setTimeout(240_000);

const appDir = resolve(import.meta.dirname, '..');
const examples = resolve(appDir, '../../content/examples');

let app: ElectronApplication;
let home: string;
let ffmpeg: ChildProcess | undefined;
let startedAt = 0;
const cursor: { t: number; x: number; y: number; click?: boolean }[] = [];

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => (Date.now() - startedAt) / 1000;

async function windowTitled(title: string): Promise<Page> {
  for (let i = 0; i < 100; i++) {
    for (const page of app.windows()) {
      if ((await page.title().catch(() => '')) === title) return page;
    }
    await wait(200);
  }
  throw new Error(`no window titled "${title}"`);
}

/** The page shown next to the side menu (a view inside the main window) and where it is. */
async function viewPage(_name?: string): Promise<{ page: Page; x: number; y: number }> {
  for (let i = 0; i < 50; i++) {
    const shown = await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'Game Learning');
      for (const v of win?.contentView.children ?? []) {
        const view = v as unknown as {
          webContents?: Electron.WebContents;
          getVisible?(): boolean;
          getBounds(): { x: number; y: number; width: number };
        };
        const b = view.getBounds();
        if (view.webContents && (view.getVisible?.() ?? true) && b.width > 10) {
          return { url: view.webContents.getURL(), x: b.x, y: b.y };
        }
      }
      return undefined;
    });
    const page = shown && app.windows().find((p) => p.url() === shown.url);
    if (shown && page) return { page, x: shown.x, y: shown.y };
    await wait(200);
  }
  throw new Error('no page shown');
}

/** Glides the pointer to an element's middle (logged for the drawn pointer), then clicks it. */
async function clickAt(
  page: Page,
  selector: ReturnType<Page['locator']>,
  offset = { x: 0, y: 0 },
  click = true,
) {
  const box = await selector.boundingBox();
  if (!box) throw new Error('element not on screen');
  const x = offset.x + box.x + box.width / 2;
  const y = offset.y + box.y + box.height / 2;
  cursor.push({ t: now(), x, y });
  await wait(650); // the pointer travels
  cursor.push({ t: now(), x, y, ...(click ? { click: true } : {}) });
  if (click) await selector.click();
  void page;
}

async function launch() {
  home = mkdtempSync(join(tmpdir(), 'gl-demo-'));
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({
      uiLanguage: 'ar',
      preset: 'gentle',
      xpBadge: 'always',
      whyChance: 0,
      questionScreen: 'overlay',
      cooldownSeconds: 0,
      dailyGoal: 10,
      liveVoice: 'hosted',
      liveVoiceAgreed: true,
      liveVoiceListen: 'wake-word',
      // No real voice session while the warm-up questions are answered.
      liveVoiceServer: 'https://localhost.invalid',
    }),
  );
  app = await electron.launch({
    args: [appDir, `--user-data-dir=${join(home, 'electron')}`],
    env: {
      ...process.env,
      GAME_LEARNING_HOME: home,
      GL_PACK: join(examples, 'arabic-animals'),
    },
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
  await wait(300);
  return game;
}

test.afterEach(async () => {
  ffmpeg?.stdin?.write('q');
  await wait(1500);
  await stopApp(app);
});

test('record the main window', async () => {
  mkdirSync(outDir as string, { recursive: true });
  await launch();
  const main = await windowTitled('Game Learning');
  const overlay = await windowTitled('Game Learning overlay');
  const game = await connectGame();

  // A few answered questions first, so the main window has XP, a streak and today's count.
  for (let i = 0; i < 4; i++) {
    game.send(
      JSON.stringify({
        type: 'event',
        id: `d${i}`,
        name: 'player.died',
        at: new Date().toISOString(),
      }),
    );
    const choice = overlay.locator('.card .choice:not(.submit)').first();
    await choice.waitFor({ timeout: 10_000 }).catch(() => {});
    if (await choice.isVisible().catch(() => false)) await choice.click();
    await wait(1200);
    await overlay.keyboard.press('Escape').catch(() => {});
    await overlay
      .locator('.card button')
      .last()
      .click({ timeout: 2000 })
      .catch(() => {});
    await wait(600);
  }

  // The window: on top, a fixed size, at a known place; recorded from the screen.
  const rect = await app.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'Game Learning');
    if (!win) throw new Error('no main window');
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setContentBounds({ x: 80, y: 60, width: 1280, height: 760 });
    win.focus();
    const content = win.getContentBounds();
    const scale = screen.getDisplayMatching(content).scaleFactor;
    return { ...content, scale };
  });
  await wait(1200);
  const even = (n: number) => Math.round(n / 2) * 2;
  ffmpeg = spawn(
    'ffmpeg',
    [
      '-y',
      '-f',
      'gdigrab',
      '-framerate',
      '30',
      '-draw_mouse',
      '0',
      '-offset_x',
      String(Math.round(rect.x * rect.scale)),
      '-offset_y',
      String(Math.round(rect.y * rect.scale)),
      '-video_size',
      `${even(rect.width * rect.scale)}x${even(rect.height * rect.scale)}`,
      '-i',
      'desktop',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '16',
      '-pix_fmt',
      'yuv420p',
      join(outDir as string, 'app-nav.mp4'),
    ],
    { stdio: ['pipe', 'ignore', 'ignore'] },
  );
  startedAt = Date.now();
  await wait(1000);
  cursor.push({ t: now(), x: 640, y: 420 });

  const side = (name: string) => main.locator('.side-item', { hasText: name }).first();
  // Home: the hero, the stat tiles, today's quests.
  await clickAt(main, main.locator('.hero-art').first(), undefined, false);
  await wait(1200);
  await clickAt(main, main.locator('.stat-row > *').first(), undefined, false);
  await wait(1500);

  // My progress.
  await clickAt(main, side('تقدّمي'));
  await wait(2500);
  const progress = await viewPage('progress').catch(() => undefined);
  if (progress) {
    cursor.push({ t: now(), x: progress.x + 450, y: progress.y + 380 });
    await progress.page.mouse.wheel(0, 500).catch(() => {});
    await wait(1800);
  }

  // Weekly summary.
  await clickAt(main, side('ملخص الأسبوع'));
  await wait(2500);

  // New pack: the two ways to make one.
  await clickAt(main, side('حزمة جديدة'));
  await wait(2000);
  const make = await viewPage('make-pack').catch(() => undefined);
  if (make) {
    const cards = make.page.locator('.mode').filter({ hasText: 'Gemini' });
    await clickAt(make.page, cards.first(), make, false).catch(() => {});
    await wait(1500);
  }

  // Teacher review.
  await clickAt(main, side('مراجعة المعلّم'));
  await wait(2200);

  // Settings → live voice.
  await clickAt(main, side('الإعدادات'));
  await wait(1500);
  const settings = await viewPage('settings').catch(() => undefined);
  if (settings) {
    await clickAt(settings.page, settings.page.locator('a[href="#s-live"]'), settings).catch(
      () => {},
    );
    await wait(3000);
  }

  // Back home.
  await clickAt(main, side('الرئيسية'));
  await wait(2500);

  writeFileSync(
    join(outDir as string, 'app-nav.cursor.json'),
    JSON.stringify({ scale: rect.scale, points: cursor }, null, 1),
  );
  game.close();
});
