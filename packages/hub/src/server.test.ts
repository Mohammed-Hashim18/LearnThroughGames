import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Question } from '@game-learning/content';
import { DeathRecovery, Engine, MemoryProgressStore } from '@game-learning/core';
import type { HubToClient } from '@game-learning/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { Hub } from './server.ts';

const questions: Question[] = [
  {
    id: 'q1',
    type: 'true-false',
    factIds: ['f1'],
    prompt: 'الخلية وحدة بناء الكائن الحي.',
    answer: true,
    explanation: 'صحيح.',
    difficulty: 1,
  },
];

let hub: Hub | undefined;
afterEach(async () => {
  await hub?.stop();
  hub = undefined;
});

async function startHub(
  options: {
    inGameQuestions?: boolean;
    onFeedback?: (f: { correct: boolean }) => void;
    daily?: { xp: number; reviewSize: number; shields: boolean };
  } = {},
) {
  const { onFeedback, ...engineOptions } = options;
  const engine = new Engine({
    ...engineOptions,
    pack: { id: 'p', title: 'P', language: 'ar' },
    questions,
    store: new MemoryProgressStore(),
    mechanics: [new DeathRecovery({ cooldownMs: 0 })],
    rewards: { xpForCorrect: 10, effects: [{ name: 'currency.grant', amount: 50 }] },
  });
  hub = new Hub({
    engine,
    port: 0,
    discoveryPath: false,
    allowedOrigins: ['app://overlay'],
    ...(onFeedback ? { onFeedback } : {}),
  });
  await hub.start();
  return hub;
}

/** Opens a socket, sends hello and collects every message it receives. */
async function connect(h: Hub, hello: Record<string, unknown>, origin?: string) {
  const socket = new WebSocket(`ws://127.0.0.1:${h.port}/`, origin ? { origin } : {});
  const inbox: Record<string, unknown>[] = [];
  socket.on('message', (raw) => inbox.push(JSON.parse(String(raw))));
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  socket.send(JSON.stringify({ protocol: '1', token: h.token, ...hello, type: 'hello' }));
  // Up to 3 s by default: a busy test machine can be slow. Checks that something does NOT come
  // pass a shorter wait.
  const next = async (type: string, waitMs = 3_000) => {
    for (let i = 0; i < waitMs / 10; i++) {
      const index = inbox.findIndex((m) => m.type === type);
      if (index >= 0) return inbox.splice(index, 1)[0] as Record<string, unknown>;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`no "${type}" message`);
  };
  return { socket, next, send: (m: unknown) => socket.send(JSON.stringify(m)) };
}

const gameHello = {
  role: 'game',
  integration: { id: 'sim', name: 'Sim', version: '0' },
  game: { id: 'sim', name: 'Sim' },
  capabilities: { events: ['player.died'], effects: ['currency.grant'] },
};
const clientHello = { role: 'client', client: { id: 'ui', name: 'UI', version: '0' } };

describe('Hub', () => {
  it('runs the full loop: death → question → answer → feedback → in-game reward', async () => {
    const h = await startHub();
    const client = await connect(h, clientHello);
    await client.next('welcome');
    const game = await connect(h, gameHello);
    await game.next('welcome');

    game.send({ type: 'event', id: 'e1', name: 'player.died', at: new Date().toISOString() });
    const challenge = (await client.next('challenge')) as Extract<
      HubToClient,
      { type: 'challenge' }
    >;
    expect(challenge.view.prompt).toBe('الخلية وحدة بناء الكائن الحي.');

    client.send({
      type: 'answer',
      challengeId: challenge.id,
      answer: { kind: 'boolean', value: true },
    });
    expect(await client.next('feedback')).toMatchObject({ correct: true });
    const effect = await game.next('effect');
    expect(effect).toMatchObject({ name: 'currency.grant', params: { amount: 50 } });

    game.send({ type: 'effect.result', effectId: effect.id, status: 'applied' });
    expect(await client.next('reward')).toMatchObject({
      name: 'currency.grant',
      status: 'applied',
    });
    client.socket.close();
    game.socket.close();
  });

  it('live voice: the game talk button reaches screens; the companion voice reaches games; "quiz me" asks', async () => {
    const h = await startHub();
    const game = await connect(h, gameHello);
    await game.next('welcome');
    const client = await connect(h, clientHello);
    await client.next('welcome');
    game.send({ type: 'event', id: 't1', name: 'voice.talk', at: new Date().toISOString() });
    expect(await client.next('talk')).toEqual({ type: 'talk' });
    client.send({ type: 'companion.voice', speaking: true });
    expect(await game.next('companion.voice')).toEqual({ type: 'companion.voice', speaking: true });
    client.send({ type: 'request', what: 'question' });
    expect(await client.next('challenge')).toMatchObject({ reason: 'player.asked' });
    client.socket.close();
    game.socket.close();
  });

  it('tells the app after every graded answer (onFeedback, for a live knowledge map)', async () => {
    const graded: boolean[] = [];
    const h = await startHub({ onFeedback: (f) => graded.push(f.correct) });
    const client = await connect(h, clientHello);
    await client.next('welcome');
    const game = await connect(h, gameHello);
    await game.next('welcome');
    game.send({ type: 'event', id: 'e1', name: 'player.died', at: new Date().toISOString() });
    const challenge = await client.next('challenge');
    client.send({
      type: 'answer',
      challengeId: challenge.id,
      answer: { kind: 'boolean', value: false },
    });
    await client.next('feedback');
    expect(graded).toEqual([false]);
    client.socket.close();
    game.socket.close();
  });

  it('rejects a wrong token', async () => {
    const h = await startHub();
    const peer = await connect(h, { ...clientHello, token: 'wrong' });
    expect(await peer.next('error')).toMatchObject({ code: 'unauthorized' });
  });

  it('rejects web pages from unknown origins but accepts the app origin', async () => {
    const h = await startHub();
    await expect(connect(h, clientHello, 'https://evil.example')).rejects.toThrow();
    const app = await connect(h, clientHello, 'app://overlay');
    await app.next('welcome');
    app.socket.close();
  });

  it('lets a game with its own UI (e.g. a console game server) show and answer questions', async () => {
    const h = await startHub();
    const game = await connect(h, {
      ...gameHello,
      capabilities: {
        ...gameHello.capabilities,
        surface: { kind: 'in-game', input: ['controller'] },
      },
    });
    await game.next('welcome');
    game.send({ type: 'event', id: 'e1', name: 'player.died', at: new Date().toISOString() });
    const challenge = (await game.next('challenge')) as { id: string };
    game.send({
      type: 'answer',
      challengeId: challenge.id,
      answer: { kind: 'boolean', value: true },
    });
    expect(await game.next('feedback')).toMatchObject({ correct: true });
    expect(await game.next('effect')).toMatchObject({ name: 'currency.grant' });
    game.socket.close();
  });

  it('tells screens when the game shows questions, and keeps them on screens when told to', async () => {
    const surfaceHello = {
      ...gameHello,
      capabilities: {
        ...gameHello.capabilities,
        surface: { kind: 'in-game', input: ['keyboard', 'controller'] },
      },
    };
    for (const inGameQuestions of [true, false]) {
      const h = await startHub({ inGameQuestions });
      const client = await connect(h, clientHello);
      await client.next('welcome');
      await client.next('state');
      const game = await connect(h, surfaceHello);
      await game.next('welcome');
      expect(await client.next('state')).toMatchObject({
        games: [{ integrationId: 'sim', showsChallenges: inGameQuestions }],
      });
      game.send({ type: 'event', id: 'e1', name: 'player.died', at: new Date().toISOString() });
      await client.next('challenge');
      if (inGameQuestions) {
        await game.next('challenge');
      } else {
        game.send({ type: 'answer', challengeId: 'x', answer: { kind: 'boolean', value: true } });
        expect(await game.next('error')).toMatchObject({ code: 'bad-message' });
      }
      client.socket.close();
      game.socket.close();
      await h.stop();
      hub = undefined;
    }
  });

  it('refuses answers from a game that did not declare a surface', async () => {
    const h = await startHub();
    const game = await connect(h, gameHello);
    await game.next('welcome');
    game.send({ type: 'answer', challengeId: 'x', answer: { kind: 'boolean', value: true } });
    expect(await game.next('error')).toMatchObject({ code: 'bad-message' });
    game.socket.close();
  });

  it('serves question audio only with the token, and only from the audio folder', async () => {
    const audioDir = mkdtempSync(join(tmpdir(), 'gl-audio-'));
    writeFileSync(join(audioDir, 'q1.wav'), 'RIFF-test');
    const holder: { hub?: Hub } = {};
    const engine = new Engine({
      pack: { id: 'p', title: 'P', language: 'ar' },
      questions,
      store: new MemoryProgressStore(),
      mechanics: [new DeathRecovery({ cooldownMs: 0 })],
      rewards: { xpForCorrect: 10, effects: [] },
      audioUrl: (id) => holder.hub?.audioUrl(id),
    });
    hub = new Hub({ engine, port: 0, discoveryPath: false, audioDir });
    holder.hub = hub;
    await hub.start();
    const base = `http://127.0.0.1:${hub.port}/audio`;

    const ok = await fetch(`${base}/q1.wav?token=${hub.token}`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('audio/wav');
    expect(await ok.text()).toBe('RIFF-test');
    expect((await fetch(`${base}/q1.wav?token=wrong`)).status).toBe(403);
    expect((await fetch(`${base}/missing.wav?token=${hub.token}`)).status).toBe(404);
    expect((await fetch(`${base}/..%2F..%2Fsecret.wav?token=${hub.token}`)).status).toBe(404);

    // The question message points at the audio.
    const client = await connect(hub, clientHello);
    const game = await connect(hub, gameHello);
    await game.next('welcome');
    game.send({ type: 'event', id: 'e1', name: 'player.died', at: new Date().toISOString() });
    const challenge = await client.next('challenge');
    expect(challenge.audioUrl).toBe(`${base}/q1.wav?token=${hub.token}`);
    client.socket.close();
    game.socket.close();
  });
});

describe('Hub daily review', () => {
  it('answers the screen that asked only, and tells every screen the new state', async () => {
    const h = await startHub({ daily: { xp: 20, reviewSize: 1, shields: true } });
    const phone = await connect(h, clientHello);
    await phone.next('welcome');
    const state = (await phone.next('state')) as Extract<HubToClient, { type: 'state' }>;
    expect(state.daily).toMatchObject({ answered: false, done: 0, needed: 1, xp: 20 });
    const other = await connect(h, clientHello);
    await other.next('welcome');
    await other.next('state');

    phone.send({ type: 'daily.ask' });
    const question = (await phone.next('daily.question')) as Extract<
      HubToClient,
      { type: 'daily.question' }
    >;
    expect(question).toMatchObject({ step: 0, steps: 1, xp: 20 });
    phone.send({ type: 'daily.answer', id: question.id, answer: { kind: 'boolean', value: true } });
    const feedback = await phone.next('daily.feedback');
    expect(feedback).toMatchObject({ correct: true, done: 1, needed: 1 });
    // The state after the answer (an earlier state may still be waiting in the inbox).
    let after = (await other.next('state')) as Extract<HubToClient, { type: 'state' }>;
    while (after.xp !== 20) after = (await other.next('state')) as typeof after;
    expect(after.daily).toMatchObject({ answered: true, correct: true, done: 1 });
    await expect(other.next('daily.question', 300)).rejects.toThrow();
    await expect(other.next('daily.feedback', 300)).rejects.toThrow();
  });
});

describe('Hub lessons', () => {
  it('sends a lesson at a bench and asks its question after lesson.done', async () => {
    const { BenchLesson } = await import('@game-learning/core');
    const engine = new Engine({
      pack: { id: 'p', title: 'P', language: 'ar' },
      questions,
      lessons: [
        {
          id: 'l1',
          unitId: 'u1',
          sourceLessonId: 'l1',
          title: 'الخلية',
          sections: [{ kind: 'explain', body: 'الخلية وحدة بناء الكائن الحي.', factIds: ['f1'] }],
          keyWords: [],
        },
      ] as never,
      store: new MemoryProgressStore(),
      mechanics: [new BenchLesson()],
      rewards: { xpForCorrect: 10, effects: [] },
    });
    hub = new Hub({ engine, port: 0, discoveryPath: false, tickMs: 0 });
    await hub.start();
    const client = await connect(hub, clientHello);
    await client.next('welcome');
    const game = await connect(hub, gameHello);
    await game.next('welcome');
    game.send({ type: 'event', id: 'b1', name: 'player.rested', at: new Date().toISOString() });
    const lesson = (await client.next('lesson')) as { id: string; title: string };
    expect(lesson.title).toBe('الخلية');
    client.send({ type: 'lesson.done', lessonId: lesson.id });
    expect(await client.next('challenge')).toMatchObject({ reason: 'player.rested' });
    client.socket.close();
    game.socket.close();
  });

  it('shows settings in a game menu and saves changes, refusing bad values', async () => {
    const engine = new Engine({
      pack: { id: 'p', title: 'P', language: 'ar' },
      questions,
      store: new MemoryProgressStore(),
      mechanics: [],
      rewards: { xpForCorrect: 10, effects: [] },
    });
    const values: Record<string, unknown> = { hints: 0 };
    hub = new Hub({
      engine,
      port: 0,
      discoveryPath: false,
      tickMs: 0,
      settingsMenu: {
        values: () => ({ ...values }),
        locked: () => false,
        set: (key, value) => {
          if (typeof value !== 'number') return false;
          values[key] = value;
          return true;
        },
      },
    });
    await hub.start();
    const game = await connect(hub, {
      ...gameHello,
      capabilities: { ...gameHello.capabilities, settingsMenu: true },
    });
    await game.next('welcome');
    expect(await game.next('settings')).toMatchObject({
      values: { hints: 0 },
      locked: false,
      language: 'ar',
    });
    game.send({ type: 'settings.set', key: 'hints', value: 2 });
    expect(await game.next('settings')).toMatchObject({ values: { hints: 2 } });
    game.send({ type: 'settings.set', key: 'hints', value: 'lots' });
    expect(await game.next('settings')).toMatchObject({ values: { hints: 2 } });
    // Settings changed in the app (applied live) reach the game's menu and its companion too.
    values.companionInGame = false;
    hub.reconfigure({ hints: 2 });
    expect(await game.next('settings')).toMatchObject({ values: { companionInGame: false } });
    game.socket.close();
  });

  it.each([
    [true, true],
    // Questions on the overlay: the overlay keeps the companion (the game gets nothing to react to).
    [false, undefined],
  ])('marks games that draw the companion (questions in the game: %s)', async (inGame, draws) => {
    const h = await startHub({ inGameQuestions: inGame });
    const client = await connect(h, clientHello);
    await client.next('welcome');
    const game = await connect(h, {
      ...gameHello,
      capabilities: {
        ...gameHello.capabilities,
        surface: { kind: 'in-game', input: ['keyboard'] },
        companion: true,
      },
    });
    await game.next('welcome');
    let state = (await client.next('state')) as { games: Record<string, unknown>[] };
    while (state.games.length === 0) {
      state = (await client.next('state')) as { games: Record<string, unknown>[] };
    }
    expect(state.games[0]?.drawsCompanion).toBe(draws);
    game.socket.close();
  });

  it('a game whose font cannot draw the pack still draws the companion and gets the questions for it', async () => {
    // The pack is Arabic; the game draws only English (Terraria).
    const h = await startHub();
    const client = await connect(h, clientHello);
    await client.next('welcome');
    const game = await connect(h, {
      ...gameHello,
      capabilities: {
        ...gameHello.capabilities,
        surface: { kind: 'in-game', input: ['keyboard'], languages: ['en'] },
        companion: true,
      },
    });
    await game.next('welcome');
    let state = (await client.next('state')) as { games: Record<string, unknown>[] };
    while (state.games.length === 0) {
      state = (await client.next('state')) as { games: Record<string, unknown>[] };
    }
    expect(state.games[0]).toMatchObject({ showsChallenges: false, drawsCompanion: true });
    game.send({ type: 'event', id: 'e1', name: 'player.died', at: new Date().toISOString() });
    // The overlay shows the card; the game gets the same question for the companion's mood.
    const shown = (await client.next('challenge')) as { id: string };
    expect(await game.next('challenge')).toMatchObject({ id: shown.id });
    game.socket.close();
  });

  it('rejects start() when the port is busy, so the app can pick a free one', async () => {
    const first = await startHub();
    const engine = new Engine({
      pack: { id: 'p', title: 'P', language: 'ar' },
      questions,
      store: new MemoryProgressStore(),
      mechanics: [],
      rewards: { xpForCorrect: 10, effects: [] },
    });
    const second = new Hub({ engine, port: first.port, discoveryPath: false, tickMs: 0 });
    await expect(second.start()).rejects.toMatchObject({ code: 'EADDRINUSE' });
  });
});
