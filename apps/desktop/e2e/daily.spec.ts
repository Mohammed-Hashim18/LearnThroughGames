import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  type ElectronApplication,
  _electron as electron,
  expect,
  type Locator,
  type Page,
  test,
} from '@playwright/test';
import { stopApp } from './stop.ts';

// Question of the day and the streak shield: answered in the main window and on the phone page.
// GL_SHOTS=<folder> saves screenshots of both, to look at the design.

const appDir = resolve(import.meta.dirname, '..');
const examplePack = resolve(appDir, '../../content/examples/solar-system');
const shots = process.env.GL_SHOTS;

let app: ElectronApplication;
let home: string;

async function launch(settings: Record<string, unknown>) {
  home = mkdtempSync(join(tmpdir(), 'gl-e2e-'));
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({ preset: 'gentle', xpBadge: 'always', ...settings }),
  );
  app = await electron.launch({
    args: [appDir, `--user-data-dir=${join(home, 'electron')}`],
    env: { ...process.env, GAME_LEARNING_HOME: home, GL_PACK: examplePack },
  });
}

async function windowWhere(test: (page: Page) => Promise<boolean>): Promise<Page> {
  for (let i = 0; i < 100; i++) {
    for (const page of app.windows()) if (await test(page).catch(() => false)) return page;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('window not found');
}

const mainWindow = () =>
  windowWhere(async (p) => (await p.title()) === 'Game Learning' && p.url().includes('home.html'));

/** Answers whatever kind of question is in `card` (the pack has all five kinds). */
async function answerAny(page: Page, card: Locator, typed: string, submit: () => Promise<void>) {
  const verdict = card.locator('.verdict, .good, .bad');
  for (let step = 0; step < 8 && !(await verdict.count()); step++) {
    if (await card.locator('input').count()) {
      await card.locator('input').fill(typed);
      await submit();
    } else {
      await card.locator('.choice').first().click();
    }
    await page.waitForTimeout(150);
  }
  await expect(verdict.first()).toBeVisible();
}

function progressDays(): Record<string, { review?: string[]; qotdCorrect?: boolean }> {
  const file = join(home, 'progress', 'example-solar-system.json');
  if (!existsSync(file)) return {};
  return JSON.parse(readFileSync(file, 'utf8')).days ?? {};
}

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

test.afterEach(() => stopApp(app));

test('question of the day in the main window: the quick review keeps the streak', async () => {
  await launch({ reviewQuestions: 2, questionOfTheDayXp: 25 });
  const main = await mainWindow();
  const card = main.locator('section.daily');
  await expect(card.getByRole('heading', { name: /Question of the day/ })).toBeVisible();
  await expect(card.getByText('+25 XP for a right answer')).toBeVisible();
  if (shots) {
    mkdirSync(shots, { recursive: true });
    await main.screenshot({ path: join(shots, 'main-card.png') });
  }

  await card.getByRole('button', { name: 'Answer it' }).click();
  await expect(card.locator('.prompt')).toBeVisible();
  if (shots) await card.screenshot({ path: join(shots, 'main-question.png') });
  await answerAny(main, card, 'Jupiter', () => card.locator('input').press('Enter'));
  await expect(card.locator('.dots .dot.on')).toHaveCount(1);
  await expect(card.getByText('1 more for a streak shield')).toBeVisible();
  if (shots) await card.screenshot({ path: join(shots, 'main-feedback.png') });

  // The follow-up question, then the review is done: today keeps the streak.
  await card.getByRole('button', { name: 'Next question' }).click();
  await expect(card.getByRole('heading', { name: /Quick review · Question 2 of 2/ })).toBeVisible();
  await answerAny(main, card, 'Jupiter', () => card.locator('input').press('Enter'));
  await expect(card.getByText(/Review done! Today keeps your streak/)).toBeVisible();
  await card.getByRole('button', { name: 'Close' }).click();
  await expect(card.getByText(/1 days in a row/)).toBeVisible();
  await expect(card.getByText(/Done for today/)).toBeVisible();
  if (shots) await main.screenshot({ path: join(shots, 'main-done.png') });

  await expect.poll(() => progressDays()[todayKey()]?.review?.length ?? 0).toBe(2);
  expect(progressDays()[todayKey()]?.qotdCorrect).toBeDefined();
});

test('question of the day on the phone page', async () => {
  await launch({});
  const main = await mainWindow();
  await main.getByRole('button', { name: /Connect a phone/ }).click();
  const pairing = await windowWhere(
    async (p) => p.url().startsWith('data:') && (await p.title()) === 'Connect a phone',
  );
  const url = (await pairing.locator('small').first().textContent()) ?? '';
  test.skip(!url.startsWith('http://'), 'this PC is not on a home network');

  // The phone: a small window that opens the pairing link, like a phone camera would.
  await app.evaluate(({ BrowserWindow }, link) => {
    const phone = new BrowserWindow({ width: 390, height: 844, title: 'phone' });
    void phone.loadURL(link);
  }, url);
  const phone = await windowWhere(async (p) => p.url().includes('/phone'));
  const card = phone.locator('section.daily');
  await expect(card.getByRole('heading', { name: /Question of the day/ })).toBeVisible();
  if (shots) await phone.screenshot({ path: join(shots, 'phone-card.png') });
  await card.getByRole('button', { name: 'Answer it' }).click();
  await expect(phone.locator('.prompt')).toBeVisible();
  if (shots) await phone.screenshot({ path: join(shots, 'phone-question.png') });
  const app$ = phone.locator('#app');
  await answerAny(phone, app$, 'Jupiter', () =>
    app$.getByRole('button', { name: 'Answer', exact: true }).click(),
  );
  await expect(app$.getByText('4 more for a streak shield')).toBeVisible();
  if (shots) await phone.screenshot({ path: join(shots, 'phone-feedback.png') });
  // The main window hears it too: the question of the day is answered.
  await main.locator('.side-item').first().click(); // back to the main page
  await expect(main.locator('section.daily').getByText('4 more for a streak shield')).toBeVisible();
});

test('the question of the day card in Arabic reads right to left', async () => {
  await launch({ uiLanguage: 'ar' });
  const main = await mainWindow();
  const card = main.locator('section.daily');
  await expect(card.getByRole('heading', { name: /سؤال اليوم/ })).toBeVisible();
  await expect(main.locator('main')).toHaveAttribute('dir', 'rtl');
  await card.getByRole('button', { name: 'أجب عنه' }).click();
  await expect(card.locator('.prompt')).toBeVisible();
  if (shots) await main.screenshot({ path: join(shots, 'main-ar.png') });
});
