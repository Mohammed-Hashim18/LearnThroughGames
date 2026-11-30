import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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

const appDir = resolve(import.meta.dirname, '..');
const examplePack = resolve(appDir, '../../content/examples/solar-system');

let app: ElectronApplication;
let home: string;

/** The window with this exact title (the app has several: main window, overlay, settings). */
async function windowTitled(title: string): Promise<Page> {
  for (let i = 0; i < 100; i++) {
    for (const page of app.windows()) {
      if ((await page.title().catch(() => '')) === title) return page;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no window titled "${title}"`);
}

/** Starts the app with a fresh config folder: its own settings, progress, discovery file, lock. */
async function launch(settings: Record<string, unknown> = {}, env: Record<string, string> = {}) {
  home = mkdtempSync(join(tmpdir(), 'gl-e2e-'));
  writeFileSync(
    join(home, 'settings.json'),
    // No random "why" steps unless a test asks for them (they would change what comes next).
    JSON.stringify({ preset: 'gentle', xpBadge: 'always', whyChance: 0, ...settings }),
  );
  app = await electron.launch({
    args: [appDir, `--user-data-dir=${join(home, 'electron')}`],
    env: { ...process.env, GAME_LEARNING_HOME: home, GL_PACK: examplePack, ...env },
  });
}

/** A fake game, like the simulator: the hub's port and token come from the discovery file. */
async function connectGame(capabilities: Record<string, unknown>): Promise<WebSocket> {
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
      capabilities,
    }),
  );
  return game;
}

const died = (id: string) =>
  JSON.stringify({ type: 'event', id, name: 'player.died', at: new Date().toISOString() });

// Tests tagged @own-settings start the app themselves, with their own settings.
test.beforeEach(async ({ browserName: _ }, info) => {
  if (!info.tags.includes('@own-settings')) await launch();
});

test.afterEach(() => stopApp(app));

test('the main window opens with the pack and no game', async () => {
  const main = await windowTitled('Game Learning');
  await expect(main.getByText('Example: The Solar System')).toBeVisible();
  await expect(main.getByText(/No game yet/)).toBeVisible();
});

test('the learning check: 5 questions, a score, then the change after a second check', async () => {
  const main = await windowTitled('Game Learning');
  const check = main.getByTestId('learning-check');
  await expect(check).toContainText('Learning check');
  for (let round = 0; round < 2; round++) {
    await check.getByTestId('check-start').click();
    for (let n = 0; n < 5; n++) {
      const question = check.getByTestId('check-question');
      await expect(question).toContainText(`Question ${n + 1} of 5`);
      // First check: "I don't know" every time; second: the first choice.
      if (round === 0) await question.getByRole('button', { name: "I don't know" }).click();
      else await question.locator('.check-choices button').first().click();
    }
    await expect(check.getByTestId('check-result')).toContainText('of 5 right');
  }
  await expect(check.getByTestId('check-result')).toContainText('First time 0/5');
  // Saved in this player's folder (the test's home).
  const saved = JSON.parse(
    readFileSync(join(home, 'checks', 'example-solar-system.json'), 'utf8'),
  ) as { questionIds: string[]; results: unknown[] };
  expect(saved.questionIds).toHaveLength(5);
  expect(saved.results).toHaveLength(2);
});

test('live voice asks for agreement before it turns on, and saves it', async () => {
  const main = await windowTitled('Game Learning');
  await main.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = await windowTitled('Game Learning: Settings');
  const choose = settings.locator('#field-liveVoice');
  await expect(choose).toHaveValue('off');
  // The agreement field is never shown as a checkbox.
  await expect(settings.locator('#field-liveVoiceAgreed')).toHaveCount(0);
  await choose.selectOption('own-key');
  const dialog = settings.getByRole('dialog');
  await expect(dialog).toContainText('What is sent');
  // "Not now" leaves it off.
  await dialog.getByRole('button', { name: 'Not now' }).click();
  await expect(choose).toHaveValue('off');
  await choose.selectOption('own-key');
  await settings
    .getByRole('dialog')
    .getByRole('button', { name: /I agree/ })
    .click();
  await expect(choose).toHaveValue('own-key');
  // The key rows show where a key would come from, never the key.
  await expect(settings.getByText('Gemini key · none yet')).toBeVisible();
  await settings.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(() => JSON.parse(readFileSync(join(home, 'settings.json'), 'utf8')), { timeout: 10_000 })
    .toMatchObject({ liveVoice: 'own-key', liveVoiceAgreed: true });
});

test('the main window shows how to connect another game (Luanti), with a token that stays', async () => {
  const main = await windowTitled('Game Learning');
  await main.getByText('Connect another game (Luanti)').click();
  const discovery = JSON.parse(readFileSync(join(home, 'hub.json'), 'utf8')) as {
    port: number;
    token: string;
  };
  await expect(main.getByText(`/gl_connect ${discovery.port} ${discovery.token}`)).toBeVisible();
  expect(readFileSync(join(home, 'hub-token'), 'utf8')).toBe(discovery.token);
});

test('the settings window opens from the main window', async () => {
  const main = await windowTitled('Game Learning');
  await main.getByRole('button', { name: /^Settings/ }).click();
  const settings = await windowTitled('Game Learning: Settings');
  await expect(settings.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await expect(settings.getByText('Daily goal (questions, 0 = none)')).toBeVisible();
});

test('saving a setting applies it without restarting the app (#97)', async () => {
  const main = await windowTitled('Game Learning');
  await main.getByRole('button', { name: /^Settings/ }).click();
  const settings = await windowTitled('Game Learning: Settings');
  await settings.getByLabel('Daily goal (questions, 0 = none)').fill('5');
  await settings.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(() => JSON.parse(readFileSync(join(home, 'settings.json'), 'utf8')).dailyGoal)
    .toBe(5);
  await new Promise((r) => setTimeout(r, 1500));
  // A restart would end this process (app.exit) and start a new one.
  expect(app.process().exitCode).toBeNull();
  await main.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(main.locator('.goal-tile').getByText('0/5')).toBeVisible();
});

test('the overlay badge shows the connected game, and a dash when none (#13)', async () => {
  const overlay = await windowTitled('Game Learning overlay');
  const badge = overlay.locator('.hud-game');
  await expect(badge).toHaveText('—');
  await expect(badge).toHaveAttribute('aria-label', 'No game connected');
  // The English example pack: the badge is in English before any question (it was Arabic).
  await expect(overlay.locator('.hud')).toContainText('XP');
  const game = await connectGame({ events: ['player.died'], effects: [] });
  await expect(badge).toHaveText('Test Game');
  await expect(badge).toHaveAttribute('aria-label', 'Game: Test Game');
  game.close();
  await expect(badge).toHaveText('—');
});

test('a game dies, the overlay asks, and the answer is graded', async () => {
  const main = await windowTitled('Game Learning');
  const overlay = await windowTitled('Game Learning overlay');
  // A fake game, like the simulator: the hub's port and token come from the discovery file.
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
  // Answer whatever kind came (the pack has all five): type, or pick options until done.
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
  game.close();
});

test('a wrong answer shows the memory tip on the card and the companion says it', {
  tag: '@own-settings',
}, async () => {
  // A one-question pack from the Arabic example: its first multiple-choice question with a tip.
  const arabicPack = resolve(appDir, '../../content/examples/arabic-animals');
  const question = (
    JSON.parse(readFileSync(join(arabicPack, 'questions.json'), 'utf8')) as {
      type: string;
      tip?: string;
      answerIndex?: number;
    }[]
  ).find((q) => q.type === 'multiple-choice' && q.tip);
  if (!question?.tip) throw new Error('the Arabic example pack has no tips');
  const pack = mkdtempSync(join(tmpdir(), 'gl-e2e-pack-'));
  writeFileSync(join(pack, 'pack.json'), readFileSync(join(arabicPack, 'pack.json')));
  writeFileSync(join(pack, 'questions.json'), JSON.stringify([question]));
  await launch({ questionScreen: 'overlay' }, { GL_PACK: pack });

  const overlay = await windowTitled('Game Learning overlay');
  const game = await connectGame({ events: ['player.died'], effects: [] });
  await expect(overlay.locator('.companion')).toBeVisible();
  game.send(died('tip1'));
  await expect(overlay.locator('.card .prompt')).toBeVisible();
  const wrong = question.answerIndex === 0 ? 1 : 0;
  await overlay.locator('.card .choice:not(.submit)').nth(wrong).click();

  const tip = overlay.locator('[data-testid="memory-tip"]');
  await expect(tip).toContainText(question.tip);
  await expect(tip).toContainText('فكرة تساعدك على التذكّر');
  // The comforting line first, then the companion says the tip.
  const bubble = overlay.locator('.companion-bubble');
  await expect(bubble).toContainText(question.tip, { timeout: 6_000 });
  await expect(overlay.locator('.companion.mood-talking')).toBeVisible();
  await overlay.screenshot({ path: join(appDir, 'test-results', 'memory-tip-ar.png') });
  game.close();
});

test('a right answer leads to "Why is that?", and the right reason earns a bonus', {
  tag: '@own-settings',
}, async () => {
  await launch({ questionScreen: 'overlay', whyChance: 100, cooldownSeconds: 0 });
  const overlay = await windowTitled('Game Learning overlay');
  const game = await connectGame({ events: ['player.died'], effects: [] });
  type Q = {
    type: string;
    prompt: string;
    answer?: boolean;
    choices?: string[];
    answerIndex?: number;
    explanation: string;
    why?: { reason: string };
  };
  const questions = JSON.parse(readFileSync(join(examplePack, 'questions.json'), 'utf8')) as Q[];
  const card = overlay.locator('.card');
  // The example pack's first question has its own "why" (others get one only when their
  // explanation gives a real reason). Skip the others with "Later".
  let asked: Q | undefined;
  for (let n = 0; !asked; n++) {
    expect(n).toBeLessThan(30);
    game.send(died(`d${n}`));
    await expect(card.locator('.prompt')).toBeVisible();
    const prompt = (await card.locator('.prompt').textContent()) ?? '';
    const q = questions.find((x) => x.prompt === prompt);
    if (q?.why && (q.type === 'multiple-choice' || q.type === 'true-false')) {
      asked = q;
      break;
    }
    await card.getByRole('button', { name: 'Later' }).click();
    await expect(card).toHaveCount(0);
  }
  const right =
    asked.type === 'true-false'
      ? asked.answer
        ? 'True'
        : 'False'
      : (asked.choices?.[asked.answerIndex ?? 0] ?? '');
  await card.locator('.choice', { hasText: right }).first().click();
  await expect(card.locator('.verdict')).toContainText('Well done');

  // A moment later, the second step: the same card, asking for the reason.
  const why = overlay.locator('.card.why');
  await expect(why).toBeVisible({ timeout: 8_000 });
  await expect(why.locator('.reason')).toContainText('Why is that?');
  await expect(why.locator('.prompt')).toContainText(asked.prompt);
  await expect(why.locator('.choice')).toHaveCount(3);
  await overlay.screenshot({ path: join(appDir, 'test-results', 'why-step.png') });

  const reason = asked.why?.reason ?? asked.explanation.replace(/^[^.!?]{1,14}!\s+/, '');
  await why.locator('.choice', { hasText: reason }).first().click();
  await expect(card.locator('.verdict')).toContainText('You really get it!');
  await expect(card.locator('.rewards')).toContainText('+5 XP');
  await overlay.screenshot({ path: join(appDir, 'test-results', 'why-right.png') });
  game.close();
});

test('accessibility settings apply: text size and the readable font', {
  tag: '@own-settings',
}, async () => {
  await launch({ textScale: 1.5, readableFont: true });
  const main = await windowTitled('Game Learning');
  await expect(main.getByText('Example: The Solar System')).toBeVisible();
  const font = await main.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(font).toContain('Atkinson Hyperlegible');
  const zoom = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((w) => w.getTitle() === 'Game Learning')
      ?.webContents.getZoomFactor(),
  );
  expect(zoom).toBe(1.5);
});

test('the companion drops in when a save loads and changes into the game costume', async () => {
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
      integration: { id: 'hollow-knight', name: 'Hollow Knight mod', version: '0' },
      game: { id: 'hollow-knight', name: 'Hollow Knight' },
      capabilities: { events: ['play.started', 'play.stopped'], effects: [] },
    }),
  );
  // At the title screen: no companion yet.
  await overlay.waitForTimeout(500);
  await expect(overlay.locator('.companion')).toHaveCount(0);
  game.send(
    JSON.stringify({ type: 'event', id: 'p1', name: 'play.started', at: new Date().toISOString() }),
  );
  await expect(overlay.locator('.companion')).toBeVisible();
  await expect(overlay.locator('.companion[data-costume="hollow-knight"]')).toBeVisible({
    timeout: 6_000,
  });
  await expect(overlay.locator('.companion-bubble')).toBeVisible();
  game.close();
});

test('the overlay hides its companion while the game draws its own (#93)', async () => {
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
      integration: { id: 'hollow-knight', name: 'Hollow Knight mod', version: '0' },
      game: { id: 'hollow-knight', name: 'Hollow Knight' },
      capabilities: {
        events: ['play.started', 'play.stopped'],
        effects: [],
        surface: { kind: 'in-game', input: ['keyboard'] },
        companion: true,
      },
    }),
  );
  game.send(
    JSON.stringify({ type: 'event', id: 'p1', name: 'play.started', at: new Date().toISOString() }),
  );
  // Long enough for the overlay's drop-in to have shown it.
  await overlay.waitForTimeout(1_500);
  await expect(overlay.locator('.companion')).toHaveCount(0);
  game.close();
});

test('the companion tells a fact in its bubble when the overlay shows facts', {
  tag: '@own-settings',
}, async () => {
  await launch({ questionScreen: 'overlay' });
  const overlay = await windowTitled('Game Learning overlay');
  const discovery = JSON.parse(readFileSync(join(home, 'hub.json'), 'utf8')) as {
    port: number;
    token: string;
  };
  const facts = (
    JSON.parse(readFileSync(join(examplePack, 'facts.json'), 'utf8')) as { statement: string }[]
  ).map((f) => f.statement);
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
      capabilities: { events: ['play.started', 'play.stopped', 'loading.started'], effects: [] },
    }),
  );
  game.send(
    JSON.stringify({ type: 'event', id: 'p1', name: 'play.started', at: new Date().toISOString() }),
  );
  await expect(overlay.locator('.companion')).toBeVisible();
  // The save loads: a fact from the pack. The companion tells it (no plain banner).
  game.send(
    JSON.stringify({
      type: 'event',
      id: 'l1',
      name: 'loading.started',
      at: new Date().toISOString(),
    }),
  );
  const bubble = overlay.locator('.companion-bubble');
  await expect(bubble.locator('.companion-intro')).toHaveText('Did you know?');
  await expect(overlay.locator('.companion.mood-talking')).toBeVisible();
  const said = (await bubble.textContent()) ?? '';
  expect(facts.some((fact) => said.includes(fact))).toBe(true);
  await expect(overlay.locator('.fact')).toHaveCount(0);
  // Still there after the entrance (the greeting waits for the fact).
  await overlay.waitForTimeout(2_000);
  await expect(bubble.locator('.companion-intro')).toBeVisible();
  await overlay.screenshot({ path: join(appDir, 'test-results', 'companion-fact.png') });
  game.close();
});

test('voice answers: what was heard is sent and graded; nothing is sent when unclear', {
  tag: '@own-settings',
}, async () => {
  // GL_VOICE_TEST: the test says the words (no microphone, no model download).
  await launch(
    { questionScreen: 'overlay', voiceAnswers: true, cooldownSeconds: 0 },
    { GL_VOICE_TEST: '1' },
  );
  const overlay = await windowTitled('Game Learning overlay');
  const game = await connectGame({ events: ['player.died'], effects: [] });
  const card = overlay.locator('.card');
  // The pack has all five kinds; voice works for three. Skip the others (they say so).
  for (let n = 0; ; n++) {
    expect(n).toBeLessThan(30);
    game.send(died(`d${n}`));
    await expect(card.locator('.prompt')).toBeVisible();
    if (await card.locator('.mic').count()) break;
    await expect(card.getByText(/Voice answers work for/)).toBeVisible();
    await card.getByRole('button', { name: 'Later' }).click();
    await expect(card).toHaveCount(0);
  }

  // Silence or noise: nothing is sent, the question stays.
  await overlay.evaluate(() => window.glVoiceTest?.say('[BLANK_AUDIO]'));
  await card.locator('.mic').click();
  await expect(overlay.locator('.voice-badge')).toContainText("Didn't catch that");
  await expect(card.locator('.prompt')).toBeVisible();
  await expect(card.locator('.verdict')).toHaveCount(0);

  // Say an answer: the first choice's words ("True" on a true/false card), or a typed answer.
  const typed = (await card.locator('.typed-input').count()) > 0;
  const said = typed
    ? 'The answer is Jupiter.'
    : await card
        .locator('.choice')
        .first()
        .evaluate((button) => button.lastChild?.textContent ?? '');
  await overlay.evaluate((words) => window.glVoiceTest?.say(words), said);
  await card.locator('.mic').click();
  await expect(card.locator('.verdict')).toBeVisible();
  await expect(overlay.locator('.voice-badge')).toContainText('Heard');
  game.close();
});

test('live voice cannot be reached: answers by voice still work, heard on this PC', {
  tag: '@own-settings',
}, async () => {
  // The free-minutes server is unreachable; voice answers are off in the settings.
  await launch(
    {
      questionScreen: 'overlay',
      cooldownSeconds: 0,
      liveVoice: 'hosted',
      liveVoiceAgreed: true,
      liveVoiceServer: 'https://127.0.0.1:9',
    },
    { GL_VOICE_TEST: '1' },
  );
  const overlay = await windowTitled('Game Learning overlay');
  const game = await connectGame({ events: ['player.died'], effects: [] });
  const card = overlay.locator('.card');
  for (let n = 0; ; n++) {
    expect(n).toBeLessThan(30);
    game.send(died(`f${n}`));
    await expect(card.locator('.prompt')).toBeVisible();
    if ((await card.locator('.choice').count()) > 0) break;
    await card.getByRole('button', { name: 'Later' }).click();
    await expect(card).toHaveCount(0);
  }
  await expect(overlay.locator('.live-caption')).toContainText('Answer by voice on this PC', {
    timeout: 15_000,
  });
  await expect(card.locator('.mic')).toBeVisible();
  const said = await card
    .locator('.choice')
    .first()
    .evaluate((button) => button.lastChild?.textContent ?? '');
  await overlay.evaluate((words) => window.glVoiceTest?.say(words), said);
  await card.locator('.mic').click();
  await expect(card.locator('.verdict')).toBeVisible();
  await expect(overlay.locator('.voice-badge')).toContainText('Heard');
  game.close();
});

test('voice answers in game mode: the hotkey answers the question the game shows', {
  tag: '@own-settings',
}, async () => {
  await launch({ voiceAnswers: true, cooldownSeconds: 0 }, { GL_VOICE_TEST: '1' });
  const overlay = await windowTitled('Game Learning overlay');
  const game = await connectGame({
    events: ['player.died'],
    effects: [],
    surface: { kind: 'in-game', input: ['keyboard'], questionKinds: ['true-false'] },
  });
  const received: { type: string }[] = [];
  game.on('message', (raw) => received.push(JSON.parse(String(raw))));
  const hotkeyOn = () =>
    app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('CommandOrControl+Shift+V'));

  // No question: the hotkey stays free for other programs.
  await overlay.waitForTimeout(500);
  expect(await hotkeyOn()).toBe(false);
  game.send(died('g1'));
  await expect.poll(() => received.some((m) => m.type === 'challenge')).toBe(true);
  // The game draws the question; the overlay only listens.
  await expect(overlay.locator('.card')).toHaveCount(0);
  await expect.poll(hotkeyOn).toBe(true);

  await overlay.evaluate(() => window.glVoiceTest?.say('Yes, that is true.'));
  // What the shortcut does when pressed.
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((w) => w.getTitle() === 'Game Learning overlay')
      ?.webContents.send('gl:voice-hotkey'),
  );
  await expect.poll(() => received.some((m) => m.type === 'feedback')).toBe(true);
  await expect(overlay.locator('.voice-badge')).toContainText('Heard');
  await expect.poll(hotkeyOn).toBe(false);
  game.close();
});

test('a right answer after a death brings full soul, and the card says so', {
  tag: '@own-settings',
}, async () => {
  await launch({ cooldownSeconds: 0, questionScreen: 'overlay' });
  const overlay = await windowTitled('Game Learning overlay');
  const game = await connectGame({
    events: ['player.died'],
    effects: ['currency.grant', 'hollow-knight:soul.grant', 'hollow-knight:lifeblood'],
  });
  // The fake game applies every reward it is sent, like the mod after the respawn.
  const applied: { name: string; params: Record<string, unknown> }[] = [];
  game.on('message', (raw) => {
    const m = JSON.parse(String(raw)) as {
      type: string;
      id: string;
      name: string;
      params: Record<string, unknown>;
    };
    if (m.type !== 'effect') return;
    applied.push({ name: m.name, params: m.params });
    game.send(JSON.stringify({ type: 'effect.result', effectId: m.id, status: 'applied' }));
  });
  const card = overlay.locator('.card');
  const verdict = card.locator('.verdict');
  // The pack has every kind of question; answer until one is right (the first choice, or Jupiter).
  for (let n = 0; ; n++) {
    expect(n).toBeLessThan(40);
    game.send(died(`soul${n}`));
    await expect(card.locator('.prompt')).toBeVisible();
    for (let step = 0; step < 8 && !(await verdict.count()); step++) {
      if (await card.locator('.typed-input').count()) {
        await card.locator('.typed-input').fill('Jupiter');
        await card.locator('.submit').click();
      } else {
        await card.locator('.choice:not(.submit)').first().click();
      }
      await overlay.waitForTimeout(150);
    }
    await expect(verdict).toBeVisible();
    if (applied.length > 0) break;
    await card.getByRole('button', { name: 'Continue' }).click();
    await expect(card).toHaveCount(0);
  }
  await expect(card.locator('.reward-line')).toHaveText('Back on your feet with full soul!');
  expect(applied).toContainEqual({ name: 'hollow-knight:soul.grant', params: { amount: 99 } });
  expect(applied).toContainEqual({ name: 'currency.grant', params: { amount: 25 } });
  game.close();
});
