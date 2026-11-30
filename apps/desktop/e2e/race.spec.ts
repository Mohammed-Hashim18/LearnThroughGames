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

/**
 * Study race end to end (docs/STUDY-RACE.md): two app instances on one PC, each with its own
 * config folder, its own fake game (like the simulator) and its own pack, race over the LAN
 * host. Ali (English) hosts; Sara (Arabic) joins with the glrace:// link.
 */
const appDir = resolve(import.meta.dirname, '..');
const examplePack = resolve(appDir, '../../content/examples/solar-system');
const shots = join(appDir, 'test-results', 'race');
const RACE_PORT = 47581;

interface Q {
  prompt: string;
  type: string;
  answer?: boolean;
  answerIndex?: number;
  choices?: string[];
  answers?: string[];
  items?: string[];
  pairs?: { left: string; right: string }[];
}
const questions = JSON.parse(readFileSync(join(examplePack, 'questions.json'), 'utf8')) as Q[];

/** The right answer for a question on screen (looked up in the pack by its prompt). */
function rightAnswer(prompt: string) {
  const q = questions.find((x) => x.prompt === prompt);
  if (!q) throw new Error(`unknown question: ${prompt}`);
  if (q.type === 'true-false') return { kind: 'boolean', value: q.answer };
  if (q.type === 'multiple-choice') return { kind: 'choice', index: q.answerIndex };
  if (q.type === 'typed') return { kind: 'text', value: q.answers?.[0] ?? '' };
  if (q.type === 'ordering') return { kind: 'order', items: q.items };
  return { kind: 'pairs', right: q.pairs?.map((p) => p.right) };
}
function wrongAnswer(prompt: string) {
  const q = questions.find((x) => x.prompt === prompt);
  if (q?.type === 'true-false') return { kind: 'boolean', value: !q.answer };
  if (q?.type === 'multiple-choice')
    return { kind: 'choice', index: ((q.answerIndex ?? 0) + 1) % (q.choices?.length ?? 2) };
  return { kind: 'text', value: 'zzz' };
}

const SIM_EFFECTS = [
  'currency.grant',
  'health.restore',
  'message.show',
  'hollow-knight:soul.grant',
  'hollow-knight:darkness',
  'hollow-knight:soul.drain',
  'hollow-knight:slow',
];

interface Player {
  app: ElectronApplication;
  home: string;
  window(title: string): Promise<Page>;
  effects: { name: string; params: Record<string, unknown> }[];
  challenges: { id: string; reason: string; view: { prompt: string } }[];
  answer(challengeId: string, answer: unknown): void;
  die(): void;
  sockets: WebSocket[];
}

const players: Player[] = [];
test.afterEach(async () => {
  for (const p of players.splice(0)) {
    for (const s of p.sockets) s.close();
    await stopApp(p.app);
  }
});

async function waitFor<T>(what: string, fn: () => T | undefined | false, ms = 15_000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = fn();
    if (value) return value;
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function launchPlayer(
  name: string,
  language: 'ar' | 'en',
  env: Record<string, string> = {},
): Promise<Player> {
  const home = mkdtempSync(join(tmpdir(), `gl-race-${name}-`));
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({
      preset: 'gentle',
      xpBadge: 'always',
      uiLanguage: language,
      questionScreen: 'overlay',
      cooldownSeconds: 0,
      factsOnLoading: false,
      dailyGoal: 0,
      autoUpdate: false,
      raceName: name,
      raceGoal: 3,
      raceAskEverySeconds: 0,
      raceLanPort: RACE_PORT,
    }),
  );
  const app = await electron.launch({
    args: [appDir, `--user-data-dir=${join(home, 'electron')}`],
    env: { ...process.env, GAME_LEARNING_HOME: home, GL_PACK: examplePack, ...env },
  });
  const window = async (title: string) => {
    for (let i = 0; i < 100; i++) {
      for (const page of app.windows()) {
        if ((await page.title().catch(() => '')) === title) return page;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`no window titled "${title}" for ${name}`);
  };
  await window('Game Learning');
  const discovery = await waitFor('hub.json', () => {
    try {
      return JSON.parse(readFileSync(join(home, 'hub.json'), 'utf8')) as {
        port: number;
        token: string;
      };
    } catch {
      return undefined;
    }
  });
  const open = async () => {
    const socket = new WebSocket(`ws://127.0.0.1:${discovery.port}/`);
    await new Promise((r) => socket.once('open', r));
    return socket;
  };
  const effects: Player['effects'] = [];
  const game = await open();
  game.on('message', (raw) => {
    const m = JSON.parse(String(raw));
    if (m.type !== 'effect') return;
    effects.push({ name: m.name, params: m.params });
    game.send(JSON.stringify({ type: 'effect.result', effectId: m.id, status: 'applied' }));
  });
  game.send(
    JSON.stringify({
      type: 'hello',
      protocol: '1',
      role: 'game',
      token: discovery.token,
      integration: { id: 'simulator', name: 'Simulator', version: '0' },
      game: { id: 'simulator', name: 'Simulated game' },
      capabilities: { events: ['player.died'], effects: SIM_EFFECTS },
    }),
  );
  const challenges: Player['challenges'] = [];
  const screen = await open();
  screen.on('message', (raw) => {
    const m = JSON.parse(String(raw));
    if (m.type === 'challenge') challenges.push(m);
  });
  screen.send(
    JSON.stringify({
      type: 'hello',
      protocol: '1',
      role: 'client',
      token: discovery.token,
      client: { id: 'e2e-screen', name: 'E2E screen', version: '0' },
    }),
  );
  let deaths = 0;
  const player: Player = {
    app,
    home,
    window,
    effects,
    challenges,
    sockets: [game, screen],
    answer: (challengeId, answer) =>
      screen.send(JSON.stringify({ type: 'answer', challengeId, answer })),
    die: () =>
      game.send(
        JSON.stringify({
          type: 'event',
          id: `${name}-death-${++deaths}`,
          name: 'player.died',
          at: new Date().toISOString(),
        }),
      ),
  };
  players.push(player);
  return player;
}

/** The player dies, a question comes, and they answer it right. */
async function answerRight(p: Player) {
  const before = p.challenges.length;
  p.die();
  const c = await waitFor('a question', () =>
    p.challenges.slice(before).find((x) => x.reason === 'player.died'),
  );
  p.answer(c.id, rightAnswer(c.view.prompt));
}

/** Overlays are transparent: put a game-like backdrop behind them for the screenshots. */
async function overlayShot(overlay: Page, file: string) {
  const style = await overlay.addStyleTag({
    content:
      'body { background: radial-gradient(circle at 40% 60%, #2d3a52, #0b0f18 75%) !important; }',
  });
  await overlay.screenshot({ path: join(shots, file) });
  await style.evaluate((node) => (node as Element).remove());
}

test('two apps race over the LAN host: card, darkness, defend, effect, end', async () => {
  test.setTimeout(150_000);
  mkdirSync(shots, { recursive: true });
  const ali = await launchPlayer('Ali', 'en', { GL_RACE_CARDS: 'darkness' });
  const sara = await launchPlayer('Sara', 'ar');
  const aliMain = await ali.window('Game Learning');
  const saraMain = await sara.window('Game Learning');
  const aliOverlay = await ali.window('Game Learning overlay');
  const saraOverlay = await sara.window('Game Learning overlay');

  // Main windows before a race (English and Arabic).
  await expect(aliMain.getByRole('heading', { name: 'Race with friends' })).toBeVisible();
  await expect(saraMain.getByRole('heading', { name: 'سباق مع الأصدقاء' })).toBeVisible();
  await saraMain.locator('section.race').screenshot({ path: join(shots, 'race-start-ar.png') });

  // Ali hosts on this network.
  await aliMain.getByRole('button', { name: /Host on this network/ }).click();
  const codeBox = aliMain.locator('.race-share .code');
  await expect(codeBox).toHaveText(/^[A-Z0-9]{6}$/);
  const code = (await codeBox.textContent())?.trim() ?? '';
  await expect(aliMain.getByText(`:${RACE_PORT}`).first()).toBeVisible();

  // Sara joins with the link.
  await saraMain
    .locator('input[placeholder^="glrace://"]')
    .fill(`glrace://127.0.0.1:${RACE_PORT}/${code}`);
  await saraMain.locator('.race-join button[type=submit]').click();
  await expect(aliMain.locator('.race-players li')).toHaveCount(2);
  await expect(saraMain.locator('.race-players li')).toHaveCount(2);
  await saraMain.locator('.race-buttons button.primary').click(); // أنا جاهز
  await expect(aliMain.getByText('✓ Ready')).toHaveCount(2);
  await aliMain.locator('section.race').screenshot({ path: join(shots, 'lobby-en.png') });
  await saraMain.locator('section.race').screenshot({ path: join(shots, 'lobby-ar.png') });

  await aliMain.getByRole('button', { name: /Start the race/ }).click();
  await expect(aliOverlay.locator('.race-bar')).toBeVisible();
  await expect(saraOverlay.locator('.race-bar')).toBeVisible();

  // Ali answers right and gets a card (the test deck deals Darkness).
  await answerRight(ali);
  await expect(aliOverlay.locator('.race-card')).toHaveCount(1);
  await expect(aliOverlay.locator('.race-card')).toContainText('Darkness');
  await new Promise((r) => setTimeout(r, 9000)); // let the answer card go away
  await overlayShot(aliOverlay, 'overlay-hand-en.png');

  // Ali plays it on Sara: she gets a defend question with the 10 s timer.
  await aliOverlay.locator('.race-card').first().click();
  const defend = await waitFor('defend question', () =>
    sara.challenges.find((c) => c.reason === 'race.defend'),
  );
  await expect(saraOverlay.locator('.race-attack')).toBeVisible();
  await expect(saraOverlay.locator('.race-attack')).toContainText('Ali');
  await overlayShot(saraOverlay, 'overlay-defend-ar.png');

  // Wrong answer: Sara's game gets the darkness effect.
  sara.answer(defend.id, wrongAnswer(defend.view.prompt));
  const dark = await waitFor("darkness in Sara's game", () =>
    sara.effects.find((e) => e.name === 'hollow-knight:darkness'),
  );
  expect(dark.params).toEqual({ seconds: 10 });
  expect(ali.effects.find((e) => e.name === 'hollow-knight:darkness')).toBeUndefined();
  await expect(aliOverlay.locator('.race-feed')).toContainText('Darkness hit Sara');
  // The banner in Sara's game (message.show) and the game's race bar.
  expect(sara.effects.some((e) => e.name === 'message.show')).toBe(true);

  // Ali reaches the goal (3).
  await answerRight(ali);
  await new Promise((r) => setTimeout(r, 300));
  await answerRight(ali);
  await expect(aliOverlay.locator('.race-end-card')).toBeVisible();
  await expect(saraOverlay.locator('.race-end-card')).toBeVisible();
  await expect(aliOverlay.locator('.race-end-card .winner')).toContainText('You win!');
  await expect(saraOverlay.locator('.race-end-card .winner')).toContainText('Ali');
  await new Promise((r) => setTimeout(r, 9000));
  await overlayShot(aliOverlay, 'overlay-end-en.png');
  await overlayShot(saraOverlay, 'overlay-end-ar.png');
  await expect(aliMain.locator('.race-end')).toBeVisible();
  await aliMain.locator('section.race').screenshot({ path: join(shots, 'main-end-en.png') });
  await saraMain.locator('section.race').screenshot({ path: join(shots, 'main-end-ar.png') });
});
