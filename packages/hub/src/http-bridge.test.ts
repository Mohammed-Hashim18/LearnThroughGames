import type { Question } from '@game-learning/content';
import { BenchLesson, DeathRecovery, Engine, MemoryProgressStore } from '@game-learning/core';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { SESSION_HEADER } from './http-bridge.ts';
import { Hub, type HubOptions } from './server.ts';

const questions: Question[] = [
  {
    id: 'q1',
    type: 'true-false',
    factIds: ['f1'],
    prompt: 'The Sun is a star.',
    answer: true,
    explanation: 'It is the nearest star.',
    difficulty: 1,
  },
];

let hub: Hub | undefined;
afterEach(async () => {
  await hub?.stop();
  hub = undefined;
});

async function startHub(options: Partial<HubOptions> = {}, engineOptions = {}) {
  const engine = new Engine({
    pack: { id: 'p', title: 'P', language: 'en' },
    questions,
    store: new MemoryProgressStore(),
    mechanics: [new DeathRecovery({ cooldownMs: 0 })],
    rewards: {
      xpForCorrect: 10,
      effects: [
        { name: 'currency.grant', amount: 50 },
        { name: 'health.restore', amount: 4 },
      ],
    },
    ...engineOptions,
  });
  hub = new Hub({
    engine,
    port: 0,
    discoveryPath: false,
    tickMs: 0,
    allowedOrigins: ['app://overlay'],
    ...options,
  });
  await hub.start();
  return hub;
}

type Message = Record<string, unknown> & { type: string };

/** The hello a Luanti mod sends (see integrations/luanti/mods/game_learning/hub.lua). */
const luantiHello = (token: string) => ({
  type: 'hello',
  protocol: '1',
  role: 'game',
  token,
  integration: { id: 'luanti', name: 'Luanti mod', version: '0.1.0' },
  game: { id: 'luanti', name: 'Luanti' },
  capabilities: {
    events: ['play.started', 'player.died', 'player.rested', 'area.entered'],
    effects: ['currency.grant', 'health.restore', 'message.show'],
    surface: {
      kind: 'in-game',
      input: ['keyboard', 'mouse'],
      questionKinds: ['multiple-choice', 'true-false', 'typed', 'ordering', 'matching'],
    },
  },
});

/**
 * A fake Luanti-like game: plain HTTP requests only (like core.request_http_api), JSON bodies,
 * the token in a header and the session id from "welcome".
 */
class FakeLuanti {
  session = '';
  readonly inbox: Message[] = [];
  constructor(
    readonly base: string,
    readonly token: string,
  ) {}

  async request(path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(`${this.base}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        authorization: `Bearer ${this.token}`,
        [SESSION_HEADER]: this.session,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = (await res.json()) as { messages: Message[] };
    this.inbox.push(...json.messages);
    return { status: res.status, messages: json.messages };
  }

  async hello(hello: unknown = luantiHello(this.token)) {
    const reply = await this.request('/game/hello', hello);
    const welcome = reply.messages.find((m) => m.type === 'welcome');
    if (welcome) this.session = String(welcome.sessionId);
    return reply;
  }

  poll() {
    return this.request('/game/poll');
  }

  event(name: string, id: string = crypto.randomUUID()) {
    return this.request('/game/event', { type: 'event', id, name, at: new Date().toISOString() });
  }

  /** Takes the first message of this type from what arrived so far, polling for more if needed. */
  async next(type: string): Promise<Message> {
    for (let i = 0; i < 50; i++) {
      const index = this.inbox.findIndex((m) => m.type === type);
      if (index >= 0) return this.inbox.splice(index, 1)[0] as Message;
      await this.poll();
    }
    throw new Error(`no "${type}" message`);
  }
}

function luanti(h: Hub) {
  return new FakeLuanti(`http://127.0.0.1:${h.port}`, h.token);
}

describe('HTTP bridge for games without WebSockets', () => {
  it('runs the full Luanti loop: death → question → answer → feedback → effect → reward', async () => {
    const h = await startHub();
    // A screen (the overlay) sees the same thing as with a WebSocket game.
    const screen = new WebSocket(`ws://127.0.0.1:${h.port}/`);
    const seen: Message[] = [];
    screen.on('message', (raw) => seen.push(JSON.parse(String(raw))));
    await new Promise((r) => screen.once('open', r));
    screen.send(
      JSON.stringify({
        type: 'hello',
        protocol: '1',
        role: 'client',
        token: h.token,
        client: { id: 'ui', name: 'UI', version: '0' },
      }),
    );

    const game = luanti(h);
    const hello = await game.hello();
    expect(hello.status).toBe(200);
    expect(game.session).toMatch(/^[0-9a-f-]{36}$/);

    await game.event('player.died');
    const challenge = await game.next('challenge');
    expect(challenge).toMatchObject({
      reason: 'player.died',
      view: { kind: 'true-false', prompt: 'The Sun is a star.' },
    });

    const answered = await game.request('/game/answer', {
      type: 'answer',
      challengeId: challenge.id,
      answer: { kind: 'boolean', value: true },
    });
    expect(answered.status).toBe(200);
    // Feedback and the effects come back in the answer's own reply.
    const feedback = answered.messages.find((m) => m.type === 'feedback');
    expect(feedback).toMatchObject({ correct: true, explanation: 'It is the nearest star.' });
    const effects = answered.messages.filter((m) => m.type === 'effect');
    expect(effects.map((e) => e.name).sort()).toEqual(['currency.grant', 'health.restore']);

    for (const effect of effects) {
      const result = await game.request('/game/effect-result', {
        type: 'effect.result',
        effectId: effect.id,
        status: 'applied',
      });
      expect(result.status).toBe(200);
    }
    const reward = await game.next('reward');
    expect(reward).toMatchObject({ status: 'applied' });

    // The screen got the state with the game, the question and the rewards too.
    await expect.poll(() => seen.some((m) => m.type === 'reward')).toBe(true);
    const state = seen.filter((m) => m.type === 'state').at(-1) as unknown as {
      games: { integrationId: string; showsChallenges: boolean }[];
    };
    expect(state.games).toEqual([
      expect.objectContaining({ integrationId: 'luanti', showsChallenges: true }),
    ]);
    screen.close();
  });

  it('returns what a request caused at once, and never repeats a polled message', async () => {
    const h = await startHub();
    const game = luanti(h);
    await game.hello();
    const died = await game.event('player.died');
    expect(died.messages.map((m) => m.type)).toEqual(['challenge']);
    expect((await game.poll()).messages).toEqual([]);
  });

  it('only sends kinds the game can draw (its questionKinds)', async () => {
    const typed = { ...questions[0], id: 'q-typed', type: 'typed', answer: 'star' };
    const h = await startHub({}, { questions: [typed, questions[0]] as unknown as Question[] });
    const game = luanti(h);
    const hello = luantiHello(h.token);
    hello.capabilities.surface.questionKinds = ['true-false'];
    await game.hello(hello);
    for (let i = 0; i < 4; i++) {
      await game.event('player.died');
      const challenge = await game.next('challenge');
      expect(challenge.view).toMatchObject({ kind: 'true-false' });
      await game.request('/game/answer', { type: 'dismiss', challengeId: challenge.id });
    }
  });

  it('sends a lesson and asks its question after lesson.done', async () => {
    const h = await startHub(
      {},
      {
        lessons: [
          {
            id: 'l1',
            unitId: 'u1',
            sourceLessonId: 'l1',
            title: 'Stars',
            sections: [{ kind: 'explain', body: 'The Sun is a star.', factIds: ['f1'] }],
            keyWords: [],
          },
        ],
        mechanics: [new BenchLesson()],
      },
    );
    const game = luanti(h);
    await game.hello();
    await game.event('player.rested');
    const lesson = await game.next('lesson');
    expect(lesson.title).toBe('Stars');
    await game.request('/game/answer', { type: 'lesson.done', lessonId: lesson.id });
    expect(await game.next('challenge')).toMatchObject({ reason: 'player.rested' });
  });

  it('ignores a repeated event id, like the WebSocket path', async () => {
    const h = await startHub();
    const game = luanti(h);
    await game.hello();
    await game.event('player.died', 'same');
    const challenge = await game.next('challenge');
    await game.request('/game/answer', {
      type: 'dismiss',
      challengeId: challenge.id,
    });
    await game.event('player.died', 'same');
    await game.poll();
    expect(game.inbox.some((m) => m.type === 'challenge')).toBe(false);
  });

  it('refuses a wrong token, a bad hello and an old protocol', async () => {
    const h = await startHub();
    const game = luanti(h);
    const wrong = await game.hello(luantiHello('wrong'));
    expect(wrong.status).toBe(401);
    expect(wrong.messages[0]).toMatchObject({ type: 'error', code: 'unauthorized' });

    const client = await game.hello({ ...luantiHello(h.token), role: 'client' });
    expect(client.status).toBe(400);
    expect(client.messages[0]).toMatchObject({ code: 'bad-message' });

    const old = await game.hello({ ...luantiHello(h.token), protocol: '0' });
    expect(old.status).toBe(400);
    expect(old.messages[0]).toMatchObject({ code: 'unsupported-protocol' });
  });

  it('needs the token and a live session after hello', async () => {
    const h = await startHub();
    const game = luanti(h);
    await game.hello();
    expect(
      (await game.request('/game/poll', undefined, { authorization: 'Bearer nope' })).status,
    ).toBe(401);
    expect((await game.request('/game/poll', undefined, { authorization: '' })).status).toBe(401);
    const unknown = await game.request('/game/poll', undefined, { [SESSION_HEADER]: 'gone' });
    expect(unknown.status).toBe(404);
    expect(unknown.messages[0]).toMatchObject({ type: 'error', code: 'unauthorized' });
    expect((await game.poll()).status).toBe(200);
  });

  it('validates messages with the protocol schemas and checks the route', async () => {
    const h = await startHub();
    const game = luanti(h);
    await game.hello();
    const bad = await game.request('/game/event', { type: 'event', id: 'x' });
    expect(bad.status).toBe(400);
    expect(bad.messages[0]).toMatchObject({ code: 'bad-message' });
    const misplaced = await game.request('/game/event', {
      type: 'effect.result',
      effectId: 'e',
      status: 'applied',
    });
    expect(misplaced.status).toBe(400);
    expect((await game.request('/game/nope', {})).status).toBe(404);
    expect((await game.request('/game/event')).status).toBe(405); // GET
  });

  it('accepts JSON only, small bodies only, and no web pages', async () => {
    const h = await startHub();
    const base = `http://127.0.0.1:${h.port}`;
    const asText = await fetch(`${base}/game/hello`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify(luantiHello(h.token)),
    });
    expect(asText.status).toBe(415);

    const notJson = await fetch(`${base}/game/hello`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{nope',
    });
    expect(notJson.status).toBe(400);

    const huge = await fetch(`${base}/game/hello`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...luantiHello(h.token), padding: 'x'.repeat(70 * 1024) }),
    });
    expect(huge.status).toBe(413);

    const fromPage = await fetch(`${base}/game/hello`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
      body: JSON.stringify(luantiHello(h.token)),
    });
    expect(fromPage.status).toBe(403);
  });

  it('refuses answers from a game without a surface, like the WebSocket path', async () => {
    const h = await startHub();
    const game = luanti(h);
    const hello = luantiHello(h.token) as Record<string, unknown> & {
      capabilities: Record<string, unknown>;
    };
    delete hello.capabilities.surface;
    await game.hello(hello);
    const reply = await game.request('/game/answer', {
      type: 'answer',
      challengeId: 'x',
      answer: { kind: 'boolean', value: true },
    });
    expect(reply.messages).toContainEqual(expect.objectContaining({ code: 'bad-message' }));
  });

  it('disconnects a game that stops polling', async () => {
    const logs: string[] = [];
    const h = await startHub({ httpGameTimeoutMs: 150, log: (m) => logs.push(m) });
    const game = luanti(h);
    await game.hello();
    await new Promise((r) => setTimeout(r, 400));
    expect(logs).toContain('hub: game disconnected: luanti');
    expect((await game.poll()).status).toBe(404);
    // Saying hello again starts a new session.
    expect((await game.hello()).status).toBe(200);
    expect((await game.poll()).status).toBe(200);
  });

  it('ends the old session when the same game says hello again, and on bye', async () => {
    const logs: string[] = [];
    const h = await startHub({ log: (m) => logs.push(m) });
    const first = luanti(h);
    await first.hello();
    const second = luanti(h);
    await second.hello();
    expect((await first.poll()).status).toBe(404);
    expect((await second.poll()).status).toBe(200);
    expect((await second.request('/game/bye', {})).status).toBe(200);
    expect((await second.poll()).status).toBe(404);
    expect(logs.filter((m) => m === 'hub: game disconnected: luanti')).toHaveLength(2);
  });

  it('gets settings like a WebSocket game when it shows a settings menu', async () => {
    const values: Record<string, unknown> = { hints: 0 };
    const h = await startHub({
      settingsMenu: {
        values: () => ({ ...values }),
        locked: () => false,
        set: (key, value) => {
          values[key] = value;
          return true;
        },
      },
    });
    const game = luanti(h);
    const hello = luantiHello(h.token) as ReturnType<typeof luantiHello> & {
      capabilities: { settingsMenu?: boolean };
    };
    hello.capabilities.settingsMenu = true;
    const reply = await game.hello(hello);
    expect(reply.messages.map((m) => m.type)).toEqual(['welcome', 'settings']);
    const set = await game.request('/game/message', {
      type: 'settings.set',
      key: 'hints',
      value: 2,
    });
    expect(set.messages[0]).toMatchObject({ type: 'settings', values: { hints: 2 } });
  });

  it('ends HTTP games when the hub stops', async () => {
    const logs: string[] = [];
    const h = await startHub({ log: (m) => logs.push(m) });
    await luanti(h).hello();
    await h.stop();
    hub = undefined;
    expect(logs).toContain('hub: game disconnected: luanti');
  });
});
