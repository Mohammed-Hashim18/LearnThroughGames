import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type Browser, chromium, expect, type Page, test } from '@playwright/test';
import WebSocket from 'ws';

/**
 * The packaged app (what players install), not the build folder: code from app.asar, packs and
 * voice files from resources/, Electron fuses on. Build it first:
 *
 *   pnpm build && pnpm --filter @game-learning/desktop dist
 *   GL_E2E_PACKAGED=1 npx playwright test packaged      (in apps/desktop)
 *
 * The fuses turn off the Node inspector, so Playwright's electron.launch cannot drive this app;
 * the tests start the .exe themselves and connect to its windows over the Chrome DevTools
 * protocol. GL_E2E_EXE=<path> tests another build (default: dist/win-unpacked).
 */
test.skip(process.env.GL_E2E_PACKAGED !== '1', 'set GL_E2E_PACKAGED=1 to test the packaged app');

const appDir = resolve(import.meta.dirname, '..');
const exe = process.env.GL_E2E_EXE ?? join(appDir, 'dist', 'win-unpacked', 'Game Learning.exe');
const resources = join(exe, '..', 'resources');
const shots = join(appDir, 'test-results', 'packaged');

interface Running {
  home: string;
  child: ChildProcess;
  browser: Browser;
}
let running: Running | undefined;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until<T>(
  what: string,
  get: () => T | undefined | Promise<T | undefined>,
  ms = 20_000,
) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await get();
    if (value !== undefined) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(200);
  }
}

const readJson = <T>(file: string): T | undefined => {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return undefined;
  }
};

const hubOf = (home: string) =>
  readJson<{ port: number; token: string; pid: number }>(join(home, 'hub.json'));

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Connects to the app's windows (Chromium writes the debugging port into the profile folder). */
async function attach(home: string): Promise<Browser> {
  const portFile = join(home, 'electron', 'DevToolsActivePort');
  const port = await until(
    'the debugging port',
    () => readFileSync(portFile, 'utf8').split('\n')[0] || undefined,
  ).catch(() => undefined);
  if (!port) throw new Error('the app did not open its debugging port');
  return chromium.connectOverCDP(`http://127.0.0.1:${port}`);
}

/** Starts the packaged app with a fresh config folder (never the player's own). */
async function launch(
  settings: Record<string, unknown> = {},
  env: Record<string, string> = {},
  args: string[] = [],
) {
  const home = mkdtempSync(join(tmpdir(), 'gl-packaged-'));
  writeFileSync(join(home, 'settings.json'), JSON.stringify({ preset: 'gentle', ...settings }));
  const child = spawn(
    exe,
    [`--user-data-dir=${join(home, 'electron')}`, '--remote-debugging-port=0', ...args],
    { env: { ...process.env, GAME_LEARNING_HOME: home, ...env }, stdio: 'ignore' },
  );
  await until('the hub', () => hubOf(home));
  running = { home, child, browser: await attach(home) };
  return running;
}

/** The window with this exact title (main window, overlay, settings). */
async function windowTitled(browser: Browser, title: string): Promise<Page> {
  return until(`a window titled "${title}"`, async () => {
    for (const context of browser.contexts()) {
      for (const page of context.pages()) {
        if ((await page.title().catch(() => '')) === title) return page;
      }
    }
    return undefined;
  });
}

async function quit(home: string) {
  const pid = hubOf(home)?.pid;
  await running?.browser.close().catch(() => {});
  // Only processes these tests started (the pid of the app in this test's own config folder).
  if (pid && alive(pid)) execFileSync('taskkill', ['/PID', String(pid), '/T', '/F']);
  if (running?.child.pid && alive(running.child.pid)) running.child.kill();
}

async function connectGame(home: string, capabilities: Record<string, unknown>) {
  const hub = hubOf(home);
  if (!hub) throw new Error('no hub.json');
  const game = new WebSocket(`ws://127.0.0.1:${hub.port}/`);
  await new Promise((r) => game.once('open', r));
  game.send(
    JSON.stringify({
      type: 'hello',
      protocol: '1',
      role: 'game',
      token: hub.token,
      integration: { id: 'e2e-sim', name: 'E2E simulator', version: '0' },
      game: { id: 'e2e-sim', name: 'Test Game' },
      capabilities,
    }),
  );
  return game;
}

const event = (id: string, name: string) =>
  JSON.stringify({ type: 'event', id, name, at: new Date().toISOString() });

test.afterEach(async () => {
  if (running) await quit(running.home);
  running = undefined;
});

test('the example packs ship with their voice files', () => {
  for (const pack of ['solar-system', 'arabic-animals']) {
    const dir = join(resources, 'packs', pack);
    expect(existsSync(join(dir, 'pack.json'))).toBe(true);
    const questions = readJson<{ id: string }[]>(join(dir, 'questions.json')) ?? [];
    const wavs = existsSync(join(dir, 'audio')) ? readdirSync(join(dir, 'audio')) : [];
    expect(wavs.length, `${pack}: voice files`).toBeGreaterThan(0);
    // Questions added after the last `pnpm pipeline audio` run have no voice yet (not an error).
    const silent = questions.filter((q) => !wavs.includes(`${q.id}.wav`)).map((q) => q.id);
    if (silent.length) {
      test
        .info()
        .annotations.push({ type: 'no voice', description: `${pack}: ${silent.join(', ')}` });
    }
  }
});

test('nothing private is packed', () => {
  const all = readdirSync(resources, { recursive: true }).map(String);
  expect(all.filter((f) => /(^|[\\/])(private|\.env)/.test(f))).toEqual([]);
  expect(all.filter((f) => f.endsWith('coverage.json'))).toEqual([]);
});

test('starts with the English example pack, asks a question and plays its voice', async () => {
  const { home, browser } = await launch({ questionScreen: 'overlay' });
  const main = await windowTitled(browser, 'Game Learning');
  await expect(main.getByText('Example: The Solar System')).toBeVisible();
  await main.screenshot({ path: join(shots, 'main.png') });

  const overlay = await windowTitled(browser, 'Game Learning overlay');
  const game = await connectGame(home, { events: ['player.died'], effects: [] });
  await expect(main.getByText(/Connected to Test Game/)).toBeVisible();
  const audio: string[] = [];
  overlay.on('request', (request) => {
    if (request.url().includes('/audio/')) audio.push(request.url());
  });
  game.send(event('d1', 'player.died'));
  const card = overlay.locator('.card');
  await expect(card.locator('.prompt')).toBeVisible();
  await overlay.waitForTimeout(1_500);
  await overlay.screenshot({ path: join(shots, 'question.png') });

  // The question's voice comes from the pack in resources/, through the hub.
  const url = await until('the question audio', () => audio[0]);
  const response = await fetch(url);
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toContain('audio/wav');

  const verdict = card.locator('.verdict');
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
  await overlay.screenshot({ path: join(shots, 'feedback.png') });
  game.close();
});

test('saving a setting applies it in the same process', async () => {
  const { home, browser } = await launch();
  const pid = hubOf(home)?.pid;
  const main = await windowTitled(browser, 'Game Learning');
  await main.getByRole('button', { name: /Settings/ }).click();
  const settings = await windowTitled(browser, 'Game Learning: Settings');
  await settings.getByLabel('Daily goal (questions, 0 = none)').fill('5');
  await settings.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(() => readJson<{ dailyGoal?: number }>(join(home, 'settings.json'))?.dailyGoal)
    .toBe(5);
  await sleep(1500);
  expect(hubOf(home)?.pid).toBe(pid);
  expect(alive(pid ?? 0)).toBe(true);
  // Settings open inside the main window: back to the main page to see the goal.
  await main.getByRole('button', { name: 'Home' }).click();
  await expect(main.locator('.goal-tile').getByText('0/5')).toBeVisible();
});

test('the language switch restarts the installed app in Arabic with the Arabic pack', async () => {
  const { home, browser } = await launch();
  const first = hubOf(home)?.pid ?? 0;
  const main = await windowTitled(browser, 'Game Learning');
  await expect(main.getByText('Example: The Solar System')).toBeVisible();
  await main.getByRole('button', { name: 'العربية' }).click();

  // app.relaunch from app.asar: a new process with the same config folder.
  const second = await until('the restarted app', () => {
    const pid = hubOf(home)?.pid;
    return pid && pid !== first && alive(pid) ? pid : undefined;
  });
  expect(alive(first)).toBe(false);
  const saved = readJson<{ uiLanguage?: string; packDir?: string }>(join(home, 'settings.json'));
  expect(saved?.uiLanguage).toBe('ar');
  expect(saved?.packDir).toBe(join(resources, 'packs', 'arabic-animals'));

  await running?.browser.close().catch(() => {});
  const again = await attach(home);
  if (running) running.browser = again;
  const arabic = await windowTitled(again, 'Game Learning');
  await expect(arabic.getByText(/عالم الحيوان المدهش/).first()).toBeVisible();
  await expect(arabic.locator('main.home')).toHaveAttribute('dir', 'rtl');
  await arabic.screenshot({ path: join(shots, 'main-ar.png') });
  expect(second).not.toBe(first);
});

test('a new player on an Arabic Windows starts with the Arabic example pack', async () => {
  // --lang stands in for the Windows display language (app.getLocale).
  const { browser } = await launch({}, {}, ['--lang=ar-SA']);
  const main = await windowTitled(browser, 'Game Learning');
  await expect(main.getByText(/عالم الحيوان المدهش/).first()).toBeVisible();
  await expect(main.locator('main.home')).toHaveAttribute('dir', 'rtl');
});

test('the companion appears when play starts and tells a fact', async () => {
  const { home, browser } = await launch({ questionScreen: 'overlay' });
  const overlay = await windowTitled(browser, 'Game Learning overlay');
  const game = await connectGame(home, {
    events: ['play.started', 'play.stopped', 'loading.started'],
    effects: [],
  });
  game.send(event('p1', 'play.started'));
  await expect(overlay.locator('.companion')).toBeVisible();
  game.send(event('l1', 'loading.started'));
  await expect(overlay.locator('.companion-bubble .companion-intro')).toHaveText('Did you know?');
  await overlay.waitForTimeout(2_500); // after the entrance
  await expect(overlay.locator('.companion-bubble .companion-intro')).toBeVisible();
  await overlay.screenshot({ path: join(shots, 'companion-fact.png') });
  game.close();
});

test('voice answers: the test seam answers a question', async () => {
  const { home, browser } = await launch(
    { questionScreen: 'overlay', voiceAnswers: true, cooldownSeconds: 0 },
    { GL_VOICE_TEST: '1' },
  );
  const overlay = await windowTitled(browser, 'Game Learning overlay');
  await overlay.waitForFunction(() => window.glVoiceTest !== undefined);
  const game = await connectGame(home, { events: ['player.died'], effects: [] });
  const card = overlay.locator('.card');
  for (let n = 0; ; n++) {
    expect(n).toBeLessThan(30);
    game.send(event(`d${n}`, 'player.died'));
    await expect(card.locator('.prompt')).toBeVisible();
    if (await card.locator('.mic').count()) break;
    await card.getByRole('button', { name: 'Later' }).click();
    await expect(card).toHaveCount(0);
  }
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

/**
 * The real speech model from inside app.asar (the ONNX runtime is bundled, no CDN). Needs the
 * model on disk: GL_VOICE_MODELS=<folder with onnx-community/whisper-base>, e.g. the folder the
 * voice-real test fills.
 */
test('voice answers: the real speech model runs in the packaged app', async () => {
  test.skip(!process.env.GL_VOICE_MODELS, 'set GL_VOICE_MODELS to a folder with the model');
  test.setTimeout(5 * 60_000);
  const { browser } = await launch(
    { voiceAnswers: true, voiceModel: process.env.GL_VOICE_MODEL ?? 'base' },
    { GL_VOICE_TEST: '1' },
  );
  const overlay = await windowTitled(browser, 'Game Learning overlay');
  const blocked: string[] = [];
  overlay.on('request', (request) => {
    if (/^https?:/.test(request.url()) && !request.url().startsWith('http://127.0.0.1')) {
      blocked.push(request.url());
    }
  });
  await overlay.waitForFunction(() => window.glVoiceTest !== undefined);
  const started = Date.now();
  const loadMs = await overlay.evaluate(() => window.glVoiceTest?.warm());
  console.log(`model ready in ${Date.now() - started} ms (load ${loadMs} ms)`);

  // Questions from the packs' own voice files, decoded to 16 kHz mono in the page.
  const transcribe = async (pack: string, language: string) => {
    const wav = readFileSync(join(resources, 'packs', pack, 'audio', 'u1-l1-q01.wav'));
    const samples = await overlay.evaluate(async (bytes) => {
      const context = new OfflineAudioContext(1, 1, 16_000);
      const decoded = await context.decodeAudioData(new Uint8Array(bytes).buffer);
      const render = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16_000), 16_000);
      const source = render.createBufferSource();
      source.buffer = decoded;
      source.connect(render.destination);
      source.start();
      return Array.from((await render.startRendering()).getChannelData(0));
    }, Array.from(wav));
    const heard = await overlay.evaluate(
      ([s, l]) => window.glVoiceTest?.transcribe(s as number[], l as string),
      [samples, language] as const,
    );
    const seconds = (samples.length / 16_000).toFixed(1);
    console.log(`${language}: ${seconds} s of audio → "${heard?.text}" in ${heard?.ms} ms`);
    return heard?.text ?? '';
  };
  expect((await transcribe('solar-system', 'en')).toLowerCase()).toContain('sun');
  expect((await transcribe('arabic-animals', 'ar')).trim()).not.toBe('');
  expect(blocked).toEqual([]);
});

test('voice answers: microphone to graded answer in the packaged app', async () => {
  test.skip(!process.env.GL_VOICE_MODELS, 'set GL_VOICE_MODELS to a folder with the model');
  test.setTimeout(5 * 60_000);
  // "Number one." (Windows speech) answers every kind voice takes; Chromium's fake microphone
  // plays it once.
  const wav = join(mkdtempSync(join(tmpdir(), 'gl-packaged-wav-')), 'one.wav');
  execFileSync('powershell.exe', [
    '-NoProfile',
    '-Command',
    [
      'Add-Type -AssemblyName System.Speech',
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
      `$s.SetOutputToWaveFile('${wav}')`,
      "$s.Speak('Number one.')",
      '$s.Dispose()',
    ].join('; '),
  ]);
  const { home, browser } = await launch(
    {
      questionScreen: 'overlay',
      cooldownSeconds: 0,
      voiceAnswers: true,
      voiceModel: process.env.GL_VOICE_MODEL ?? 'base',
    },
    {},
    ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`],
  );
  const overlay = await windowTitled(browser, 'Game Learning overlay');
  const game = await connectGame(home, { events: ['player.died'], effects: [] });
  const card = overlay.locator('.card');
  for (let n = 0; ; n++) {
    expect(n).toBeLessThan(30);
    game.send(event(`d${n}`, 'player.died'));
    await expect(card.locator('.prompt')).toBeVisible();
    if (await card.locator('.mic').count()) break;
    await card.getByRole('button', { name: 'Later' }).click();
    await expect(card).toHaveCount(0);
  }
  const started = Date.now();
  await card.locator('.mic').click();
  await expect(card.locator('.verdict')).toBeVisible({ timeout: 2 * 60_000 });
  const badge = (await overlay.locator('.voice-badge').textContent()) ?? '';
  console.log(`microphone → answer graded in ${Date.now() - started} ms; badge: ${badge}`);
  await overlay.screenshot({ path: join(shots, 'voice-answer.png') });
  expect(badge).toMatch(/Heard.*(one|1)/i);
  game.close();
});
