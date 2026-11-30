import { expect, test } from '@playwright/test';
import { cannedAnswer, KEPT_PROMPTS, NOTES } from './gemini-fixtures.ts';

// A fresh browser profile: no progress yet. The engine mixes new questions a little; tests fix
// its random so the first fall asks the pack's first question ("The Sun is a star." → True).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as { __demoRandom?: () => number }).__demoRandom = () => 0;
  });
});

test('play, fall into a pit, answer the question, get the reward', async ({ page }) => {
  await page.goto('./?lang=en');
  await expect(page.getByTestId('start')).toContainText('Learn Through Games');
  await page.getByTestId('play').click();
  await expect(page.getByTestId('hearts')).toHaveAttribute('data-hearts', '3');

  // Run right into the first pit.
  await page.keyboard.down('ArrowRight');
  const card = page.getByTestId('question-card');
  await expect(card).toBeVisible({ timeout: 10_000 });
  await page.keyboard.up('ArrowRight');
  await expect(card).toContainText('You fell!');
  await expect(page.getByTestId('hearts')).toHaveAttribute('data-hearts', '2');

  // Answer with the keyboard (1 = True).
  await expect(card).toHaveAttribute('data-kind', 'true-false');
  await page.keyboard.press('1');
  const feedback = page.getByTestId('feedback-card');
  await expect(feedback).toHaveAttribute('data-correct', 'true');
  await expect(feedback).toContainText('+10 XP');
  await expect(feedback).toContainText('+1 heart');

  // Back to the game: the heart came back and the shield is on.
  await page.keyboard.press('Enter');
  await expect(feedback).toBeHidden();
  await expect(page.getByTestId('hearts')).toHaveAttribute('data-hearts', '3');
  await expect(page.getByTestId('shield')).toBeVisible();

  // Progress is kept in localStorage for the next visit.
  const saved = await page.evaluate(() =>
    localStorage.getItem('game-learning:progress:example-solar-system'),
  );
  expect(JSON.parse(saved ?? '{}')).toMatchObject({ xp: 10, streak: 1 });
});

test('a wrong answer shows the memory tip', async ({ page }) => {
  await page.goto('./?lang=en');
  await page.getByTestId('play').click();
  await page.evaluate(() => window.__demo?.game.kill());
  const card = page.getByTestId('question-card');
  await expect(card).toHaveAttribute('data-kind', 'true-false');
  await page.keyboard.press('2'); // False: the Sun is a star, so this is wrong.
  const feedback = page.getByTestId('feedback-card');
  await expect(feedback).toHaveAttribute('data-correct', 'false');
  await expect(feedback.getByTestId('memory-tip')).toContainText('Memory tip');
  await expect(feedback.getByTestId('memory-tip')).toContainText('Sun and Star both start with S');
});

test('Arabic: right-to-left page and the Arabic pack', async ({ page }) => {
  await page.goto('./?lang=ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByTestId('start')).toContainText('تعلّم وأنت تلعب');
  await expect(page.locator('.topbar-pack')).toContainText('عالم الحيوان');
  await page.getByTestId('play').click();
  await page.evaluate(() => window.__demo?.game.kill());
  await expect(page.getByTestId('question-card')).toContainText('سقطتَ');
});

test('own notes: paste notes, the (mocked) AI makes a pack, a death asks one of its questions', async ({
  page,
}) => {
  // No key and no network in CI: Google's API is answered with canned JSON.
  const requests: { url: string; key: string | null }[] = [];
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const request = route.request();
    requests.push({ url: request.url(), key: request.headers()['x-goog-api-key'] ?? null });
    await route.fulfill({ json: cannedAnswer(request.postData() ?? '{}') });
  });

  await page.goto('./?lang=en');
  await page.getByTestId('own-open').click();
  await page.getByTestId('own-mode-key').check();
  const form = page.getByTestId('own-form');
  await expect(form).toContainText('Make your own pack');
  await expect(form).toContainText(
    "Your notes and key go straight from your browser to Google's Gemini API",
  );

  // Without a key: a friendly message, and nothing is sent.
  await page.getByTestId('own-notes').fill(NOTES);
  await page.getByTestId('own-generate').click();
  await expect(page.getByTestId('own-error')).toHaveAttribute('data-code', 'no-key');
  expect(requests).toHaveLength(0);

  await page.getByTestId('own-key').fill('fake-key-for-tests');
  await page.getByTestId('own-generate').click();
  const ready = page.getByTestId('own-ready');
  await expect(ready).toBeVisible();
  await expect(ready).toContainText('The water cycle');
  await expect(ready).toContainText('7 questions');
  expect(requests).toHaveLength(3);
  for (const r of requests) {
    expect(r.key).toBe('fake-key-for-tests');
    expect(r.url).not.toContain('fake-key-for-tests');
  }
  // The key is only in sessionStorage; the pack is saved for next time.
  const stored = await page.evaluate(() => ({
    session: sessionStorage.getItem('game-learning:gemini-key'),
    local: JSON.stringify(localStorage),
  }));
  expect(stored.session).toBe('fake-key-for-tests');
  expect(stored.local).not.toContain('fake-key-for-tests');
  expect(stored.local).toContain('game-learning:demo-own-pack');

  await page.getByTestId('own-play').click();
  await expect(page.getByTestId('hearts')).toHaveAttribute('data-hearts', '3');
  await expect(page.locator('.topbar-pack')).toContainText('The water cycle');
  await page.evaluate(() => window.__demo?.game.kill());
  const card = page.getByTestId('question-card');
  await expect(card).toBeVisible();
  const text = (await card.textContent()) ?? '';
  expect(KEPT_PROMPTS.some((prompt) => text.includes(prompt))).toBe(true);

  // After a reload, the start screen offers the last pack again.
  await page.reload();
  await expect(page.getByTestId('own-last')).toContainText('The water cycle');
});

test('own notes: a bad key gets a clear message (Arabic)', async ({ page }) => {
  await page.route('https://generativelanguage.googleapis.com/**', (route) =>
    route.fulfill({
      status: 400,
      json: {
        error: {
          code: 400,
          message: 'API key not valid. Please pass a valid API key.',
          status: 'INVALID_ARGUMENT',
          details: [{ reason: 'API_KEY_INVALID' }],
        },
      },
    }),
  );
  await page.goto('./?lang=ar');
  await page.getByTestId('own-open').click();
  await page.getByTestId('own-mode-key').check();
  await page.getByTestId('own-sample').click();
  await expect(page.getByTestId('own-notes')).toHaveValue(/دورة الماء/);
  await page.getByTestId('own-key').fill('wrong-key');
  await page.getByTestId('own-generate').click();
  const error = page.getByTestId('own-error');
  await expect(error).toHaveAttribute('data-code', 'bad-key');
  await expect(error).toContainText('لم تقبل Google هذا المفتاح');
  await expect(error).not.toContainText('wrong-key');
});

test('judge mode: the tour shows every moment, then offers to play', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('./?lang=en');
  await page.getByTestId('tour-open').click();
  const caption = page.getByTestId('tour-caption');
  await expect(caption).toContainText('the knight falls', { timeout: 15_000 });
  await expect(caption).toContainText('a short question', { timeout: 20_000 });
  await expect(page.getByTestId('question-card')).toBeVisible();
  await expect(caption).toContainText('A right answer helps you play', { timeout: 20_000 });
  await expect(page.getByTestId('feedback-card')).toHaveAttribute('data-correct', 'true');
  await expect(caption).toContainText('At a bench', { timeout: 20_000 });
  await expect(caption).toContainText('A wrong answer shows why', { timeout: 30_000 });
  await expect(page.getByTestId('feedback-card')).toHaveAttribute('data-correct', 'false');
  await expect(caption).toContainText('A new area', { timeout: 20_000 });
  await expect(page.getByTestId('tour-end')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('tour-end').getByRole('button', { name: 'Play it yourself' }).click();
  await expect(page.getByTestId('tour-end')).toBeHidden();
  await expect(page.getByTestId('hud')).toBeVisible();
});

test('judge mode from a link (?tour=1), in Arabic, and it can be stopped', async ({ page }) => {
  await page.goto('./?lang=ar&tour=1');
  const caption = page.getByTestId('tour-caption');
  await expect(caption).toContainText('الفارس يسقط', { timeout: 15_000 });
  await caption.getByRole('button', { name: 'أوقف الجولة' }).click();
  await expect(caption).toBeHidden();
});

test('"I\'m sure": S before answering doubles the reward', async ({ page }) => {
  await page.goto('./?lang=en');
  await page.getByTestId('play').click();
  await page.keyboard.down('ArrowRight');
  const card = page.getByTestId('question-card');
  await expect(card).toBeVisible({ timeout: 10_000 });
  await page.keyboard.up('ArrowRight');
  await page.keyboard.press('s');
  await expect(card.getByTestId('sure')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('1'); // True: right (the engine's random is fixed in tests)
  const feedback = page.getByTestId('feedback-card');
  await expect(feedback.getByTestId('sure-note')).toContainText('Sure and right');
  await expect(feedback).toContainText('+20 XP');
});

test('own notes with your own AI: copy the prompt, paste the answer, play it (no key, nothing sent)', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const sent: string[] = [];
  await page.route('https://generativelanguage.googleapis.com/**', (route) => {
    sent.push(route.request().url());
    return route.abort();
  });
  await page.goto('./?lang=en');
  await page.getByTestId('own-open').click();
  // "Your own AI" is the default: no key field.
  await expect(page.getByTestId('own-mode-own-ai')).toBeChecked();
  await expect(page.getByTestId('own-key')).toHaveCount(0);

  await page.getByTestId('own-notes').fill(NOTES);
  await page.getByTestId('own-copy').click();
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  expect(prompt).toContain('Answer with ONLY the JSON');
  expect(prompt).toContain(NOTES.split(' ').slice(0, 4).join(' '));

  // Not an answer: it says what to do.
  await page.getByTestId('own-answer').fill('I cannot help with that.');
  await expect(page.getByTestId('own-answer-problem')).toContainText('whole answer');
  await expect(page.getByTestId('own-play-answer')).toBeDisabled();

  const answer = {
    title: 'Rain',
    facts: [
      { lesson: 1, text: 'The sun warms the water and it evaporates.' },
      { lesson: 1, text: 'Clouds are tiny drops of water.' },
    ],
    lessons: [{ title: 'Rain', sections: [{ kind: 'explain', body: 'The sun…', facts: [1, 2] }] }],
    questions: [
      { type: 'true-false', facts: [1], prompt: 'The sun makes water evaporate.', answer: true },
      { type: 'true-false', facts: [2], prompt: 'Clouds are made of smoke.', answer: false },
      { type: 'true-false', facts: [2], prompt: 'Clouds are tiny drops of water.', answer: true },
    ],
  };
  await page.getByTestId('own-answer').fill(`Sure!\n\`\`\`json\n${JSON.stringify(answer)}\n\`\`\``);
  await expect(page.getByTestId('own-found')).toContainText(
    'Found 2 facts, 1 lesson(s) and 3 questions',
  );
  await page.getByTestId('own-play-answer').click();

  await expect(page.locator('.topbar-pack')).toContainText('Rain');
  await page.evaluate(() => window.__demo?.game.kill());
  const card = page.getByTestId('question-card');
  await expect(card).toBeVisible();
  const text = (await card.textContent()) ?? '';
  expect(answer.questions.some((q) => text.includes(q.prompt))).toBe(true);
  expect(sent).toHaveLength(0);
});

test('live voice: asks first, then shows the free-minutes answer in the caption', async ({
  page,
}) => {
  // No network in CI: the free-minutes server says today's minutes are used up.
  await page.route('**/token', (route) =>
    route.fulfill({
      status: 429,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ error: 'Today’s free minutes are used up for everyone.' }),
    }),
  );
  await page.goto('./?lang=en');
  await page.getByTestId('play').click();
  await page.getByTestId('live-on').click();
  if (process.env.SCREENSHOTS)
    await page.screenshot({ path: 'screenshots/29-live-consent-en.png' });
  const consent = page.getByTestId('live-consent');
  await expect(consent).toContainText('Google');
  await page.getByTestId('live-agree').click();
  await expect(consent).toBeHidden();
  await expect(page.getByTestId('live-talk')).toBeVisible();
  await expect(page.getByTestId('live-caption')).toContainText('free minutes are used up');
  if (process.env.SCREENSHOTS) await page.screenshot({ path: 'screenshots/30-live-voice-en.png' });
  expect(await page.evaluate(() => localStorage.getItem('game-learning:demo-live-agreed'))).toBe(
    '1',
  );
});

test('own AI: notes as JSON, an answer in the notes box, a loose answer, a cut-off answer', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('./?lang=en');
  await page.getByTestId('own-open').click();
  const copy = page.getByTestId('own-copy');

  // Nothing yet: the button says why it waits.
  await expect(copy).toBeDisabled();
  await expect(page.getByTestId('own-need-notes')).toBeVisible();

  // Notes written as JSON (few spaces) still copy.
  const jsonNotes = JSON.stringify({
    topic: 'Volcanoes',
    facts: [
      'A volcano is an opening in the ground where hot melted rock comes out.',
      'Melted rock under the ground is called magma; above the ground it is called lava.',
    ],
  });
  await page.getByTestId('own-notes').fill(jsonNotes);
  await copy.click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('magma');

  // Long notes are kept (about 3000 words), not cut at 3000 characters.
  const long = 'The sun warms the sea and the water rises. '.repeat(120);
  await page.getByTestId('own-notes').fill(long);
  await expect(page.getByTestId('own-notes')).toHaveValue(long);
  await expect(page.getByTestId('own-notes-cut')).toHaveCount(0);

  // The AI's answer pasted into the notes box by mistake: offered as the answer.
  const loose = {
    title: 'Volcanoes',
    facts: ['A volcano lets hot melted rock out.', 'Magma is melted rock under the ground.'],
    questions: [
      {
        type: 'multiple_choice',
        facts: [2],
        question: 'Melted rock under the ground is?',
        options: ['Lava', 'Magma', 'Ash'],
        answer: 'B',
      },
      {
        type: 'True/False',
        facts: [1],
        prompt: 'A volcano lets hot melted rock out.',
        answer: 'true',
      },
      { type: 'true_false', facts: [2], prompt: 'Magma is frozen water.', answer: 'False' },
    ],
  };
  await page.getByTestId('own-notes').fill(`Here it is:\n${JSON.stringify(loose)}`);
  await page.getByTestId('own-use-answer').click();
  await expect(page.getByTestId('own-notes')).toHaveValue('');
  await expect(page.getByTestId('own-found')).toContainText(
    'Found 2 facts, 1 lesson(s) and 3 questions',
  );

  // Cut off in the middle: a clear message, not "not the answer".
  await page.getByTestId('own-answer').fill(JSON.stringify(loose).slice(0, 120));
  await expect(page.getByTestId('own-answer-problem')).toContainText('stops in the middle');

  // The loose answer plays.
  await page.getByTestId('own-answer').fill(JSON.stringify(loose));
  await page.getByTestId('own-play-answer').click();
  await expect(page.locator('.topbar-pack')).toContainText('Volcanoes');
});
