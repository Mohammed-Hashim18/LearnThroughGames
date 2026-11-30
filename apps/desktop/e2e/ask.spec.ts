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

// "Ask the companion": a question typed in the main window or on the overlay is answered from
// the example packs' own lessons and facts, offline.
const appDir = resolve(import.meta.dirname, '..');
const examples = resolve(appDir, '../../content/examples');
const shots = join(appDir, 'test-results', 'ask');
mkdirSync(shots, { recursive: true });

let app: ElectronApplication;
let home: string;

async function launch(pack: string, settings: Record<string, unknown> = {}) {
  home = mkdtempSync(join(tmpdir(), 'gl-e2e-ask-'));
  writeFileSync(join(home, 'settings.json'), JSON.stringify({ preset: 'gentle', ...settings }));
  app = await electron.launch({
    args: [appDir, `--user-data-dir=${join(home, 'electron')}`],
    env: { ...process.env, GAME_LEARNING_HOME: home, GL_PACK: join(examples, pack) },
  });
}

async function windowTitled(title: string): Promise<Page> {
  for (let i = 0; i < 100; i++) {
    for (const page of app.windows()) {
      if ((await page.title().catch(() => '')) === title) return page;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no window titled "${title}"`);
}

/** What the ask hotkey does: tells the overlay to open the box. */
async function pressAskHotkey(language: string) {
  await app.evaluate(
    ({ BrowserWindow }, open) => {
      const overlay = BrowserWindow.getAllWindows().find(
        (w) => w.getTitle() === 'Game Learning overlay',
      );
      overlay?.webContents.send('gl-ask:open', open);
    },
    { language, hotkey: 'Ctrl+Shift+A' },
  );
}

test.afterEach(() => stopApp(app));

test('English: the main window answers from the notes, with the source and the whole section', async () => {
  await launch('notes-sample', { askOwnAi: true, uiLanguage: 'en' });
  const main = await windowTitled('Game Learning');
  const box = main.locator('section.ask');
  await box
    .getByRole('textbox', { name: 'Ask the companion' })
    .fill('What makes evaporation faster?');
  await box.getByRole('button', { name: 'Ask', exact: true }).click();

  await expect(box.getByText('Here is what your notes say:')).toBeVisible();
  await expect(box.locator('.ask-passage.main .ask-source')).toContainText(
    'Water on Earth and Evaporation › What Makes Evaporation Faster?',
  );
  await expect(box.locator('.ask-passage.main mark').first()).toBeVisible();
  await box
    .locator('.ask-passage.main')
    .getByRole('button', { name: 'Read the whole section' })
    .click();
  await expect(box.locator('.ask-section')).toBeVisible();
  await box.screenshot({ path: join(shots, 'main-en.png') });

  // "Ask your own AI" (on in these settings): a prompt with the question on the clipboard.
  await box.getByRole('button', { name: 'Ask your own AI' }).click();
  await expect(box.getByText('Copied. Paste it into your AI chat.')).toBeVisible();
  const prompt = await app.evaluate(({ clipboard }) => clipboard.readText());
  expect(prompt).toContain('My question: What makes evaporation faster?');

  // Not in the notes: an honest answer and the closest topics, which can be asked about.
  await box.getByRole('textbox').fill('why do bats hang upside down?');
  await box.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(box.getByText('I couldn’t find that in your notes.')).toBeVisible();
  const topics = box.locator('.ask-topic');
  expect(await topics.count()).toBeGreaterThanOrEqual(2);
  await box.screenshot({ path: join(shots, 'main-en-not-found.png') });
  await topics.first().click();
  await expect(box.getByText('Here is what your notes say:')).toBeVisible();
});

test('English: the hotkey opens the box on the overlay', async () => {
  await launch('solar-system', { uiLanguage: 'en' });
  const overlay = await windowTitled('Game Learning overlay');
  await pressAskHotkey('en');
  const box = overlay.locator('section.ask');
  await expect(box).toBeVisible();
  await box.getByRole('textbox').fill('Which planet is the largest?');
  await box.getByRole('textbox').press('Enter');
  await expect(box.locator('.ask-passage.main blockquote')).toHaveText(
    'Jupiter is the largest planet.',
  );
  await expect(box.locator('.ask-source')).toContainText('The Sun and its planets');
  // No section in a pack without lessons, and no own-AI button while that setting is off.
  await expect(box.getByRole('button', { name: 'Read the whole section' })).toHaveCount(0);
  await expect(box.getByRole('button', { name: 'Ask your own AI' })).toHaveCount(0);
  await overlay.screenshot({ path: join(shots, 'overlay-en.png') });
  await box.getByRole('textbox').press('Escape');
  await expect(box).toHaveCount(0);
});

test('Arabic: right to left, answered from the Arabic example pack', async () => {
  await launch('arabic-animals', { uiLanguage: 'ar' });
  const main = await windowTitled('Game Learning');
  const box = main.locator('section.ask');
  await expect(box).toHaveAttribute('dir', 'rtl');
  await box
    .getByRole('textbox', { name: 'اسأل الرفيق' })
    .fill('لماذا لا تغوص أقدام الجمل في الرمل؟');
  await box.getByRole('button', { name: 'اسأل', exact: true }).click();
  await expect(box.getByText('هذا ما تقوله دروسك:')).toBeVisible();
  await expect(box.locator('.ask-passage.main .ask-source')).toContainText('حيوانات البر والصحراء');
  await expect(box.locator('.ask-passage.main blockquote')).toContainText('عريضة');
  await box.screenshot({ path: join(shots, 'main-ar.png') });

  const overlay = await windowTitled('Game Learning overlay');
  await pressAskHotkey('ar');
  const card = overlay.locator('section.ask');
  await card.getByRole('textbox').fill('كيف تتنفس الحيتان؟');
  await card.getByRole('textbox').press('Enter');
  await expect(card.locator('.ask-passage.main mark').first()).toBeVisible();
  await card
    .locator('.ask-passage.main')
    .getByRole('button', { name: 'اقرأ الفقرة كاملة' })
    .click();
  await expect(card.locator('.ask-section')).toBeVisible();
  await overlay.screenshot({ path: join(shots, 'overlay-ar.png') });

  await card.getByRole('textbox').fill('لماذا تتدلى الخفافيش رأسا على عقب؟');
  await card.getByRole('textbox').press('Enter');
  await expect(card.getByText('لم أجد هذا في دروسك.')).toBeVisible();
  await overlay.screenshot({ path: join(shots, 'overlay-ar-not-found.png') });
});

test('after an answer, "Ask a question" opens the box on the overlay', async () => {
  await launch('solar-system', { uiLanguage: 'en', questionScreen: 'overlay' });
  const main = await windowTitled('Game Learning');
  const overlay = await windowTitled('Game Learning overlay');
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
      integration: { id: 'e2e-sim', name: 'E2E simulator', version: '0' },
      game: { id: 'e2e-sim', name: 'Test Game' },
      capabilities: { events: ['player.died'], effects: [] },
    }),
  );
  await expect(main.getByText(/Connected to Test Game/)).toBeVisible();
  game.send(
    JSON.stringify({ type: 'event', id: 'e1', name: 'player.died', at: new Date().toISOString() }),
  );
  await expect(overlay.locator('.card .prompt')).toBeVisible();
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
  await overlay.screenshot({ path: join(shots, 'feedback-ask-button.png') });
  await overlay.getByRole('button', { name: 'Ask a question' }).click();
  const box = overlay.locator('section.ask');
  await expect(box.getByRole('textbox')).toBeFocused();
  await box.getByRole('textbox').fill('What moves around the Earth?');
  await box.getByRole('textbox').press('Enter');
  await expect(box.locator('.ask-passage.main blockquote')).toHaveText(
    'The Moon moves around the Earth.',
  );
  game.close();
});
