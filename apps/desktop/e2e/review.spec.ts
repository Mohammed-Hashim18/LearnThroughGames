import { randomBytes, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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
 * "Review this pack" in the real app: a teacher removes one question, edits one, keeps the
 * rest; the badge appears and the game is never asked the removed question.
 * Screenshots go to test-results/review/.
 */
const appDir = resolve(import.meta.dirname, '..');
const examples = resolve(appDir, '../../content/examples');
const shots = join(appDir, 'test-results', 'review');

let app: ElectronApplication | undefined;
let home: string;

async function windowTitled(title: string): Promise<Page> {
  for (let i = 0; i < 100; i++) {
    for (const page of app?.windows() ?? []) {
      if ((await page.title().catch(() => '')) === title) return page;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no window titled "${title}"`);
}

/** Starts the app; the same `home` again keeps the review made before. */
async function launch(pack: string, settings: Record<string, unknown> = {}, fresh = true) {
  if (fresh) {
    home = mkdtempSync(join(tmpdir(), 'gl-e2e-review-'));
    writeFileSync(
      join(home, 'settings.json'),
      // The answer card closes after 3 s (the shortest), not 8: four rounds wait for it.
      JSON.stringify({ preset: 'gentle', cooldownSeconds: 0, feedbackSeconds: 3, ...settings }),
    );
  }
  app = await electron.launch({
    args: [appDir, `--user-data-dir=${join(home, 'electron')}`],
    env: { ...process.env, GAME_LEARNING_HOME: home, GL_PACK: join(examples, pack) },
  });
}

test.beforeAll(() => mkdirSync(shots, { recursive: true }));
test.afterEach(async () => {
  await stopApp(app);
  app = undefined;
});

test('review a pack: remove one, edit one, keep the rest; the badge appears and the game never gets the removed one', async () => {
  test.setTimeout(150_000);
  const solar = join(examples, 'solar-system');
  const questions = JSON.parse(readFileSync(join(solar, 'questions.json'), 'utf8')) as {
    id: string;
    prompt: string;
  }[];
  const before = readFileSync(join(solar, 'questions.json'), 'utf8');
  const removed = questions[0] as { id: string; prompt: string };
  await launch('solar-system');
  const main = await windowTitled('Game Learning');
  await expect(main.getByText('· 9 questions')).toBeVisible();
  await main.getByRole('button', { name: /Review this pack/ }).click();

  const page = await windowTitled('Game Learning: Review this pack');
  await expect(page.getByRole('heading', { name: 'Review this pack' })).toBeVisible();
  await expect(page.getByText('0 of 9 reviewed')).toBeVisible();
  await expect(page.locator('article.question')).toHaveCount(9);
  await page.screenshot({ path: join(shots, 'start-en.png'), fullPage: true });

  await page.getByLabel('Your name (shown on the badge)').fill('Ms Huda');
  await page.getByLabel('Your name (shown on the badge)').press('Enter');

  // Keyboard only: R removes the first question and goes to the next.
  await page.locator(`[data-question="${removed.id}"]`).focus();
  await page.keyboard.press('r');
  await expect(page.getByText('1 of 9 reviewed')).toBeVisible();
  await expect(page.locator(`[data-question="${removed.id}"] .status`)).toHaveText('Removed');

  // E edits the second one inline; an empty question is refused with a reason.
  const second = questions[1] as { id: string };
  await page.keyboard.press('e');
  const card = page.locator(`[data-question="${second.id}"]`);
  const prompt = card.getByLabel('Question');
  await prompt.fill('');
  await card.getByRole('button', { name: /Save/ }).click();
  await expect(card.getByRole('alert')).toContainText('Write the question.');
  await prompt.fill('How many planets go around our Sun?');
  await card.getByLabel('Right answer: choice 2').check();
  await page.screenshot({ path: join(shots, 'edit-en.png') });
  await prompt.press('Control+Enter');
  await expect(card.locator('.status')).toHaveText('Edited');
  await expect(card.locator('.prompt')).toHaveText('How many planets go around our Sun?');

  // The filter shows what is left; K keeps each one and moves on.
  await page.getByRole('radio', { name: /Not reviewed yet/ }).click();
  await expect(page.locator('article.question')).toHaveCount(7);
  await page.locator('article.question').first().focus();
  for (let i = 0; i < 7; i++) await page.keyboard.press('k');
  await expect(page.getByText('9 of 9 reviewed')).toBeVisible();
  await expect(page.getByText('Every question is reviewed.')).toBeVisible();
  await page.getByRole('radio', { name: /^All/ }).click();
  await expect(page.locator('.badge.checked')).toContainText('Checked by a teacher');
  await expect(page.locator('.badge.checked')).toContainText('by Ms Huda');
  await page.screenshot({ path: join(shots, 'done-en.png'), fullPage: true });

  // The main window shows the badge.
  await expect(main.locator('.review-badge.checked')).toContainText('Checked by a teacher');
  await main.screenshot({ path: join(shots, 'main-badge-en.png'), fullPage: true });

  // Saved in the app's folder (a built-in pack); the pack itself is unchanged.
  const reviewFile = join(home, 'reviews', 'example-solar-system.json');
  expect(existsSync(reviewFile)).toBe(true);
  const saved = JSON.parse(readFileSync(reviewFile, 'utf8'));
  expect(saved.reviewer).toBe('Ms Huda');
  expect(saved.questions[removed.id].decision).toBe('removed');
  expect(saved.questions[second.id].decision).toBe('edited');
  expect(readFileSync(join(solar, 'questions.json'), 'utf8')).toBe(before);

  // Export a reviewed copy (the folder dialog is answered by the test).
  const exportTo = mkdtempSync(join(tmpdir(), 'gl-e2e-export-'));
  await app?.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: [dir] })) as never;
  }, exportTo);
  await page.getByRole('button', { name: /Export a reviewed copy/ }).click();
  await expect(page.getByText(/Saved a reviewed copy \(8 questions\)/)).toBeVisible();
  const copy = join(exportTo, 'example-solar-system-reviewed');
  const copyManifest = JSON.parse(readFileSync(join(copy, 'pack.json'), 'utf8'));
  expect(copyManifest.review.reviewer).toBe('Ms Huda');
  expect(copyManifest.review.fingerprints).toHaveLength(8);
  expect(JSON.parse(readFileSync(join(copy, 'questions.json'), 'utf8'))).toHaveLength(8);

  // After a restart the hub loads the review: 8 questions, and the removed one is never asked.
  await stopApp(app);
  await launch('solar-system', {}, false);
  const main2 = await windowTitled('Game Learning');
  await expect(main2.getByText('· 8 questions')).toBeVisible();
  await expect(main2.locator('.review-badge.checked')).toBeVisible();
  const overlay = await windowTitled('Game Learning overlay');
  const discovery = JSON.parse(readFileSync(join(home, 'hub.json'), 'utf8'));
  const game = new WebSocket(`ws://127.0.0.1:${discovery.port}/`);
  await new Promise((r) => game.once('open', r));
  game.send(
    JSON.stringify({
      type: 'hello',
      protocol: '1',
      role: 'game',
      token: discovery.token,
      integration: { id: 'e2e-sim', name: 'E2E simulator', version: '0' },
      game: { id: 'e2e-sim', name: 'Test Game' },
      capabilities: { events: ['player.died'], effects: [] },
    }),
  );
  await expect(main2.getByText(/Connected to Test Game/)).toBeVisible();
  const asked: string[] = [];
  for (let round = 0; round < 4; round++) {
    game.send(
      JSON.stringify({
        type: 'event',
        id: `d${round}`,
        name: 'player.died',
        at: new Date().toISOString(),
      }),
    );
    const promptEl = overlay.locator('.card .prompt');
    await expect(promptEl).toBeVisible();
    asked.push((await promptEl.textContent()) ?? '');
    const verdict = overlay.locator('.card .verdict');
    for (let step = 0; step < 8 && !(await verdict.count()); step++) {
      if (await overlay.locator('.card .typed-input').count()) {
        await overlay.locator('.card .typed-input').fill('Jupiter');
        await overlay.locator('.card .submit').click();
      } else {
        await overlay.locator('.card .choice:not(.submit)').first().click();
      }
      await overlay.waitForTimeout(150);
    }
    await expect(verdict).toBeVisible();
    await expect(overlay.locator('.card .prompt')).toBeHidden({ timeout: 20_000 });
  }
  game.close();
  expect(asked).toHaveLength(4);
  expect(asked).not.toContain(removed.prompt);
});

test('Arabic: the review page reads right to left and the keys work', async () => {
  await launch('arabic-animals', { uiLanguage: 'ar' });
  const main = await windowTitled('Game Learning');
  await main.getByRole('button', { name: /مراجعة الحزمة/ }).click();
  const page = await windowTitled('Game Learning: Review this pack');
  await expect(page.locator('main.review')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { name: 'مراجعة هذه الحزمة' })).toBeVisible();
  await expect(page.getByText('تمت مراجعة 0 من 60')).toBeVisible();
  await page.screenshot({ path: join(shots, 'start-ar.png') });
  await page.locator('article.question').first().focus();
  await page.keyboard.press('k');
  await page.keyboard.press('r');
  await page.keyboard.press('e');
  await expect(page.locator('form.edit')).toBeVisible();
  await page.screenshot({ path: join(shots, 'edit-ar.png') });
  await page.keyboard.press('Escape');
  await expect(page.getByText('تمت مراجعة 2 من 60')).toBeVisible();
});

test('with a parent PIN, the review page asks for it first', async () => {
  home = mkdtempSync(join(tmpdir(), 'gl-e2e-review-'));
  writeFileSync(join(home, 'settings.json'), JSON.stringify({ preset: 'gentle' }));
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync('2468', salt, 32).toString('hex');
  writeFileSync(join(home, 'lock.json'), JSON.stringify({ salt, hash }));
  await launch('solar-system', {}, false);
  const main = await windowTitled('Game Learning');
  await main.getByRole('button', { name: /Review this pack/ }).click();
  const page = await windowTitled('Game Learning: Review this pack');
  await expect(page.getByText('Reviewing is locked with the parent PIN.')).toBeVisible();
  await expect(page.locator('article.question')).toHaveCount(0);
  await page.getByLabel('PIN').fill('1111');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong PIN. Try again.');
  await page.getByLabel('PIN').fill('2468');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.locator('article.question')).toHaveCount(9);
});
