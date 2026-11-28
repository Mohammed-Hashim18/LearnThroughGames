import { expect, test } from '@playwright/test';
import { speakAfter } from './speak.ts';

/**
 * Memory between sessions, against the real Gemini Live (GL_LIVE_REAL=1, like live-real): a
 * mistake from an earlier visit is in this browser; asked "what did I get wrong last time?",
 * the companion brings it up.
 */
const real = process.env.GL_LIVE_REAL === '1';
test.skip(!real, 'set GL_LIVE_REAL=1 to talk to the real Gemini Live');

const wav = real ? speakAfter(3, 'What did I get wrong last time?') : '';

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

test('web demo: the companion remembers a mistake from an earlier visit', async ({ page }) => {
  test.setTimeout(2 * 60_000);
  await page.addInitScript(() => {
    localStorage.setItem('game-learning:demo-live-agreed', '1');
    localStorage.setItem(
      'game-learning:demo-memory',
      JSON.stringify({
        notes: [{ text: 'Likes planets with rings', day: '2026-11-27' }],
        mistakes: [
          {
            question: 'Which planet has the Great Red Spot?',
            rightAnswer: 'Jupiter',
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
  const caption = page.getByTestId('live-caption');
  const seen: string[] = [];
  const watch = setInterval(async () => {
    const text = (await caption.textContent({ timeout: 150 }).catch(() => null)) ?? '';
    if (text && seen.at(-1) !== text) seen.push(text);
  }, 200);
  try {
    await expect(caption).toContainText(/Jupiter|Red Spot/i, { timeout: 45_000 });
  } finally {
    clearInterval(watch);
    console.log(`captions:\n  ${seen.join('\n  ')}`);
    console.log(logs.filter((l) => l.startsWith('live')).join('\n'));
  }
});
