import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { matchSpokenAnswer } from '@game-learning/core/voice';
import { _electron as electron, expect, type Page, test } from '@playwright/test';

/**
 * The real speech model, end to end in the app (not run in CI: it downloads the model once and
 * needs Windows' speech synthesis to make the test sentences).
 *
 *   GL_VOICE_REAL=1 npx playwright test voice-real
 *
 * Options: GL_VOICE_MODEL=tiny|base|small (default base); GL_VOICE_MODELS=<folder> keeps the
 * model between runs (default: <temp>/gl-voice-models); GL_VOICE_ARABIC_WAV=<file.wav> adds an
 * Arabic recording (e.g. a question from the Arabic example pack's audio folder).
 */
test.skip(process.env.GL_VOICE_REAL !== '1', 'set GL_VOICE_REAL=1 to run the real speech model');

const appDir = resolve(import.meta.dirname, '..');
const examplePack = resolve(appDir, '../../content/examples/solar-system');

/** English sentences spoken by Windows (SAPI), as 16 kHz mono WAV files. */
function speak(dir: string, sentences: string[]): string[] {
  return sentences.map((sentence, i) => {
    const file = join(dir, `en-${i}.wav`);
    const script = [
      'Add-Type -AssemblyName System.Speech',
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
      '$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)',
      `$s.SetOutputToWaveFile('${file}', $f)`,
      `$s.Speak('${sentence.replace(/'/g, "''")}')`,
      '$s.Dispose()',
    ].join('; ');
    execFileSync('powershell.exe', ['-NoProfile', '-Command', script]);
    return file;
  });
}

/** 16-bit PCM WAV → 16 kHz mono samples (linear resampling is enough for speech). */
function readWav(file: string): number[] {
  const data = readFileSync(file);
  let offset = 12;
  let channels = 1;
  let rate = 16_000;
  let pcm: Buffer | undefined;
  while (offset + 8 <= data.length) {
    const id = data.toString('ascii', offset, offset + 4);
    const size = data.readUInt32LE(offset + 4);
    if (id === 'fmt ') {
      channels = data.readUInt16LE(offset + 10);
      rate = data.readUInt32LE(offset + 12);
    }
    if (id === 'data') pcm = data.subarray(offset + 8, offset + 8 + size);
    offset += 8 + size + (size % 2);
  }
  if (!pcm) throw new Error(`no audio in ${file}`);
  const frames = Math.floor(pcm.length / 2 / channels);
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += pcm.readInt16LE((i * channels + c) * 2);
    mono[i] = sum / channels / 32768;
  }
  const out: number[] = [];
  const step = rate / 16_000;
  for (let t = 0; t < frames - 1; t += step) {
    const i = Math.floor(t);
    out.push((mono[i] ?? 0) + ((mono[i + 1] ?? 0) - (mono[i] ?? 0)) * (t - i));
  }
  return out;
}

test('the speech model recognises English (and Arabic) on this PC', async () => {
  test.setTimeout(15 * 60_000);
  const home = mkdtempSync(join(tmpdir(), 'gl-voice-real-'));
  const models = process.env.GL_VOICE_MODELS ?? join(tmpdir(), 'gl-voice-models');
  mkdirSync(models, { recursive: true });
  const model = process.env.GL_VOICE_MODEL ?? 'base';
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({ preset: 'gentle', voiceAnswers: true, voiceModel: model }),
  );
  const sentences = ['Jupiter', 'The answer is number two.', 'True', 'I think it is Venus.'];
  const files = speak(home, sentences);
  const app = await electron.launch({
    args: [appDir, `--user-data-dir=${join(home, 'electron')}`],
    env: {
      ...process.env,
      GAME_LEARNING_HOME: home,
      GL_PACK: examplePack,
      GL_VOICE_TEST: '1',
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
    await overlay.waitForFunction(() => window.glVoiceTest !== undefined);
    const started = Date.now();
    const loadMs = await overlay.evaluate(() => window.glVoiceTest?.warm());
    const device = await overlay.evaluate(() => window.glVoiceTest?.device());
    console.log(
      `model ${model} on ${device}: ready in ${Date.now() - started} ms (load ${loadMs} ms)`,
    );

    const results: { file: string; language: string; text: string; ms: number }[] = [];
    const inputs = files.map((file) => ({ file, language: 'en' }));
    if (process.env.GL_VOICE_ARABIC_WAV) {
      inputs.push({ file: process.env.GL_VOICE_ARABIC_WAV, language: 'ar' });
    }
    for (const { file, language } of inputs) {
      const samples = readWav(file);
      const heard = await overlay.evaluate(
        ([s, l]) => window.glVoiceTest?.transcribe(s as number[], l as string),
        [samples, language] as const,
      );
      if (!heard) throw new Error('no transcript');
      results.push({ file, language, ...heard });
      console.log(
        `${language} ${(samples.length / 16_000).toFixed(1)} s of audio → "${heard.text}" in ${heard.ms} ms`,
      );
    }
    // Spoken by Windows, recognised by Whisper, matched to the answer.
    const planets = {
      kind: 'multiple-choice' as const,
      prompt: 'Which planet is the largest?',
      choices: ['Mars', 'Jupiter', 'Venus', 'Mercury'],
    };
    expect(matchSpokenAnswer(results[0]?.text ?? '', planets)).toMatchObject({
      ok: true,
      answer: { index: 1 },
    });
    expect(matchSpokenAnswer(results[1]?.text ?? '', planets)).toMatchObject({
      ok: true,
      answer: { index: 1 },
    });
    expect(
      matchSpokenAnswer(results[2]?.text ?? '', {
        kind: 'true-false',
        prompt: 'The Sun is a star.',
      }),
    ).toMatchObject({ ok: true, answer: { value: true } });
    expect(matchSpokenAnswer(results[3]?.text ?? '', planets)).toMatchObject({
      ok: true,
      answer: { index: 2 },
    });
  } finally {
    await app.close();
  }
});

test('the whole way: microphone, speech model, answer graded', async () => {
  test.setTimeout(15 * 60_000);
  const home = mkdtempSync(join(tmpdir(), 'gl-voice-real-'));
  const models = process.env.GL_VOICE_MODELS ?? join(tmpdir(), 'gl-voice-models');
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({
      preset: 'gentle',
      questionScreen: 'overlay',
      cooldownSeconds: 0,
      voiceAnswers: true,
      voiceModel: process.env.GL_VOICE_MODEL ?? 'base',
    }),
  );
  // "Number one." answers every kind voice takes (choice 1, true, or the typed text).
  const [wav] = speak(home, ['Number one.']);
  const app = await electron.launch({
    // Chromium's fake microphone plays the file once, then silence.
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
    const discovery = JSON.parse(readFileSync(join(home, 'hub.json'), 'utf8')) as {
      port: number;
      token: string;
    };
    const { default: WebSocket } = await import('ws');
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
    // In real play the model has loaded in the background long before a question comes.
    await overlay.waitForTimeout(15_000);
    const card = overlay.locator('.card');
    for (let n = 0; ; n++) {
      expect(n).toBeLessThan(30);
      game.send(
        JSON.stringify({
          type: 'event',
          id: `d${n}`,
          name: 'player.died',
          at: '2026-01-01T00:00:00Z',
        }),
      );
      await expect(card.locator('.prompt')).toBeVisible();
      if (await card.locator('.mic').count()) break;
      await card.getByRole('button', { name: 'Later' }).click();
      await expect(card).toHaveCount(0);
    }
    const started = Date.now();
    await card.locator('.mic').click();
    await expect(card.locator('.verdict')).toBeVisible({ timeout: 5 * 60_000 });
    const badge = (await overlay.locator('.voice-badge').textContent()) ?? '';
    console.log(`microphone → answer graded in ${Date.now() - started} ms; badge: ${badge}`);
    expect(badge).toMatch(/Heard.*(one|1)/i);
    game.close();
  } finally {
    await app.close();
  }
});
