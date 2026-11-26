import { expect, test } from '@playwright/test';

// A fresh browser profile: no progress yet, so the engine asks the pack's first question
// ("The Sun is a star." → True) the first time the player falls.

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

test('Arabic: right-to-left page and the Arabic pack', async ({ page }) => {
  await page.goto('./?lang=ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByTestId('start')).toContainText('تعلّم وأنت تلعب');
  await expect(page.locator('.topbar-pack')).toContainText('عالم الحيوان');
  await page.getByTestId('play').click();
  await page.evaluate(() => window.__demo?.game.kill());
  await expect(page.getByTestId('question-card')).toContainText('سقطتَ');
});
