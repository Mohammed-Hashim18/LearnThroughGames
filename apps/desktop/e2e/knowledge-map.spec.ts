import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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

// The knowledge map: the pack drawn as a game map from the saved progress. Screenshots go to
// test-results/knowledge-map/ so the look can be checked by eye.

const appDir = resolve(import.meta.dirname, '..');
const examples = resolve(appDir, '../../content/examples');
const shots = resolve(appDir, 'test-results/knowledge-map');

let app: ElectronApplication;
let home: string;

test.afterEach(() => stopApp(app));

type Kind = 'mastered' | 'learning' | 'weak' | 'fog';

/** Which facts are known: a different pattern per lesson, so the map shows every state. */
function kindOf(lesson: number, index: number): Kind {
  if (lesson === 0)
    return index < 6 ? 'mastered' : index < 9 ? 'learning' : index < 10 ? 'weak' : 'fog';
  if (lesson === 1)
    return index < 2 ? 'learning' : index < 3 ? 'weak' : index < 4 ? 'mastered' : 'fog';
  return 'fog';
}

/** A progress file with answers for some facts of the pack, like after a few play sessions. */
function fakeProgress(packDir: string) {
  const pack = JSON.parse(readFileSync(join(packDir, 'pack.json'), 'utf8'));
  const facts: { id: string; lessonId: string }[] = JSON.parse(
    readFileSync(join(packDir, 'facts.json'), 'utf8'),
  );
  const questions: { id: string; factIds: string[] }[] = JSON.parse(
    readFileSync(join(packDir, 'questions.json'), 'utf8'),
  );
  const lessons: string[] = pack.units.flatMap((u: { lessons: { id: string }[] }) =>
    u.lessons.map((l) => l.id),
  );
  const day = 86_400_000;
  const now = Date.now();
  const at = (days: number) => new Date(now + days * day).toISOString();
  const cards: Record<string, unknown> = {};
  const answers: Record<string, unknown> = {};
  for (const [l, lessonId] of lessons.entries()) {
    const inLesson = facts.filter((f) => f.lessonId === lessonId);
    for (const [i, fact] of inLesson.entries()) {
      const kind = kindOf(l, i);
      if (kind === 'fog') continue;
      const card = {
        mastered: { state: 2, reps: 4, lapses: 0, due: at(12), last_review: at(-2) },
        learning: { state: 2, reps: 3, lapses: 0, due: at(2), last_review: at(-1) },
        weak: { state: 3, reps: 3, lapses: 1, due: at(-0.5), last_review: at(-1) },
      }[kind];
      const answer = {
        mastered: { asked: 4, right: 4, lastCorrect: true },
        learning: { asked: 3, right: 2, lastCorrect: true },
        weak: { asked: 3, right: 1, lastCorrect: false },
      }[kind];
      for (const q of questions.filter((q) => q.factIds.includes(fact.id))) {
        cards[q.id] = {
          stability: 5,
          difficulty: 5,
          elapsed_days: 1,
          scheduled_days: 5,
          learning_steps: 0,
          ...card,
        };
        answers[q.id] = { ...answer, lastAt: card.last_review };
      }
    }
  }
  return { id: pack.id as string, file: { version: 1, xp: 240, streak: 3, cards, answers } };
}

async function launch(
  pack: string,
  settings: Record<string, unknown> = {},
  extraProgress: Record<string, unknown> = {},
) {
  home = mkdtempSync(join(tmpdir(), 'gl-e2e-map-'));
  const packDir = join(examples, pack);
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({ preset: 'gentle', xpBadge: 'never', ...settings }),
  );
  const progress = fakeProgress(packDir);
  mkdirSync(join(home, 'progress'), { recursive: true });
  writeFileSync(
    join(home, 'progress', `${progress.id}.json`),
    JSON.stringify({ ...progress.file, ...extraProgress }),
  );
  app = await electron.launch({
    args: [appDir, `--user-data-dir=${join(home, 'electron')}`],
    env: { ...process.env, GAME_LEARNING_HOME: home, GL_PACK: packDir },
  });
}

async function windowTitled(title: string): Promise<Page> {
  for (let i = 0; i < 100; i++) {
    for (const page of app.windows()) {
      if ((await page.title().catch(() => '')) === title) return page;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no window titled "${title}"`);
}

async function openMap(button: RegExp): Promise<Page> {
  const main = await windowTitled('Game Learning');
  await main.getByRole('button', { name: button }).click();
  const map = await windowTitled('Game Learning: Knowledge map');
  await expect(map.locator('svg .room').first()).toBeVisible();
  // Let the fonts settle before a screenshot.
  await map.waitForTimeout(400);
  return map;
}

test('the knowledge map draws the pack from the progress, and an area can be practised', async () => {
  await launch('notes-sample');
  const map = await openMap(/Knowledge map/);
  await expect(map.getByRole('heading', { name: 'Knowledge map' })).toBeVisible();
  // Some questions test two facts, so a few facts end up in another state than planned.
  const overall = await map.locator('.overall').textContent();
  const mastered = Number(/(\d+) of 23 rooms mastered/.exec(overall ?? '')?.[1]);
  expect(mastered).toBeGreaterThanOrEqual(5);
  await expect(map.locator('.parchment .room.mastered')).toHaveCount(mastered);
  await expect(map.locator('.parchment .room.mastered .bench')).toHaveCount(mastered);
  for (const state of ['learning', 'weak', 'fog']) {
    expect(await map.locator(`.parchment .room.${state}`).count(), state).toBeGreaterThan(0);
  }

  // Hovering a room shows its fact and its numbers.
  const room = map.locator('.parchment .room.mastered').first();
  await room.hover();
  await expect(map.locator('.panel .chip')).toHaveText('Mastered (a bench)');
  await expect(map.locator('.panel dd.right')).toHaveText(/^[1-9]\d*$/);
  await expect(map.locator('.panel dd.wrong')).toHaveText('0');

  // Keyboard: Tab reaches the first area, then its rooms; arrows move between rooms.
  await map.locator('.banner').first().focus();
  await map.keyboard.press('Tab');
  const first = await map.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  await map.keyboard.press('ArrowRight');
  const next = await map.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  expect(next).not.toBe(first);
  await map.screenshot({ path: join(shots, 'map-en.png') });

  // Choose the second area (keyboard) and practise it.
  const area = map.getByRole('button', { name: /^Clouds, rain and the cycle: \d+% mastered/ });
  await area.focus();
  await map.keyboard.press('Enter');
  const practise = map.getByRole('button', { name: 'Practise this area' });
  await expect(practise).toBeFocused();
  await practise.click();
  await expect(map.getByRole('status')).toContainText('Practising “Clouds, rain and the cycle”');
  await map.screenshot({ path: join(shots, 'map-en-practising.png') });

  // The next death asks about that area.
  const overlay = await windowTitled('Game Learning overlay');
  const discovery = JSON.parse(readFileSync(join(home, 'hub.json'), 'utf8'));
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
  await new Promise((r) => setTimeout(r, 300));
  game.send(
    JSON.stringify({ type: 'event', id: 'e1', name: 'player.died', at: new Date().toISOString() }),
  );
  const prompt = overlay.locator('.card .prompt');
  await expect(prompt).toBeVisible();
  const questions: { prompt: string; factIds: string[] }[] = JSON.parse(
    readFileSync(join(examples, 'notes-sample/questions.json'), 'utf8'),
  );
  const areaPrompts = questions
    .filter((q) => q.factIds.some((id) => id.startsWith('u1-l2-')))
    .map((q) => q.prompt);
  expect(areaPrompts).toContain((await prompt.textContent())?.trim());
  game.close();
});

test('"practise this area" is still on after a restart (saved with the progress)', async () => {
  // As the app left it: two facts of the second area still waiting.
  await launch('notes-sample', {}, { practice: ['u1-l2-f01', 'u1-l2-f02'] });
  const map = await openMap(/Knowledge map/);
  await expect(map.getByRole('status')).toContainText('Practising “Clouds, rain and the cycle”');

  // The overlay's question card says it too.
  const overlay = await windowTitled('Game Learning overlay');
  const discovery = JSON.parse(readFileSync(join(home, 'hub.json'), 'utf8'));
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
  await new Promise((r) => setTimeout(r, 300));
  game.send(
    JSON.stringify({ type: 'event', id: 'e1', name: 'player.died', at: new Date().toISOString() }),
  );
  await expect(overlay.locator('.card .reason .practising')).toContainText(
    'Practising “Clouds, rain and the cycle”',
  );
  game.close();

  await map.getByRole('status').getByRole('button', { name: 'Stop practising' }).click();
  await expect(map.getByRole('status')).toHaveCount(0);
  // Stopping is saved too.
  await expect
    .poll(() => {
      const file = JSON.parse(
        readFileSync(join(home, 'progress', 'example-notes-water-cycle.json'), 'utf8'),
      );
      return file.practice;
    })
    .toBeUndefined();
});

test('the map draws an answer at once, without clicking on it', async () => {
  // No progress yet: every room is fog. One answer clears at least one.
  await launch('notes-sample', {}, { cards: {}, answers: {} });
  const map = await openMap(/Knowledge map/);
  const fog = map.locator('.parchment .room.fog');
  const before = await fog.count();
  expect(before).toBe(23);

  const overlay = await windowTitled('Game Learning overlay');
  const discovery = JSON.parse(readFileSync(join(home, 'hub.json'), 'utf8'));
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
  await new Promise((r) => setTimeout(r, 300));
  game.send(
    JSON.stringify({ type: 'event', id: 'e1', name: 'player.died', at: new Date().toISOString() }),
  );
  await expect(overlay.locator('.card .prompt')).toBeVisible();
  // Answer whatever kind came: type, or pick options until there is a verdict.
  const verdict = overlay.locator('.card .verdict');
  for (let step = 0; step < 8 && !(await verdict.count()); step++) {
    if (await overlay.locator('.card .typed-input').count()) {
      await overlay.locator('.card .typed-input').fill('rain');
      await overlay.locator('.card .submit').click();
    } else {
      await overlay.locator('.card .choice:not(.submit)').first().click();
    }
    await overlay.waitForTimeout(150);
  }
  await expect(verdict).toBeVisible();
  // The map window was not focused again: it changed because the app pushed a fresh map.
  await expect.poll(() => fog.count()).toBeLessThan(before);
  game.close();
});

test('the knowledge map in Arabic, right to left', async () => {
  await launch('arabic-animals');
  const map = await openMap(/خريطة المعرفة/);
  await expect(map.locator('main')).toHaveAttribute('dir', 'rtl');
  await expect(map.getByRole('heading', { name: 'خريطة المعرفة' })).toBeVisible();
  await expect(map.locator('.overall')).toContainText('من 52 غرفة');
  await map.locator('.parchment .room.learning').first().hover();
  await map.screenshot({ path: join(shots, 'map-ar.png') });
});

test('the knowledge map with high contrast', async () => {
  await launch('notes-sample', { highContrast: true, reduceMotion: true });
  const map = await openMap(/Knowledge map/);
  await expect(map.locator('main.high-contrast')).toBeVisible();
  await expect(map.locator('main.motion')).toHaveCount(0);
  await map.screenshot({ path: join(shots, 'map-high-contrast.png') });
});
