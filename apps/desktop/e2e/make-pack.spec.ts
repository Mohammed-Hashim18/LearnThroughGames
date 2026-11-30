import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  type ElectronApplication,
  _electron as electron,
  expect,
  type Page,
  test,
} from '@playwright/test';
import { killTree, stopApp } from './stop.ts';

/**
 * "Make a pack from my notes" in the real app, with a fake AI (GL_FAKE_LLM=1), so it needs no
 * key and no internet. Screenshots go to test-results/make-pack/.
 */
const appDir = resolve(import.meta.dirname, '..');
const examplePack = resolve(appDir, '../../content/examples/solar-system');
const shots = join(appDir, 'test-results', 'make-pack');

const NOTES = `## The water cycle
The Sun heats the water in the oceans. Warm water turns into water vapour. Water vapour rises into the air.

## Clouds and rain
Water vapour cools high in the sky. Cool vapour turns into tiny drops that make clouds. Heavy drops fall as rain.`;

const ARABIC = `## النبات
يحتاج النبات إلى الماء لكي ينمو. تصنع الأوراق الغذاء بمساعدة ضوء الشمس. تمتص الجذور الماء من التربة.
تحمل الساق الماء من الجذور إلى الأوراق. تنتج الأزهار البذور التي تصبح نباتات جديدة. تحتاج البذور إلى الدفء لكي تنبت.`;

let app: ElectronApplication;
let home: string;
let relaunched: number | undefined;

async function windowTitled(title: string): Promise<Page> {
  for (let i = 0; i < 100; i++) {
    for (const page of app.windows()) {
      if ((await page.title().catch(() => '')) === title) return page;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no window titled "${title}"`);
}

/** No GL_PACK: the pack comes from settings.json, so "Study this pack" really switches it. */
async function launch(settings: Record<string, unknown> = {}) {
  home = mkdtempSync(join(tmpdir(), 'gl-e2e-make-'));
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({ preset: 'gentle', packDir: examplePack, ...settings }),
  );
  const { GL_PACK: _ignored, GEMINI_API_KEY: _k, ...env } = process.env;
  for (const name of Object.keys(env)) if (/^GEMINI_API_KEY\d*$/.test(name)) delete env[name];
  app = await electron.launch({
    args: [appDir, `--user-data-dir=${join(home, 'electron')}`],
    env: { ...env, GAME_LEARNING_HOME: home, GL_FAKE_LLM: '1', GL_FAKE_LLM_DELAY_MS: '150' },
  });
}

test.beforeAll(() => mkdirSync(shots, { recursive: true }));

test.afterEach(async () => {
  if (relaunched) {
    killTree(relaunched);
    relaunched = undefined;
  }
  await stopApp(app);
});

test('make a pack from notes, see it in My packs, and study it', async () => {
  await launch();
  const main = await windowTitled('Game Learning');
  await expect(main.getByText('Example: The Solar System')).toBeVisible();
  await main.getByRole('button', { name: /Make a pack from my notes/ }).click();

  const dialog = await windowTitled('Game Learning: Make a pack');
  await expect(dialog.getByRole('heading', { name: 'Make a pack from my notes' })).toBeVisible();
  // "Your own AI" is the default; this test uses the app's AI steps (a fake AI in test mode).
  await expect(dialog.getByRole('radio', { name: /Your own AI/ })).toBeChecked();
  await dialog.getByRole('radio', { name: /A Gemini key/ }).check();
  await expect(dialog.getByText(/sent to Google Gemini/)).toBeVisible();
  const make = dialog.getByRole('button', { name: 'Make it' });
  await expect(make).toBeDisabled();
  await dialog.getByLabel('Pack title (optional)').fill('The water cycle');
  await dialog.getByRole('button', { name: 'English' }).click();
  await dialog.getByLabel('Your notes').fill(NOTES);
  await dialog.screenshot({ path: join(shots, 'dialog-en.png') });
  await make.click();

  await expect(dialog.getByRole('heading', { name: 'Making your pack…' })).toBeVisible();
  await expect(dialog.locator('.steps li.active')).toBeVisible();
  await dialog.screenshot({ path: join(shots, 'progress-en.png') });

  await expect(dialog.getByRole('heading', { name: 'Your pack is ready' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(dialog.getByText('The water cycle', { exact: true })).toBeVisible();
  await expect(dialog.getByText(/of 6 facts are taught/)).toBeVisible();
  await dialog.screenshot({ path: join(shots, 'result-en.png') });

  // The pack is on disk under <config>/packs, finished (no half-made folder left).
  const packs = readdirSync(join(home, 'packs'));
  expect(packs).toHaveLength(1);
  const packDir = join(home, 'packs', packs[0] as string);
  expect(existsSync(join(packDir, 'questions.json'))).toBe(true);

  // It appears in My packs in the main window.
  await main.locator('.side-item').first().click(); // back to the main page
  const myPacks = main.locator('.my-packs');
  await expect(myPacks.getByText('The water cycle')).toBeVisible();
  await main.screenshot({ path: join(shots, 'main-my-packs.png'), fullPage: true });

  // Studying it saves the pack folder and restarts the app with it.
  const first = app.process();
  const firstPid = first.pid;
  await dialog.getByRole('button', { name: 'Study this pack now' }).click();
  await expect
    .poll(() => JSON.parse(readFileSync(join(home, 'settings.json'), 'utf8')).packDir)
    .toBe(packDir);
  await expect.poll(() => first.exitCode, { timeout: 15_000 }).not.toBeNull();
  await expect
    .poll(
      () => {
        const pid = JSON.parse(readFileSync(join(home, 'hub.json'), 'utf8')).pid as number;
        if (pid !== firstPid) relaunched = pid;
        return readFileSync(join(home, 'logs', 'app.log'), 'utf8');
      },
      { timeout: 30_000 },
    )
    .toContain(`studying pack: ${packDir}`);
});

test('the dialog in Arabic is right to left, and makes an Arabic pack', async () => {
  await launch({ uiLanguage: 'ar' });
  const main = await windowTitled('Game Learning');
  await main.getByRole('button', { name: /اصنع حزمة من ملاحظاتي/ }).click();
  const dialog = await windowTitled('Game Learning: Make a pack');
  await expect(dialog.locator('main.make-pack')).toHaveAttribute('dir', 'rtl');
  await dialog.getByRole('radio', { name: /مفتاح Gemini/ }).check();
  await dialog.getByLabel('ملاحظاتك').fill(ARABIC);
  await dialog.screenshot({ path: join(shots, 'dialog-ar.png') });
  await dialog.getByRole('button', { name: 'اصنعها' }).click();
  await expect(dialog.locator('.steps li.active')).toBeVisible();
  await dialog.screenshot({ path: join(shots, 'progress-ar.png') });
  await expect(dialog.getByRole('heading', { name: 'حزمتك جاهزة' })).toBeVisible({
    timeout: 30_000,
  });
  await dialog.screenshot({ path: join(shots, 'result-ar.png') });
  await main.locator('.side-item').first().click(); // back to the main page
  await expect(main.locator('.my-packs li')).toHaveCount(1);
  await main.screenshot({ path: join(shots, 'main-my-packs-ar.png'), fullPage: true });
});

test('"use your own AI": copy the prompt, paste the answer, make the pack (no key)', async () => {
  await launch();
  const main = await windowTitled('Game Learning');
  await main.getByRole('button', { name: /Make a pack from my notes/ }).click();
  const dialog = await windowTitled('Game Learning: Make a pack');
  await expect(dialog.getByText(/The app sends nothing/)).toBeVisible();
  await dialog.getByLabel('Pack title (optional)').fill('The water cycle');
  await dialog.getByRole('button', { name: 'English' }).click();
  await dialog.getByLabel('Your notes').fill(NOTES);

  // The prompt goes to the clipboard, with the notes and the answer format in it.
  await dialog.getByRole('button', { name: 'Copy the prompt' }).click();
  await expect(dialog.getByText(/Copied!/)).toBeVisible();
  const prompt = await app.evaluate(({ clipboard }) => clipboard.readText());
  expect(prompt).toContain(NOTES.split('\n')[1]);
  expect(prompt).toContain('Answer with ONLY the JSON');

  const make = dialog.getByRole('button', { name: 'Make it' });
  const answerBox = dialog.getByLabel(/Paste the AI's whole answer/);
  // Not an answer: it says what to do, and Make stays off.
  await answerBox.fill('Sorry, I can only help with that tomorrow.');
  await expect(dialog.getByRole('alert')).toContainText('whole answer');
  await expect(make).toBeDisabled();

  // An answer as a chat writes it: a sentence, then the JSON in a code block.
  const answer = {
    title: 'The water cycle',
    facts: [
      { lesson: 1, text: 'The sun warms water and it evaporates.' },
      { lesson: 1, text: 'Clouds are made of tiny drops of water.' },
    ],
    lessons: [
      {
        title: 'Up and down',
        sections: [{ kind: 'explain', body: 'The sun warms the water…', facts: [1, 2] }],
      },
    ],
    questions: [
      { type: 'true-false', facts: [1], prompt: 'The sun makes water evaporate.', answer: true },
      { type: 'true-false', facts: [2], prompt: 'Clouds are made of smoke.', answer: false },
      { type: 'true-false', facts: [2], prompt: 'Clouds float in the sky.', answer: true },
      {
        type: 'typed',
        facts: [1],
        prompt: 'Water turning into vapour is …?',
        answers: ['evaporation'],
      },
      {
        type: 'multiple-choice',
        facts: [2],
        prompt: 'Clouds are made of?',
        choices: ['Tiny drops', 'Smoke', 'Cotton'],
        answer: 7,
      },
    ],
  };
  const fence = '```';
  await answerBox.fill(`Here you go!\n${fence}json\n${JSON.stringify(answer, null, 2)}\n${fence}`);
  await expect(dialog.getByRole('status').filter({ hasText: 'Found 2 facts' })).toContainText(
    '1 question(s) will be left out',
  );
  await dialog.screenshot({ path: join(shots, 'own-ai-en.png'), fullPage: true });

  // Optional second opinion: the check prompt lists the questions with their answer keys.
  await dialog.getByText('3. Optional: a second opinion from another AI').click();
  await dialog.getByRole('button', { name: 'Copy the check prompt' }).click();
  const check = await app.evaluate(({ clipboard }) => clipboard.readText());
  expect(check).toContain('u1-l1-q01');
  expect(check).toContain('answer key: true');
  await dialog.getByLabel("Paste the checking AI's answer here").fill(
    JSON.stringify({
      issues: [
        { questionId: 'u1-l1-q01', kind: 'confusing', problem: 'Unclear.', severity: 'high' },
      ],
    }),
  );
  await expect(dialog.getByText(/1 serious problem\(s\)/)).toBeVisible();
  await make.click();

  await expect(dialog.getByRole('heading', { name: 'Your pack is ready' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(dialog.getByText(/1 question\(s\) were left out/)).toBeVisible();
  await expect(dialog.getByText(/Made by your own AI in one step/)).toBeVisible();
  await expect(
    dialog.getByText(/1 question\(s\) were taken out after the second opinion/),
  ).toBeVisible();
  await dialog.screenshot({ path: join(shots, 'own-ai-result-en.png') });
  await main.locator('.side-item').first().click(); // back to the main page
  await expect(main.locator('.my-packs').getByText('The water cycle')).toBeVisible();
});

test('"use your own AI" with photos: no typed notes, the AI reads the pages', async () => {
  await launch();
  const main = await windowTitled('Game Learning');
  await main.getByRole('button', { name: /Make a pack from my notes/ }).click();
  const dialog = await windowTitled('Game Learning: Make a pack');
  await dialog.getByRole('button', { name: 'English' }).click();
  await dialog.getByLabel(/My notes are photos/).check();
  await expect(dialog.getByText(/attach the photos/)).toBeVisible();

  // No typed notes needed: the prompt asks the chat to read the attached photos.
  await dialog.getByRole('button', { name: 'Copy the prompt' }).click();
  const prompt = await app.evaluate(({ clipboard }) => clipboard.readText());
  expect(prompt).toContain('photos attached to this message');

  const answer = {
    notes:
      '## Water\nThe sun warms the water in the sea and it evaporates into vapour. ' +
      'The vapour rises and cools high in the sky. Clouds are tiny drops of water. ' +
      'When the drops get heavy, they fall as rain or snow.',
    title: 'Water',
    facts: [
      { lesson: 1, text: 'The sun warms the water and it evaporates.' },
      { lesson: 1, text: 'Clouds are tiny drops of water.' },
    ],
    lessons: [{ title: 'Water', sections: [{ kind: 'explain', body: 'The sun…', facts: [1, 2] }] }],
    questions: [
      { type: 'true-false', facts: [1], prompt: 'The sun makes water evaporate.', answer: true },
      { type: 'true-false', facts: [2], prompt: 'Clouds are smoke.', answer: false },
      { type: 'typed', facts: [2], prompt: 'Clouds are tiny …?', answers: ['drops'] },
    ],
  };
  await dialog.getByLabel(/Paste the AI's whole answer/).fill(JSON.stringify(answer));
  await expect(dialog.getByText(/The AI read 41 words from the photos/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Make it' }).click();
  await expect(dialog.getByRole('heading', { name: 'Your pack is ready' })).toBeVisible({
    timeout: 30_000,
  });
  const packs = readdirSync(join(home, 'packs'));
  const notes = readFileSync(join(home, 'packs', packs[0] as string, 'notes.md'), 'utf8');
  expect(notes).toContain('Clouds are tiny drops of water.');

  // The chat got the prompt without photos: it says so, and the app explains.
  await dialog.getByRole('button', { name: 'Make another pack' }).click();
  await dialog.getByLabel(/My notes are photos/).check();
  await dialog.getByLabel(/Paste the AI's whole answer/).fill('{"error": "no photos"}');
  await expect(dialog.getByRole('alert')).toContainText('got no photos');
});

test('"use your own AI": a loosely written answer still makes a pack; a cut-off one says so', async () => {
  await launch();
  const main = await windowTitled('Game Learning');
  await main.getByRole('button', { name: /Make a pack from my notes/ }).click();
  const dialog = await windowTitled('Game Learning: Make a pack');
  await dialog.getByRole('button', { name: 'English' }).click();
  await dialog.getByLabel('Your notes').fill(NOTES);
  const make = dialog.getByRole('button', { name: 'Make it' });
  const answerBox = dialog.getByLabel(/Paste the AI's whole answer/);

  // As chats often write it: other type names, a letter for the answer, facts as sentences,
  // no lessons, true/false as words.
  const loose = {
    title: 'Rain',
    facts: ['The sun warms water and it evaporates.', 'Clouds are made of tiny drops of water.'],
    questions: [
      {
        type: 'multiple_choice',
        facts: [2],
        question: 'Clouds are made of?',
        options: ['Smoke', 'Tiny drops', 'Cotton'],
        answer: 'B',
      },
      { type: 'True/False', facts: [1], prompt: 'The sun makes water evaporate.', answer: 'true' },
      { type: 'true_false', facts: [2], prompt: 'Clouds are made of smoke.', answer: 'False' },
    ],
  };
  const text = JSON.stringify(loose, null, 2);
  await answerBox.fill(text.slice(0, 200));
  await expect(dialog.getByRole('alert')).toContainText('stops in the middle');
  await expect(make).toBeDisabled();

  await answerBox.fill(text);
  await expect(dialog.getByRole('status').filter({ hasText: 'Found 2 facts' })).toContainText(
    '3 questions',
  );
  await make.click();
  await expect(dialog.getByRole('heading', { name: 'Your pack is ready' })).toBeVisible({
    timeout: 30_000,
  });
  await main.locator('.side-item').first().click(); // back to the main page
  await expect(main.locator('.my-packs').getByText('Rain')).toBeVisible();
});

test('a parent PIN locks making packs', async () => {
  await launch();
  // The lock file as the hub writes it (any content: hasPin only checks that it exists).
  writeFileSync(join(home, 'lock.json'), JSON.stringify({ salt: 'x', hash: 'y' }));
  const main = await windowTitled('Game Learning');
  await main.reload();
  await expect(main.getByRole('button', { name: /Make a pack from my notes/ })).toBeDisabled();
});
