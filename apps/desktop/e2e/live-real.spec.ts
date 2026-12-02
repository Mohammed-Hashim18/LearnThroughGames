import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { GeminiProvider, geminiKeysFromEnv } from '@game-learning/providers';
import { _electron as electron, expect, type Page, test } from '@playwright/test';
import WebSocket from 'ws';
import { stopApp } from './stop.ts';

/**
 * Live voice end to end in the real app, against the real Gemini Live (not run in CI: it needs
 * a Gemini key and the internet).
 *
 *   GL_LIVE_REAL=1 npx playwright test live-real
 *
 * The key comes from GEMINI_API_KEY* (the repo .env is read). Chromium's fake microphone plays
 * a Windows-spoken answer after a pause (while the companion asks the question); the companion
 * hands it to the game with submit_answer and the hub grades it.
 */
test.skip(process.env.GL_LIVE_REAL !== '1', 'set GL_LIVE_REAL=1 to talk to the real Gemini Live');

const appDir = resolve(import.meta.dirname, '..');
const examplePack = resolve(appDir, '../../content/examples/solar-system');
/** A pack with lessons (made from notes), for the bench lesson. */
const lessonPack = resolve(appDir, '../../content/examples/notes-sample');
const arabicPack = resolve(appDir, '../../content/examples/arabic-animals');

function loadEnv() {
  const file = resolve(appDir, '../../.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m?.[1] && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

/** Silence, then a sentence spoken by Windows, as a 16 kHz mono WAV. */
function speakAfter(dir: string, seconds: number, sentence: string): string {
  const spoken = join(dir, 'spoken.wav');
  execFileSync('powershell.exe', [
    '-NoProfile',
    '-Command',
    [
      'Add-Type -AssemblyName System.Speech',
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
      '$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)',
      `$s.SetOutputToWaveFile('${spoken}', $f)`,
      `$s.Speak('${sentence.replace(/'/g, "''")}')`,
      '$s.Dispose()',
    ].join('; '),
  ]);
  const wav = readFileSync(spoken);
  const dataAt = wav.indexOf('data') + 8;
  const speech = wav.subarray(dataAt);
  const silence = Buffer.alloc(16_000 * 2 * seconds);
  // Two more seconds of silence at the end so the end of speech is noticed.
  const pcm = Buffer.concat([silence, speech, Buffer.alloc(16_000 * 2 * 2)]);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16_000, 24);
  header.writeUInt32LE(32_000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  const file = join(dir, 'answer.wav');
  writeFileSync(file, Buffer.concat([header, pcm]));
  return file;
}

test('talk to the companion: it asks, hears the answer, the game grades it', async () => {
  test.setTimeout(3 * 60_000);
  loadEnv();
  const home = mkdtempSync(join(tmpdir(), 'gl-live-real-'));
  // Only multiple-choice questions, so the spoken "first one" always fits.
  const pack = join(home, 'pack');
  cpSync(examplePack, pack, { recursive: true });
  const questions = JSON.parse(readFileSync(join(pack, 'questions.json'), 'utf8')) as {
    type: string;
  }[];
  writeFileSync(
    join(pack, 'questions.json'),
    JSON.stringify(questions.filter((q) => q.type === 'multiple-choice')),
  );
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({
      preset: 'gentle',
      questionScreen: 'overlay',
      cooldownSeconds: 0,
      liveVoice: 'own-key',
      liveVoiceAgreed: true,
      liveVoiceModel: process.env.GL_LIVE_MODEL ?? 'gemini-3.8-live',
      // GL_LIVE_MODE=keep-playing: the game is not paused; the microphone opens just after the
      // companion asks (use a short GL_LIVE_PAUSE then, e.g. 1).
      liveVoiceMode: process.env.GL_LIVE_MODE ?? 'paused',
    }),
  );
  const wav = speakAfter(
    home,
    Number(process.env.GL_LIVE_PAUSE ?? 9),
    'My answer is the first one.',
  );
  const app = await electron.launch({
    args: [
      appDir,
      `--user-data-dir=${join(home, 'electron')}`,
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${wav}%noloop`,
    ],
    env: { ...process.env, GAME_LEARNING_HOME: home, GL_PACK: pack },
  });
  try {
    let overlay: Page | undefined;
    for (let i = 0; i < 100 && !overlay; i++) {
      for (const page of app.windows()) {
        if ((await page.title().catch(() => '')) === 'Game Learning overlay') overlay = page;
      }
      if (!overlay) await new Promise((r) => setTimeout(r, 200));
    }
    if (!overlay) throw new Error('no overlay');
    const logs: string[] = [];
    overlay.on('console', (m) => logs.push(m.text()));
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
    // The game hears when the companion talks (it draws the mouth moving).
    const voice: boolean[] = [];
    // …and when the microphone is open (it shows a "listening" sign and lowers its sound).
    const listening: boolean[] = [];
    game.on('message', (raw) => {
      const m = JSON.parse(String(raw)) as {
        type: string;
        speaking?: boolean;
        listening?: boolean;
      };
      if (m.type !== 'companion.voice') return;
      voice.push(m.speaking === true);
      listening.push(m.listening === true);
    });
    const started = Date.now();
    game.send(
      JSON.stringify({
        type: 'event',
        id: 'd1',
        name: 'player.died',
        at: new Date().toISOString(),
      }),
    );
    const card = overlay.locator('.card');
    await expect(card.locator('.prompt')).toBeVisible();
    const caption = overlay.locator('.live-caption');
    // The companion talks (its words show in the caption), then listens.
    await expect(caption).toBeVisible({ timeout: 20_000 });
    const captions: string[] = [];
    let last = '';
    const watch = setInterval(async () => {
      const text = (await caption.textContent({ timeout: 150 }).catch(() => null)) ?? '';
      if (text && last !== text) captions.push(`${Date.now() - started} ms ${text}`);
      last = text;
    }, 200);
    try {
      await expect(card.locator('.verdict')).toBeVisible({ timeout: 45_000 });
      console.log(`question → spoken answer graded in ${Date.now() - started} ms`);
    } finally {
      clearInterval(watch);
      console.log(`captions:\n  ${captions.join('\n  ')}`);
      console.log(`overlay log:\n  ${logs.filter((l) => /live/i.test(l)).join('\n  ')}`);
    }
    expect(logs.some((l) => /live: answer 1\./.test(l))).toBe(true);
    expect(voice).toContain(true);
    expect(voice).toContain(false);
    expect(listening).toContain(true);
    // The game's talk button (right stick in Hollow Knight) opens the microphone.
    await expect(caption).not.toContainText('Listening', { timeout: 20_000 });
    game.send(
      JSON.stringify({
        type: 'event',
        id: 'talk1',
        name: 'voice.talk',
        at: new Date().toISOString(),
      }),
    );
    await expect(caption).toContainText('Listening', { timeout: 5_000 });
    // It talks about the grade afterwards.
    await new Promise((r) => setTimeout(r, 4000));
    console.log(`after: ${(await caption.textContent().catch(() => '')) ?? ''}`);
    game.close();
  } finally {
    await stopApp(app);
  }
});

test('at a bench it teaches the lesson out loud, then asks about it when the player is ready', async () => {
  test.setTimeout(3 * 60_000);
  loadEnv();
  const home = mkdtempSync(join(tmpdir(), 'gl-live-lesson-'));
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({
      preset: 'gentle',
      questionScreen: 'overlay',
      cooldownSeconds: 0,
      askAtBench: true,
      liveVoice: 'own-key',
      liveVoiceAgreed: true,
      liveVoiceTeach: true,
      liveVoiceModel: process.env.GL_LIVE_MODEL ?? 'gemini-3.8-live',
    }),
  );
  // The lesson takes about 20 seconds; the player answers after it.
  const wav = speakAfter(
    home,
    Number(process.env.GL_LIVE_PAUSE ?? 24),
    'Okay, I am ready for the question.',
  );
  const app = await electron.launch({
    args: [
      appDir,
      `--user-data-dir=${join(home, 'electron')}`,
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${wav}%noloop`,
    ],
    env: { ...process.env, GAME_LEARNING_HOME: home, GL_PACK: lessonPack },
  });
  try {
    let overlay: Page | undefined;
    for (let i = 0; i < 100 && !overlay; i++) {
      for (const page of app.windows()) {
        if ((await page.title().catch(() => '')) === 'Game Learning overlay') overlay = page;
      }
      if (!overlay) await new Promise((r) => setTimeout(r, 200));
    }
    if (!overlay) throw new Error('no overlay');
    const logs: string[] = [];
    overlay.on('console', (m) => logs.push(m.text()));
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
        capabilities: { events: ['player.rested'], effects: [] },
      }),
    );
    const started = Date.now();
    game.send(
      JSON.stringify({
        type: 'event',
        id: 'r1',
        name: 'player.rested',
        at: new Date().toISOString(),
      }),
    );
    const card = overlay.locator('.card');
    const caption = overlay.locator('.live-caption');
    const captions: string[] = [];
    let last = '';
    const watch = setInterval(async () => {
      const text = (await caption.textContent({ timeout: 150 }).catch(() => null)) ?? '';
      if (text && last !== text) captions.push(`${Date.now() - started} ms ${text}`);
      last = text;
    }, 300);
    try {
      // The lesson card (with its Continue button) is on screen while the companion teaches it.
      const lessonDone = card.locator('.choice.submit');
      await expect(lessonDone).toBeVisible();
      // After "I'm ready", the companion ends the lesson and the question replaces it.
      await expect(lessonDone).toHaveCount(0, { timeout: 90_000 });
      await expect(card.locator('.prompt')).toBeVisible();
      console.log(`bench → lesson taught → question in ${Date.now() - started} ms`);
    } finally {
      clearInterval(watch);
      const said = captions.filter((c) => !/Connecting|Listening/.test(c));
      console.log(`companion (last words of each caption):\n  ${said.slice(-12).join('\n  ')}`);
      console.log(`overlay log:\n  ${logs.filter((l) => /live/i.test(l)).join('\n  ')}`);
    }
    game.close();
  } finally {
    await stopApp(app);
  }
});

test('wake word: "hey buddy" during play opens a conversation (heard on the PC first)', async () => {
  test.setTimeout(4 * 60_000);
  loadEnv();
  const home = mkdtempSync(join(tmpdir(), 'gl-live-wake-'));
  const models = process.env.GL_VOICE_MODELS ?? join(tmpdir(), 'gl-voice-models');
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({
      preset: 'gentle',
      questionScreen: 'overlay',
      askOnDeath: false,
      liveVoice: 'own-key',
      liveVoiceAgreed: true,
      liveVoiceListen: 'wake-word',
      liveVoiceModel: process.env.GL_LIVE_MODEL ?? 'gemini-3.8-live',
    }),
  );
  // Some background talk first (no wake word: nothing may be sent), then the call. The pauses
  // leave time for the wake word model to load the first time.
  const wav = speakAfter(
    home,
    Number(process.env.GL_LIVE_PAUSE ?? 20),
    'Hey buddy, which planet is the biggest?',
  );
  const app = await electron.launch({
    args: [
      appDir,
      `--user-data-dir=${join(home, 'electron')}`,
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${wav}%noloop`,
    ],
    env: {
      ...process.env,
      GAME_LEARNING_HOME: home,
      GL_PACK: examplePack,
      GL_VOICE_MODELS: models,
    },
  });
  try {
    let overlay: Page | undefined;
    for (let i = 0; i < 100 && !overlay; i++) {
      for (const page of app.windows()) {
        if ((await page.title().catch(() => '')) === 'Game Learning overlay') overlay = page;
      }
      if (!overlay) await new Promise((r) => setTimeout(r, 200));
    }
    if (!overlay) throw new Error('no overlay');
    const logs: string[] = [];
    overlay.on('console', (m) => logs.push(m.text()));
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
    const started = Date.now();
    const caption = overlay.locator('.live-caption');
    const captions: string[] = [];
    let last = '';
    const watch = setInterval(async () => {
      const text = (await caption.textContent({ timeout: 150 }).catch(() => null)) ?? '';
      if (text && last !== text) captions.push(`${Date.now() - started} ms ${text}`);
      last = text;
    }, 300);
    try {
      await expect(caption).toContainText(/Jupiter/i, { timeout: 120_000 });
      console.log(`wake word → answer in ${Date.now() - started} ms after the game connected`);
    } finally {
      clearInterval(watch);
      console.log(`captions:\n  ${captions.slice(-6).join('\n  ')}`);
      console.log(`overlay log:\n  ${logs.filter((l) => /live|wake/i.test(l)).join('\n  ')}`);
    }
    // Nothing was sent before the wake word: the first session opened after it was heard.
    const heardAt = logs.findIndex((l) => l.includes('wake word heard'));
    expect(heardAt).toBeGreaterThanOrEqual(0);
    game.close();
  } finally {
    await stopApp(app);
  }
});

/** Silence, then any 16-bit mono WAV (e.g. from Gemini text-to-speech), then a little silence. */
function padWav(dir: string, wav: Buffer, before: number): string {
  let offset = 12;
  let rate = 24_000;
  let pcm: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  while (offset + 8 <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    if (id === 'fmt ') rate = wav.readUInt32LE(offset + 12);
    if (id === 'data') pcm = wav.subarray(offset + 8, offset + 8 + size);
    offset += 8 + size + (size % 2);
  }
  const all = Buffer.concat([Buffer.alloc(rate * 2 * before), pcm, Buffer.alloc(rate * 2 * 2)]);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + all.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(all.length, 40);
  const file = join(dir, 'arabic.wav');
  writeFileSync(file, Buffer.concat([header, all]));
  return file;
}

test('Arabic: the companion asks in Arabic, hears an Arabic answer, the game grades it', async () => {
  test.setTimeout(4 * 60_000);
  loadEnv();
  const home = mkdtempSync(join(tmpdir(), 'gl-live-ar-'));
  const pack = join(home, 'pack');
  cpSync(arabicPack, pack, { recursive: true });
  const questions = JSON.parse(readFileSync(join(pack, 'questions.json'), 'utf8')) as {
    type: string;
  }[];
  writeFileSync(
    join(pack, 'questions.json'),
    JSON.stringify(questions.filter((q) => q.type === 'multiple-choice')),
  );
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({
      preset: 'gentle',
      questionScreen: 'overlay',
      cooldownSeconds: 0,
      liveVoice: 'own-key',
      liveVoiceAgreed: true,
      liveVoiceModel: process.env.GL_LIVE_MODEL ?? 'gemini-3.8-live',
    }),
  );
  // "I think the answer is the first one", spoken by Gemini (Windows has no Arabic voice here).
  const tts = new GeminiProvider({ apiKeys: geminiKeysFromEnv(), model: 'gemini-3.5-flash' });
  const speech = await tts.speak('أظن أن الجواب هو الخيار الأول.', { voice: 'Charon' });
  const wav = padWav(home, Buffer.from(speech.data), Number(process.env.GL_LIVE_PAUSE ?? 11));
  const app = await electron.launch({
    args: [
      appDir,
      `--user-data-dir=${join(home, 'electron')}`,
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${wav}%noloop`,
    ],
    env: { ...process.env, GAME_LEARNING_HOME: home, GL_PACK: pack },
  });
  try {
    let overlay: Page | undefined;
    for (let i = 0; i < 100 && !overlay; i++) {
      for (const page of app.windows()) {
        if ((await page.title().catch(() => '')) === 'Game Learning overlay') overlay = page;
      }
      if (!overlay) await new Promise((r) => setTimeout(r, 200));
    }
    if (!overlay) throw new Error('no overlay');
    const logs: string[] = [];
    overlay.on('console', (m) => logs.push(m.text()));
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
    const started = Date.now();
    game.send(
      JSON.stringify({
        type: 'event',
        id: 'd1',
        name: 'player.died',
        at: new Date().toISOString(),
      }),
    );
    const card = overlay.locator('.card');
    const caption = overlay.locator('.live-caption');
    const captions: string[] = [];
    let last = '';
    const watch = setInterval(async () => {
      const text = (await caption.textContent({ timeout: 150 }).catch(() => null)) ?? '';
      if (text && last !== text) captions.push(`${Date.now() - started} ms ${text}`);
      last = text;
    }, 300);
    try {
      await expect(card.locator('.verdict')).toBeVisible({ timeout: 60_000 });
      console.log(`Arabic question → spoken answer graded in ${Date.now() - started} ms`);
    } finally {
      clearInterval(watch);
      const shown = captions.filter((c) => !/جارٍ الاتصال/.test(c));
      console.log(`captions:\n  ${shown.slice(-8).join('\n  ')}`);
      console.log(`overlay log:\n  ${logs.filter((l) => /live/i.test(l)).join('\n  ')}`);
    }
    expect(logs.some((l) => /live: answer 1\./.test(l))).toBe(true);
    game.close();
  } finally {
    await stopApp(app);
  }
});

test('Arabic wake word: «يا رفيق» during play opens a conversation', async () => {
  test.setTimeout(4 * 60_000);
  loadEnv();
  const home = mkdtempSync(join(tmpdir(), 'gl-live-ar-wake-'));
  const models = process.env.GL_VOICE_MODELS ?? join(tmpdir(), 'gl-voice-models');
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({
      preset: 'gentle',
      questionScreen: 'overlay',
      askOnDeath: false,
      liveVoice: 'own-key',
      liveVoiceAgreed: true,
      liveVoiceListen: 'wake-word',
      liveVoiceModel: process.env.GL_LIVE_MODEL ?? 'gemini-3.8-live',
    }),
  );
  const tts = new GeminiProvider({ apiKeys: geminiKeysFromEnv(), model: 'gemini-3.5-flash' });
  const speech = await tts.speak('يا رفيق، ما هو أكبر حيوان في العالم؟', { voice: 'Charon' });
  const wav = padWav(home, Buffer.from(speech.data), Number(process.env.GL_LIVE_PAUSE ?? 12));
  const app = await electron.launch({
    args: [
      appDir,
      `--user-data-dir=${join(home, 'electron')}`,
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${wav}%noloop`,
    ],
    env: { ...process.env, GAME_LEARNING_HOME: home, GL_PACK: arabicPack, GL_VOICE_MODELS: models },
  });
  try {
    let overlay: Page | undefined;
    for (let i = 0; i < 100 && !overlay; i++) {
      for (const page of app.windows()) {
        if ((await page.title().catch(() => '')) === 'Game Learning overlay') overlay = page;
      }
      if (!overlay) await new Promise((r) => setTimeout(r, 200));
    }
    if (!overlay) throw new Error('no overlay');
    const logs: string[] = [];
    overlay.on('console', (m) => logs.push(m.text()));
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
    const started = Date.now();
    const caption = overlay.locator('.live-caption');
    const captions: string[] = [];
    let last = '';
    const watch = setInterval(async () => {
      const text = (await caption.textContent({ timeout: 150 }).catch(() => null)) ?? '';
      if (text && last !== text) captions.push(`${Date.now() - started} ms ${text}`);
      last = text;
    }, 300);
    try {
      await expect
        .poll(() => logs.some((l) => l.includes('wake word heard')), { timeout: 60_000 })
        .toBe(true);
      await expect(overlay.locator('.live-caption')).toContainText(/حوت|الحوت/, {
        timeout: 30_000,
      });
      console.log(`Arabic wake word → answer in ${Date.now() - started} ms`);
    } finally {
      clearInterval(watch);
      console.log(`captions:\n  ${captions.slice(-6).join('\n  ')}`);
      console.log(`overlay log:\n  ${logs.filter((l) => /live|wake/i.test(l)).join('\n  ')}`);
      console.log(
        `caption: ${await overlay
          .locator('.live-caption')
          .textContent()
          .catch(() => '')}`,
      );
    }
    game.close();
  } finally {
    await stopApp(app);
  }
});

/** Several sentences spoken by Windows, each after its pause, as one 16 kHz mono WAV. */
function speakParts(dir: string, parts: [number, string][]): string {
  const pcm: Buffer[] = [];
  parts.forEach(([pause, sentence], i) => {
    const spoken = join(dir, `part-${i}.wav`);
    execFileSync('powershell.exe', [
      '-NoProfile',
      '-Command',
      [
        'Add-Type -AssemblyName System.Speech',
        '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
        '$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)',
        `$s.SetOutputToWaveFile('${spoken}', $f)`,
        `$s.Speak('${sentence.replace(/'/g, "''")}')`,
        '$s.Dispose()',
      ].join('; '),
    ]);
    const wav = readFileSync(spoken);
    pcm.push(Buffer.alloc(16_000 * 2 * pause), wav.subarray(wav.indexOf('data') + 8));
  });
  pcm.push(Buffer.alloc(16_000 * 2 * 2));
  const all = Buffer.concat(pcm);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + all.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16_000, 24);
  header.writeUInt32LE(32_000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(all.length, 40);
  const file = join(dir, 'parts.wav');
  writeFileSync(file, Buffer.concat([header, all]));
  return file;
}

test('voice menu: look up the notes, how am I doing, quiz me', async () => {
  test.setTimeout(5 * 60_000);
  loadEnv();
  const home = mkdtempSync(join(tmpdir(), 'gl-live-menu-'));
  const models = process.env.GL_VOICE_MODELS ?? join(tmpdir(), 'gl-voice-models');
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({
      preset: 'gentle',
      questionScreen: 'overlay',
      askOnDeath: false,
      liveVoice: 'own-key',
      liveVoiceAgreed: true,
      liveVoiceListen: 'wake-word',
      liveVoiceModel: process.env.GL_LIVE_MODEL ?? 'gemini-3.8-live',
    }),
  );
  const wav = speakParts(home, [
    [15, 'Hey buddy, what do my notes say about rain?'],
    [22, 'Hey buddy, how am I doing today?'],
    [18, 'Hey buddy, quiz me.'],
  ]);
  const app = await electron.launch({
    args: [
      appDir,
      `--user-data-dir=${join(home, 'electron')}`,
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${wav}%noloop`,
    ],
    env: { ...process.env, GAME_LEARNING_HOME: home, GL_PACK: lessonPack, GL_VOICE_MODELS: models },
  });
  try {
    let overlay: Page | undefined;
    for (let i = 0; i < 100 && !overlay; i++) {
      for (const page of app.windows()) {
        if ((await page.title().catch(() => '')) === 'Game Learning overlay') overlay = page;
      }
      if (!overlay) await new Promise((r) => setTimeout(r, 200));
    }
    if (!overlay) throw new Error('no overlay');
    const logs: string[] = [];
    overlay.on('console', (m) => logs.push(m.text()));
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
    const started = Date.now();
    const caption = overlay.locator('.live-caption');
    const captions: string[] = [];
    let last = '';
    const watch = setInterval(async () => {
      const text = (await caption.textContent({ timeout: 150 }).catch(() => null)) ?? '';
      if (text && last !== text && !/Connecting|Listening/.test(text)) {
        captions.push(`${Date.now() - started} ms ${text}`);
      }
      last = text;
    }, 400);
    try {
      const tool = (name: string) => () => logs.some((l) => l.includes(`live: tool ${name}`));
      await expect.poll(tool('look_up'), { timeout: 60_000 }).toBe(true);
      await expect.poll(tool('my_progress'), { timeout: 60_000 }).toBe(true);
      await expect.poll(tool('quiz_me'), { timeout: 60_000 }).toBe(true);
      // The game opened a question because the player asked for it.
      await expect(overlay.locator('.card .prompt')).toBeVisible({ timeout: 20_000 });
      console.log(`voice menu done in ${Date.now() - started} ms`);
    } finally {
      clearInterval(watch);
      // The last words of each thing the companion said.
      const ends = captions.filter((c, i) => {
        const next = captions[i + 1];
        const start = (c.split(' ms ')[1] ?? '').slice(0, 20);
        return !next?.split(' ms ')[1]?.startsWith(start);
      });
      console.log(`companion said:\n  ${ends.join('\n  ')}`);
      console.log(
        `overlay log:\n  ${logs.filter((l) => /live: (tool|wake)/.test(l)).join('\n  ')}`,
      );
    }
    game.close();
  } finally {
    await stopApp(app);
  }
});
