import { expect, test } from '@playwright/test';

/**
 * A real "make your own pack" run against Google's Gemini API, for a manual check (never in CI).
 * The key comes from the environment only and is typed into the page; it is masked in the
 * screenshots and never printed:
 *
 *   GEMINI_API_KEY=… REAL_GEMINI=1 pnpm --filter @game-learning/web-demo exec playwright test real-gemini
 *
 * Prints what came back (counts, types, models, time) and saves screenshots/30-*.png.
 */
const apiKey = process.env.GEMINI_API_KEY ?? process.env.GEMINI_API_KEY1 ?? '';
test.skip(!process.env.REAL_GEMINI || !apiKey, 'set REAL_GEMINI=1 and GEMINI_API_KEY');
test.setTimeout(300_000);
// A trace would record the typed key and the request headers: no traces, videos or failure shots.
test.use({ trace: 'off', video: 'off', screenshot: 'off' });
// Whatever happens, the key leaves the page before Playwright writes its failure report.
test.afterEach(async ({ page }) => {
  await page.evaluate(() => sessionStorage.clear()).catch(() => {});
  const field = page.getByTestId('own-key');
  if (await field.isVisible().catch(() => false)) await field.fill('').catch(() => {});
});

for (const lang of ['en', 'ar'] as const) {
  test(`real Gemini run (${lang})`, async ({ page }) => {
    const calls: { model: string; status: number; ms: number }[] = [];
    const sent = new Map<string, number>();
    page.on('request', (r) => {
      if (r.url().includes('generativelanguage.googleapis.com')) sent.set(r.url(), Date.now());
    });
    page.on('response', (r) => {
      const url = r.url();
      if (!url.includes('generativelanguage.googleapis.com')) return;
      const model = /models\/([^:]+):/.exec(url)?.[1] ?? '?';
      calls.push({ model, status: r.status(), ms: Date.now() - (sent.get(url) ?? Date.now()) });
    });
    const mask = { mask: [page.getByTestId('own-key')] };

    await page.goto(`./?lang=${lang}`);
    await page.getByTestId('own-open').click();
    await page.getByTestId('own-mode-key').check();
    await page.getByTestId('own-sample').click();
    await page.getByTestId('own-key').fill(apiKey);
    const started = Date.now();
    await page.getByTestId('own-generate').click();
    await expect(page.locator('[data-step="facts"]')).toHaveAttribute('data-state', 'active');
    await page.screenshot({ path: `screenshots/30-real-progress-${lang}.png`, ...mask });
    const ready = page.getByTestId('own-ready');
    const error = page.getByTestId('own-error');
    await expect(ready.or(error)).toBeVisible({ timeout: 280_000 });
    const seconds = (Date.now() - started) / 1000;
    if (await error.isVisible()) {
      // The form is back with the key in it: empty it before Playwright records the page.
      await page.getByTestId('own-key').fill('');
      const code = await error.getAttribute('data-code');
      console.log(`[${lang}] failed after ${seconds.toFixed(1)}s: ${code}`, calls);
      throw new Error(`generation failed: ${code}`);
    }
    await page.screenshot({ path: `screenshots/31-real-ready-${lang}.png` });

    const pack = await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('game-learning:demo-own-pack') ?? '{}');
      return saved.pack as {
        manifest: { title: string; language: string };
        facts: { statement: string }[];
        lessons: { sections: { kind: string; title?: string; body: string }[] }[];
        questions: { type: string; prompt: string }[];
      };
    });
    const types: Record<string, number> = {};
    for (const q of pack.questions) types[q.type] = (types[q.type] ?? 0) + 1;
    console.log(
      JSON.stringify(
        {
          lang,
          seconds: Number(seconds.toFixed(1)),
          calls,
          title: pack.manifest.title,
          language: pack.manifest.language,
          facts: pack.facts.length,
          lessonSections: pack.lessons[0]?.sections.map((s) => s.kind),
          questions: pack.questions.length,
          types,
          readyText: await ready.textContent(),
          sampleFacts: pack.facts.slice(0, 3).map((f) => f.statement),
          samplePrompts: pack.questions.map((q) => `${q.type}: ${q.prompt}`),
        },
        null,
        2,
      ),
    );
    expect(pack.questions.length).toBeGreaterThanOrEqual(4);

    await page.getByTestId('own-play').click();
    await page.waitForTimeout(1800);
    await page.evaluate(() => window.__demo?.game.kill());
    await expect(page.getByTestId('question-card')).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `screenshots/32-real-question-${lang}.png` });
  });
}
