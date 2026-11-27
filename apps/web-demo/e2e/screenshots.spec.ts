import { expect, type Page, test } from '@playwright/test';
import { cannedAnswer } from './gemini-fixtures.ts';

// Screenshots for the README and for checking the look: SCREENSHOTS=1 pnpm e2e
// They go to apps/web-demo/screenshots/ (not committed).
test.skip(!process.env.SCREENSHOTS, 'set SCREENSHOTS=1 to take screenshots');

const shot = async (page: Page, name: string, settle = true) => {
  if (settle) await page.waitForTimeout(350); // let cards finish their entrance
  await page.screenshot({ path: `screenshots/${name}.png`, animations: 'allow' });
};

const walk = async (page: Page, key: string, ms: number) => {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
};

test('screenshots: English', async ({ page }) => {
  await page.goto('./?lang=en');
  await expect(page.getByTestId('play')).toBeEnabled();
  await page.waitForTimeout(500);
  await shot(page, '01-start-en');

  await page.getByTestId('play').click();
  await page.waitForTimeout(1800); // the companion drops in and says hello
  await walk(page, 'ArrowRight', 500);
  await page.keyboard.down('ArrowRight');
  await page.keyboard.down('Space');
  await page.waitForTimeout(250);
  await shot(page, '02-gameplay-en', false);
  await page.keyboard.up('Space');
  await page.keyboard.up('ArrowRight');

  // A door: loading banner, then the companion tells a fact.
  if (await page.getByTestId('question-card').isVisible()) await page.keyboard.press('Escape');
  await page.evaluate(() => window.__demo?.game.teleport(43));
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(() => window.__demo?.game.phase === 'door');
  await page.keyboard.up('ArrowRight');
  await page.waitForFunction(() => (window.__demo?.game.phaseTime ?? 0) > 0.5);
  await shot(page, '03-door-loading-en');
  await page.waitForTimeout(1800);
  await shot(page, '04-companion-fact-en');

  // A bench: a short lesson, then its question.
  await page.evaluate(() => window.__demo?.game.teleport(48 + 27));
  await page.keyboard.down('ArrowRight');
  await expect(page.getByTestId('lesson-card')).toBeVisible();
  await page.keyboard.up('ArrowRight');
  await shot(page, '05-bench-lesson-en');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('question-card')).toBeVisible();
  await shot(page, '06-bench-question-en');
  await page.keyboard.press('1');
  await expect(page.getByTestId('feedback-card')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('feedback-card')).toBeHidden();

  // The flag at the end.
  await page.evaluate(() => window.__demo?.game.teleport(139));
  await page.keyboard.down('ArrowRight');
  await expect(page.getByTestId('won')).toBeVisible();
  await page.keyboard.up('ArrowRight');
  await page.waitForTimeout(400);
  await shot(page, '06b-won-en');
});

test('screenshots: Arabic', async ({ page }) => {
  await page.goto('./?lang=ar');
  await expect(page.getByTestId('play')).toBeEnabled();
  await page.waitForTimeout(500);
  await shot(page, '07-start-ar');
  await page.getByTestId('play').click();
  await page.waitForTimeout(1800);

  // First death: a true/false question (the whales one; the answer is "false").
  await page.evaluate(() => window.__demo?.game.teleport(14));
  await page.evaluate(() => window.__demo?.game.kill());
  const card = page.getByTestId('question-card');
  await expect(card).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, '08-question-ar');
  await page.keyboard.press('2');
  await expect(page.getByTestId('feedback-card')).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, '09-feedback-ar');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  await shot(page, '10-shield-ar');

  // Next deaths: multiple choice with a hint, then a wrong answer, then ordering.
  await page.waitForTimeout(4200);
  await page.evaluate(() => window.__demo?.game.kill());
  await expect(card).toBeVisible();
  await page.keyboard.press('h');
  await page.waitForTimeout(400);
  await shot(page, '11-hint-ar');
  await page.getByRole('button', { name: /لاحقاً/ }).click();

  await page.waitForTimeout(4200);
  await page.evaluate(() => window.__demo?.game.kill());
  await expect(card).toBeVisible();
  await page.keyboard.press('2'); // "Whales breathe with lungs" is true: a wrong answer
  await expect(page.getByTestId('feedback-card')).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, '12-feedback-wrong-ar');
  await page.keyboard.press('Enter');

  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(4200);
    await page.evaluate(() => window.__demo?.game.kill());
    await expect(card).toBeVisible();
    const kind = await card.getAttribute('data-kind');
    if (kind === 'ordering' || kind === 'matching' || kind === 'typed') {
      await shot(page, `13-${kind}-ar`);
    }
    await page.getByRole('button', { name: /لاحقاً/ }).click();
  }
});

test('screenshots: phone', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  await page.goto('./?lang=ar');
  await expect(page.getByTestId('play')).toBeEnabled();
  await shot(page, '14-phone-start-ar');
  await page.getByTestId('play').click();
  await page.waitForTimeout(2000);
  await shot(page, '15-phone-play-ar');
  await page.evaluate(() => window.__demo?.game.kill());
  await expect(page.getByTestId('question-card')).toBeVisible();
  await shot(page, '16-phone-question-ar');
  await context.close();
});

// "Use my own notes", with Gemini answered by canned JSON. The questions call is held back so
// the progress steps can be photographed half-way. The key field is masked.
for (const lang of ['en', 'ar'] as const) {
  test(`screenshots: own notes (${lang})`, async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
      const body = route.request().postData() ?? '{}';
      if (body.includes('You write short quiz questions')) await held;
      await route.fulfill({ json: cannedAnswer(body) });
    });
    const mask = { mask: [page.getByTestId('own-key')] };
    await page.goto(`./?lang=${lang}`);
    await expect(page.getByTestId('play')).toBeEnabled();
    await page.waitForTimeout(400);
    await shot(page, `20-start-own-${lang}`);
    await page.getByTestId('own-open').click();
    // The default: your own AI (no key).
    await page.getByTestId('own-sample').click();
    await page.locator('.own-mode').evaluate((mode) => mode.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(300);
    await shot(page, `21a-own-ai-${lang}`);
    await page.getByTestId('own-mode-key').check();
    await page.getByTestId('own-sample').click();
    await page.getByTestId('own-key').fill('not-a-real-key');
    await page.waitForTimeout(300);
    await page.screenshot({ path: `screenshots/21-own-form-${lang}.png`, ...mask });
    await page.getByTestId('own-generate').click();
    await expect(page.locator('[data-step="questions"]')).toHaveAttribute('data-state', 'active');
    await page.waitForTimeout(400);
    await shot(page, `22-own-progress-${lang}`);
    release();
    await expect(page.getByTestId('own-ready')).toBeVisible();
    await page.waitForTimeout(400);
    await shot(page, `23-own-ready-${lang}`);
    await page.getByTestId('own-play').click();
    await page.waitForTimeout(1800);
    await page.evaluate(() => window.__demo?.game.kill());
    await expect(page.getByTestId('question-card')).toBeVisible();
    await shot(page, `24-own-question-${lang}`);
  });
}
