import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  type ElectronApplication,
  _electron as electron,
  expect,
  type Page,
  test,
} from '@playwright/test';
import WebSocket, { WebSocketServer } from 'ws';
import { stopApp } from './stop.ts';

/**
 * Streamer mode end to end: the real app reads a fake Twitch chat (a local IRC-over-WebSocket
 * server, through GL_TWITCH_IRC), viewers vote, and the overlay shows chat's votes and result.
 */
const appDir = resolve(import.meta.dirname, '..');
const examplePack = resolve(appDir, '../../content/examples/solar-system');

let app: ElectronApplication;
let home: string;
let irc: WebSocketServer;
/** What the app sent to the fake chat server. */
let fromApp: string[];
let viewers: WebSocket | undefined;

/** A fake Twitch IRC server: welcomes, confirms the JOIN, and lets the test type chat lines. */
async function fakeTwitch(): Promise<string> {
  fromApp = [];
  irc = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  irc.on('connection', (socket) => {
    viewers = socket;
    socket.on('message', (raw) => {
      for (const line of String(raw).split('\r\n').filter(Boolean)) {
        fromApp.push(line);
        if (line.startsWith('NICK '))
          socket.send(':tmi.twitch.tv 001 justinfan :Welcome, GLHF!\r\n');
        if (line.startsWith('JOIN ')) {
          socket.send(`@room-id=1 :tmi.twitch.tv ROOMSTATE ${line.slice(5)}\r\n`);
        }
      }
    });
  });
  await new Promise((r) => irc.once('listening', r));
  return `ws://127.0.0.1:${(irc.address() as AddressInfo).port}`;
}

function say(user: string, text: string) {
  viewers?.send(
    `@display-name=${user};user-id=${user}-id :${user.toLowerCase()}!x@x.tmi.twitch.tv PRIVMSG #e2e_streamer :${text}\r\n`,
  );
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

async function launch(settings: Record<string, unknown>) {
  const ircUrl = await fakeTwitch();
  home = mkdtempSync(join(tmpdir(), 'gl-e2e-'));
  writeFileSync(
    join(home, 'settings.json'),
    JSON.stringify({ preset: 'gentle', xpBadge: 'always', cooldownSeconds: 0, ...settings }),
  );
  app = await electron.launch({
    args: [appDir, `--user-data-dir=${join(home, 'electron')}`],
    env: { ...process.env, GAME_LEARNING_HOME: home, GL_PACK: examplePack, GL_TWITCH_IRC: ircUrl },
  });
}

async function connectGame(): Promise<WebSocket> {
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
  return game;
}

test.afterEach(async () => {
  await stopApp(app);
  viewers = undefined;
  await new Promise((r) => irc.close(r));
});

test("streamer mode: Twitch chat votes, the overlay shows it, the streamer's answer counts", async () => {
  await launch({ streamerMode: true, streamerChannel: 'https://twitch.tv/E2E_Streamer' });
  const main = await windowTitled('Game Learning');
  const overlay = await windowTitled('Game Learning overlay');
  const game = await connectGame();
  await expect(main.getByText(/Connected to Test Game/)).toBeVisible();

  // Read-only and anonymous: a justinfan nick, the channel from the link, nothing posted.
  await expect.poll(() => fromApp.some((l) => l === 'JOIN #e2e_streamer')).toBe(true);
  expect(fromApp.some((l) => /^NICK justinfan\d+$/.test(l))).toBe(true);
  expect(fromApp.join('\n')).not.toMatch(/PASS|PRIVMSG/);

  // Chat votes on multiple choice and true/false: die until one comes (the pack has all kinds).
  const panel = overlay.locator('.chat-panel');
  for (let i = 0; i < 12 && !(await panel.isVisible()); i++) {
    game.send(
      JSON.stringify({
        type: 'event',
        id: `d${i}`,
        name: 'player.died',
        at: new Date().toISOString(),
      }),
    );
    await expect(overlay.locator('.card .prompt')).toBeVisible();
    await overlay.waitForTimeout(400);
    if (!(await panel.isVisible())) await overlay.locator('.card .later').last().click();
  }
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('twitch.tv/e2e_streamer');

  say('Ann', '1');
  say('Bob', '!1');
  say('Cat', 'B');
  say('Ann', '2'); // a second vote does not count
  await expect(panel.locator('.chat-bar').first()).toContainText('2 · 67%');
  await expect(panel.locator('.chat-bar').nth(1)).toContainText('1 · 33%');
  await expect(panel).toContainText('3 votes');

  // The streamer answers; chat's result shows next to the feedback.
  await overlay.locator('.card .choice:not(.submit)').first().click();
  await expect(overlay.locator('.card .verdict')).toBeVisible();
  await expect(panel.locator('.chat-line').first()).toContainText(/Chat was (right|wrong)/);
  await expect(panel).toContainText(/Chat score: [01]\/1/);
  game.close();
});
