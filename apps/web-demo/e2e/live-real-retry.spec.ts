import { expect, test } from '@playwright/test';
import { speakAfter } from './speak.ts';

/**
 * Retrying a remembered mistake by voice, against the real Gemini Live (GL_LIVE_REAL=1): a
 * question missed on an earlier visit is in this browser; "quiz me on what I got wrong" opens
 * that very question again.
 */
const real = process.env.GL_LIVE_REAL === '1';
test.skip(!real, 'set GL_LIVE_REAL=1 to talk to the real Gemini Live');

const wav = real ? speakAfter(3, 'Quiz me on a question I got wrong before.') : '';

test.use({
  permissions: ['microphone'],
  launchOptions: {
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${wav}%noloop`,
      '--autoplay-policy=no-user-gesture-required',
    ],
  },
});

test('web demo: "quiz me on what I got wrong" opens the missed question again', async ({
  page,
}) => {
  test.setTimeout(2 * 60_000);
  await page.addInitScript(() => {
    localStorage.setItem('game-learning:demo-live-agreed', '1');
    localStorage.setItem(
      'game-learning:demo-memory',
      JSON.stringify({
        notes: [],
        mistakes: [
          {
            question: 'Which planet is third from the Sun?',
            rightAnswer: '3. Earth',
            day: '2026-11-27',
          },
        ],
      }),
    );
  });
  const logs: string[] = [];
  page.on('console', (m) => logs.push(m.text()));
  await page.goto('./?lang=en');
  await page.getByTestId('play').click();
  await page.getByTestId('live-on').click();
  try {
    await expect(page.getByTestId('question-card')).toContainText('third from the Sun', {
      timeout: 45_000,
    });
  } finally {
    console.log(logs.filter((l) => l.startsWith('live')).join('\n'));
  }
});
