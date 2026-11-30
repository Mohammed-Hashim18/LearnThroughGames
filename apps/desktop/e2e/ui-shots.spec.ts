import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type ElectronApplication, _electron as electron, type Page, test } from '@playwright/test';
import WebSocket from 'ws';
import { stopApp } from './stop.ts';

/**
 * Screenshots of the main screens, for UI work (not a test): UI_SHOTS=<label> saves them in
 * test-results/ui-shots/<label>/. Skipped otherwise.
 *
 *   $env:UI_SHOTS='before'; npx playwright test e2e/ui-shots.spec.ts
 */
const label = process.env.UI_SHOTS;
test.skip(!label, 'set UI_SHOTS=<label> to take UI screenshots');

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
      integration: { id: 'sim', name: 'Simulator', version: '0' },
      game: { id: 'sim', name: 'Hollow Knight' },
      capabilities: { events: ['player.died', 'player.rested'], effects: ['currency.grant'] },
    }),
  );
  await new Promise((r) => setTimeout(r, 300));
  return game;
}

const died = (id: string) =>
  JSON.stringify({ type: 'event', id, name: 'player.died', at: new Date().toISOString() });

test.beforeAll(() => mkdirSync(out, { recursive: true }));
test.afterEach(() => stopApp(app));

for (const [lang, pack] of [
  ['en', 'solar-system'],
  ['ar', 'arabic-animals'],
] as const) {
  test(`main window, settings and overlay (${lang})`, async () => {
    await launch(pack, { uiLanguage: lang });
    const main = await windowTitled('Game Learning');
    await main.waitForTimeout(800);
    await main.screenshot({ path: join(out, `${lang}-main.png`), fullPage: true });

    await main
      .getByRole('button', { name: lang === 'en' ? 'Settings' : 'الإعدادات', exact: true })
      .click();
    const settings = await windowTitled('Game Learning: Settings');
    await settings.waitForTimeout(600);
    await settings.screenshot({ path: join(out, `${lang}-settings.png`) });
    await settings.close();

    const overlay = await windowTitled('Game Learning overlay');
    const game = await connectGame();
    game.send(died('d1'));
    await overlay.locator('.card .prompt').waitFor();
    await overlay.waitForTimeout(700);
    await overlay.screenshot({ path: join(out, `${lang}-question.png`) });
    // Answer with the first choice and capture the feedback card.
    await overlay.locator('.card .choice:not(.submit)').first().click();
    await overlay.waitForTimeout(900);
    await overlay.screenshot({ path: join(out, `${lang}-feedback.png`) });
    await main.screenshot({ path: join(out, `${lang}-main-after.png`), fullPage: true });
    game.close();
  });
}
