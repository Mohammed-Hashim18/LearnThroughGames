import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  type ElectronApplication,
  _electron as electron,
  expect,
  type Page,
  test,
} from '@playwright/test';
import WebSocket from 'ws';
import { stopApp } from './stop.ts';

/**
 * Redemption, not loss: a wrong answer holds the reward ("Held by your Shade"), and the same
 * question answered right later wins it back doubled, with the Geo confirmed by the game.
 * A one-question pack, so the same question comes back; no wait before it may come back.
 */
const appDir = resolve(import.meta.dirname, '..');
const shots = join(appDir, 'test-results');

let app: ElectronApplication;
let home: string;

test.afterEach(() => stopApp(app));

function makePack(language: 'en' | 'ar'): string {
  const dir = mkdtempSync(join(tmpdir(), 'gl-redeem-pack-'));
  const en = language === 'en';
  writeFileSync(
    join(dir, 'pack.json'),
    JSON.stringify({
      formatVersion: 1,
      id: `redeem-${language}`,
      title: en ? 'Redemption test' : 'اختبار الاستعادة',
      language,
      subject: 'science',
      audience: { grade: 4, ageRange: '9-10' },
      source: { title: 'e2e', pageOffset: 0 },
      license: 'CC-BY-SA-4.0',
      units: [
        {
          id: 'u1',
          title: en ? 'Space' : 'الفضاء',
          lessons: [{ id: 'u1-l1', title: en ? 'The Sun' : 'الشمس', pages: [1, 1] }],
        },
      ],
    }),
  );
  writeFileSync(
    join(dir, 'questions.json'),
    JSON.stringify([
      {
        id: 'u1-l1-q01',
        factIds: ['u1-l1-f01'],
        prompt: en ? 'The Sun is a star.' : 'الشمس نجم.',
        explanation: en ? 'Yes! The Sun is the closest star.' : 'نعم! الشمس أقرب نجم إلينا.',
        difficulty: 1,
        type: 'true-false',
        answer: true,
      },
    ]),
  );
  writeFileSync(
    join(dir, 'facts.json'),
    JSON.stringify([
      {
        id: 'u1-l1-f01',
        unitId: 'u1',
        lessonId: 'u1-l1',
        statement: en ? 'The Sun is a star.' : 'الشمس نجم.',
        kind: 'fact',
        pages: [1],
        importance: 'core',
      },
    ]),
  );
  return dir;
}

async function windowTitled(title: string | RegExp): Promise<Page> {
  for (let i = 0; i < 100; i++) {
    for (const page of app.windows()) {
      const t = await page.title().catch(() => '');
      if (typeof title === 'string' ? t === title : title.test(t)) return page;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no window titled "${title}"`);
}

async function launch(pack: string) {
  home = mkdtempSync(join(tmpdir(), 'gl-e2e-'));
  mkdirSync(home, { recursive: true });
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({
      preset: 'gentle',
      xpBadge: 'always',
      questionScreen: 'overlay',
      cooldownSeconds: 0,
      redeemMinGapMinutes: 0,
      companion: false,
      feedbackSeconds: 60,
    }),
  );
  app = await electron.launch({
    args: [appDir, `--user-data-dir=${join(home, 'electron')}`],
    env: { ...process.env, GAME_LEARNING_HOME: home, GL_PACK: pack },
  });
}

/** A fake game with Geo that applies every reward it is sent. */
async function connectGame(): Promise<WebSocket> {
  const discovery = JSON.parse(readFileSync(join(home, 'hub.json'), 'utf8')) as {
    port: number;
    token: string;
  };
  const game = new WebSocket(`ws://127.0.0.1:${discovery.port}/`);
  await new Promise((r) => game.once('open', r));
  game.on('message', (raw) => {
    const m = JSON.parse(String(raw)) as { type: string; id: string };
    if (m.type === 'effect') {
      game.send(JSON.stringify({ type: 'effect.result', effectId: m.id, status: 'applied' }));
    }
  });
  game.send(
    JSON.stringify({
      type: 'hello',
      protocol: '1',
      role: 'game',
      token: discovery.token,
      integration: { id: 'e2e-sim', name: 'E2E simulator', version: '0' },
      game: { id: 'e2e-sim', name: 'Test Game' },
      capabilities: { events: ['player.died'], effects: ['currency.grant'] },
    }),
  );
  return game;
}

let deaths = 0;
const died = () =>
  JSON.stringify({
    type: 'event',
    id: `d${++deaths}`,
    name: 'player.died',
    at: new Date().toISOString(),
  });

for (const lang of ['en', 'ar'] as const) {
  test(`wrong → held by the Shade → right later → redeemed double (${lang})`, async () => {
    const en = lang === 'en';
    await launch(makePack(lang));
    const main = await windowTitled('Game Learning');
    const overlay = await windowTitled('Game Learning overlay');
    const game = await connectGame();
    await expect(main.getByText(/Test Game/).first()).toBeVisible();
    const card = overlay.locator('.card');

    // Wrong: nothing is taken, the reward is held.
    game.send(died());
    await expect(card.locator('.prompt')).toBeVisible();
    await card.locator('.choice').nth(1).click(); // "False"
    const held = card.locator('.held');
    await expect(held).toBeVisible();
    await expect(held).toContainText('+50');
    await expect(held).toContainText(en ? 'Your Shade is holding' : 'ظلّك يحتفظ لك');
    await expect(held).toContainText(en ? 'win it back double' : 'مضاعفة');
    await expect(overlay.locator('.hud .debts')).toContainText('1');
    await overlay.screenshot({ path: join(shots, `redemption-held-${lang}.png`) });

    // My progress lists the open debt and what it is worth.
    await main.getByRole('button', { name: en ? /My progress/ : /تقدّمي/ }).click();
    const report = await windowTitled(en ? /^My progress/ : /^تقدّمي/);
    await expect(report.locator('#debts')).toBeVisible();
    await expect(report.locator('.debt .back')).toContainText('+100');
    await report.screenshot({ path: join(shots, `redemption-report-${lang}.png`), fullPage: true });

    // Later, the same question: right this time wins it back doubled.
    await card.locator('.continue').click();
    await expect(card).toHaveCount(0);
    game.send(died());
    await expect(card.locator('.redeem-chance')).toBeVisible();
    await expect(card.locator('.offer')).toContainText('100');
    await card.locator('.choice').first().click(); // "True"
    const redeemed = card.locator('.redeemed');
    await expect(redeemed).toBeVisible();
    await expect(redeemed).toContainText(en ? 'Redeemed!' : 'استعدتها!');
    await expect(card.locator('.rewards')).toContainText('+20');
    // The Geo shows once the game confirmed it.
    await expect(card.locator('.rewards .won-back')).toContainText('+100');
    await expect(overlay.locator('.hud .debts')).toHaveCount(0);
    await overlay.screenshot({ path: join(shots, `redemption-redeemed-${lang}.png`) });
    game.close();
  });
}
