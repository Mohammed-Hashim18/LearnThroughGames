import { expect, test } from '@playwright/test';
import { speakAfter } from './speak.ts';

/**
 * Live voice in the web demo, against the deployed free-minutes Worker and the real Gemini Live
 * (not run in CI: it uses the internet and the day's free minutes).
 *
 *   GL_LIVE_REAL=1 npx playwright test live-real
 *
 * Chromium's fake microphone plays a Windows-spoken answer after a pause (while the companion
 * reads the question); the companion hands it to the engine with submit_answer.
 */
const real = process.env.GL_LIVE_REAL === '1';
test.skip(!real, 'set GL_LIVE_REAL=1 to talk to the real Gemini Live');

const wav = real ? speakAfter(Number(process.env.GL_LIVE_PAUSE ?? 9), 'It is true.') : '';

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

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as { __demoRandom?: () => number }).__demoRandom = () => 0;
  });
});

test('web demo: the companion asks out loud, hears the answer, the engine grades it', async ({
  page,
}) => {
  test.setTimeout(2 * 60_000);
  const logs: string[] = [];
  page.on('console', (m) => logs.push(m.text()));
  await page.goto('./?lang=en');
  await page.getByTestId('play').click();
  // A fall: the first question ("The Sun is a star." true or false) opens before voice is on.
  await page.evaluate(() => window.__demo?.game.kill());
  await expect(page.getByTestId('question-card')).toBeVisible();
  await page.getByTestId('live-on').click();
  await page.getByTestId('live-agree').click();
  const caption = page.getByTestId('live-caption');
  await expect(caption).toBeVisible();
  const feedback = page.getByTestId('feedback-card');
  try {
    await expect(feedback).toHaveAttribute('data-correct', 'true', { timeout: 60_000 });
  } finally {
    console.log(logs.filter((l) => l.startsWith('live')).join('\n'));
  }
  // Hands-free: the answer card closes by itself after the companion has spoken.
  await expect(feedback).toBeHidden({ timeout: 30_000 });
});
