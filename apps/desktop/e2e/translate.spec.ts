import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  type ElectronApplication,
  _electron as electron,
  expect,
  type Page,
  test,
} from '@playwright/test';

/**
 * "Translate a pack" in the real app: copy the prompt, "translate" it the way an AI chat would
 * (here: a fake that tags every text value), paste the answer back, make the pack.
 * Screenshots go to test-results/translate/.
 */
const appDir = resolve(import.meta.dirname, '..');
const examplePack = resolve(appDir, '../../content/examples/solar-system');
const shots = join(appDir, 'test-results', 'translate');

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

async function launch(settings: Record<string, unknown> = {}) {
  home = mkdtempSync(join(tmpdir(), 'gl-e2e-translate-'));
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({ preset: 'gentle', packDir: examplePack, ...settings }),
  );
  const { GL_PACK: _ignored, ...env } = process.env;
  app = await electron.launch({
    args: [appDir, `--user-data-dir=${join(home, 'electron')}`],
    env: { ...env, GAME_LEARNING_HOME: home },
  });
}

/** What a chat would answer: the same JSON with every text value translated (tagged here). */
function fakeAnswer(prompt: string): string {
  const json = JSON.parse(prompt.slice(prompt.indexOf('\n{') + 1));
  const tr = (v: unknown): unknown =>
    typeof v === 'string'
      ? `ترجمة ${v}`
      : Array.isArray(v)
        ? v.map(tr)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tr(x)]))
          : v;
  return `Sure! Here it is:\n\`\`\`json\n${JSON.stringify(tr(json), null, 2)}\n\`\`\``;
}

test.beforeAll(() => mkdirSync(shots, { recursive: true }));

test.afterEach(async () => {
  if (!app) return;
  const proc = app.process();
  if (proc.exitCode !== null) return;
  const closed = app.close().then(
    () => true,
    () => true,
  );
  const timedOut = new Promise<false>((r) => setTimeout(() => r(false), 10_000));
  if (!(await Promise.race([closed, timedOut]))) proc.kill();
});

test('translate the studied pack into Arabic with your own AI, and find it in My packs', async () => {
  await launch();
  const main = await windowTitled('Game Learning');
  await main.getByRole('button', { name: /Translate a pack/ }).click();

  const dialog = await windowTitled('Game Learning: Make a pack');
  await expect(dialog.getByRole('heading', { name: 'Translate a pack' })).toBeVisible();
  const select = dialog.getByLabel('Which pack?');
  await expect(select.locator('option:checked')).toHaveText(
    'Example: The Solar System (studying now)',
  );
  await expect(dialog.getByText(/English → Arabic · \d+ questions/)).toBeVisible();
  // A small pack fits in one prompt: no "parts" note.
  await expect(dialog.getByText(/goes in \d+ parts/)).toHaveCount(0);
  const make = dialog.getByRole('button', { name: 'Make the translated pack' });
  await expect(make).toBeDisabled();

  // The prompt goes to the clipboard; it holds the words, never the right answers.
  await dialog.getByRole('button', { name: 'Copy part 1' }).click();
  await expect(dialog.getByText(/Copied!/)).toBeVisible();
  const prompt = await app.evaluate(({ clipboard }) => clipboard.readText());
  expect(prompt).toContain('from English into Arabic');
  expect(prompt).not.toContain('answerIndex');

  // A broken answer is explained; the real one is checked as it is pasted.
  const box = dialog.getByRole('textbox');
  await box.fill('Sorry, I cannot help with that.');
  await expect(dialog.getByRole('alert')).toContainText('does not look like the translation');
  await box.fill(fakeAnswer(prompt));
  await expect(dialog.getByText(/All good: \d+ questions translated/)).toBeVisible();
  await dialog.screenshot({ path: join(shots, 'translate-en.png'), fullPage: true });
  await make.click();

  await expect(
    dialog.getByRole('heading', { name: /Made "ترجمة Example: The Solar System"/ }),
  ).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Study it now' })).toBeVisible();
  await dialog.screenshot({ path: join(shots, 'translated-en.png') });

  // The new pack is in <config>/packs, in Arabic, with the right answers of the original.
  const [folder] = readdirSync(join(home, 'packs'));
  expect(folder).toBe('example-solar-system-ar');
  const dir = join(home, 'packs', folder as string);
  const manifest = JSON.parse(readFileSync(join(dir, 'pack.json'), 'utf8'));
  expect(manifest.language).toBe('ar');
  const original = JSON.parse(readFileSync(join(examplePack, 'questions.json'), 'utf8'));
  const translated = JSON.parse(readFileSync(join(dir, 'questions.json'), 'utf8'));
  expect(translated.map((q: { id: string }) => q.id)).toEqual(
    original.map((q: { id: string }) => q.id),
  );
  expect(translated[0].answerIndex).toBe(original[0].answerIndex);

  // And it is listed in My packs in the main window.
  await main.locator('.side-item').first().click(); // back to the main page
  await expect(
    main.locator('.my-packs').getByText('ترجمة Example: The Solar System'),
  ).toBeVisible();
});

test('in Arabic the translate view is right to left', async () => {
  await launch({ uiLanguage: 'ar' });
  const main = await windowTitled('Game Learning');
  await main.getByRole('button', { name: /ترجم حزمة/ }).click();
  const dialog = await windowTitled('Game Learning: Make a pack');
  await expect(dialog.getByRole('heading', { name: 'ترجمة حزمة' })).toBeVisible();
  await expect(dialog.locator('main.make-pack')).toHaveAttribute('dir', 'rtl');
  await dialog.screenshot({ path: join(shots, 'translate-ar.png'), fullPage: true });
  // Back to "Make a pack" in the same window.
  await dialog.getByRole('button', { name: /اصنع حزمة من ملاحظاتي بدلاً/ }).click();
  await expect(dialog.getByRole('heading', { name: 'اصنع حزمة من ملاحظاتي' })).toBeVisible();
});
