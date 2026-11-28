import type { Question } from '@game-learning/content';
import { Engine, MemoryProgressStore } from '@game-learning/core';
import { createRoom } from '@game-learning/core/race';
import type { HubToClient } from '@game-learning/protocol';
import { type CardKind, RACE_PROTOCOL, type RaceRulesPatch } from '@game-learning/protocol/race';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { Hub } from '../server.ts';
import type { RaceSocket } from './client.ts';
import { RaceLanHost } from './lan-host.ts';
import { joinTarget } from './net.ts';
import { RaceSession } from './session.ts';

// One true/false question: "true" is right, "false" is wrong.
const questions: Question[] = [
  {
    id: 'q1',
    type: 'true-false',
    factIds: ['f1'],
    prompt: 'Bones are hard.',
    answer: true,
    explanation: 'They are.',
    difficulty: 1,
  },
];
const SIM_EFFECTS = [
  'currency.grant',
  'health.restore',
  'message.show',
  'hollow-knight:soul.grant',
  'hollow-knight:darkness',
  'hollow-knight:soul.drain',
  'hollow-knight:slow',
];

let cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const fn of cleanup.reverse()) await fn();
  cleanup = [];
});

async function waitFor<T>(what: string, fn: () => T | undefined | false, ms = 8000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = fn();
    if (value) return value;
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** A hub with a fake game (simulator-like) and a screen that answers questions. */
async function player(name: string) {
  const engine = new Engine({
    pack: { id: 'p', title: 'P', language: 'en' },
    questions,
    store: new MemoryProgressStore(),
    mechanics: [],
    rewards: { xpForCorrect: 10, effects: [] },
  });
  const hub = new Hub({ engine, port: 0, discoveryPath: false, tickMs: 200 });
  await hub.start();
  cleanup.push(() => hub.stop());

  const open = async () => {
    const socket = new WebSocket(`ws://127.0.0.1:${hub.port}/`);
    await new Promise((resolve, reject) => {
      socket.once('open', resolve);
      socket.once('error', reject);
    });
    cleanup.push(() => socket.close());
    return socket;
  };
  // The game: applies every effect and says so.
  const game = await open();
  const effects: { name: string; params: Record<string, unknown> }[] = [];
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
      token: hub.token,
      integration: { id: 'simulator', name: 'Simulator', version: '0' },
      game: { id: 'simulator', name: 'Sim' },
      capabilities: { events: [], effects: SIM_EFFECTS },
    }),
  );
  // The screen.
  const screen = await open();
  const challenges: Extract<HubToClient, { type: 'challenge' }>[] = [];
  screen.on('message', (raw) => {
    const m = JSON.parse(String(raw)) as HubToClient;
    if (m.type === 'challenge') challenges.push(m);
  });
  screen.send(
    JSON.stringify({
      type: 'hello',
      protocol: '1',
      role: 'client',
      token: hub.token,
      client: { id: 'ui', name: 'UI', version: '0' },
    }),
  );
  await waitFor('game connected', () => engine.state().games.length > 0);

  const answer = (challengeId: string, right: boolean) =>
    screen.send(
      JSON.stringify({ type: 'answer', challengeId, answer: { kind: 'boolean', value: right } }),
    );
  /** Asks a normal question and answers it. */
  const answerQuestion = async (right: boolean) => {
    const before = challenges.length;
    hub.send(engine.askNow('test', { force: true }));
    const c = await waitFor('question', () => challenges[before]);
    answer(c.id, right);
  };
  return { name, hub, engine, effects, challenges, answer, answerQuestion };
}

/** random() that walks through n choices in order: 0, 1, …, n-1, 0, … */
function cycle(n: number) {
  let i = 0;
  return () => ((i++ % n) + 0.5) / n;
}

async function race(rules: RaceRulesPatch) {
  const a = await player('Ali');
  const b = await player('Sara');
  const host = await RaceSession.hostLan({
    hub: a.hub,
    name: 'Ali',
    rules: { askEverySeconds: 0, ...rules },
    lanPort: 0,
    lanHost: '127.0.0.1',
    // Deal the enabled cards in turn (deterministic, no flaky random hands).
    roomRandom: cycle(rules.cards?.length ?? 7),
  });
  cleanup.push(() => host.leave());
  const target = joinTarget({ link: `glrace://127.0.0.1:${host.info.port}/${host.info.code}` });
  if ('error' in target) throw new Error(target.error);
  const guest = RaceSession.join({ hub: b.hub, name: 'Sara' }, target);
  cleanup.push(() => guest.leave());
  await waitFor('both in the lobby', () => host.view.players.length === 2 && guest.view.me);
  guest.client.ready(true);
  await waitFor('ready', () => host.view.players[1]?.ready);
  host.client.start();
  await waitFor('racing', () => guest.view.phase === 'racing' && host.view.phase === 'racing');
  return { a, b, host, guest };
}

type Player = Awaited<ReturnType<typeof player>>;

/** Answers right and waits until the room counted it and the card (if any) arrived. */
async function counted(p: Player, session: RaceSession, index: number) {
  const before = session.view.players[index]?.right ?? 0;
  const hand = session.view.hand.length;
  await p.answerQuestion(true);
  await waitFor('counted', () => (session.view.players[index]?.right ?? 0) > before);
  await waitFor(
    'card',
    () => session.view.hand.length > hand || hand >= (session.view.rules?.handSize ?? 3),
  );
}

describe('Study race over the LAN host (two hubs, two games)', () => {
  it("join, start, a right answer gives a card, darkness → wrong defend → B's game gets it", async () => {
    const { a, b, host, guest } = await race({ cards: ['darkness'] });
    expect(guest.view.rules?.cards).toEqual(['darkness']);

    await a.answerQuestion(true);
    const card = await waitFor('a card', () => host.view.hand[0]);
    expect(card.kind).toBe('darkness');
    expect(guest.view.players[0]).toMatchObject({ name: 'Ali', right: 1, hand: 1 });

    host.client.play(1);
    const defend = await waitFor('defend question', () =>
      b.challenges.find((c) => c.reason === 'race.defend'),
    );
    expect(defend.timeLimitSeconds).toBe(10);
    expect(guest.view.defend).toMatchObject({ fromName: 'Ali', card: 'darkness' });
    // In-game banner on B (message.show).
    expect(
      await waitFor('banner', () =>
        b.effects.find((e) => e.name === 'message.show' && String(e.params.text).includes('Ali')),
      ),
    ).toBeTruthy();

    b.answer(defend.id, false);
    const effect = await waitFor("darkness in B's game", () =>
      b.effects.find((e) => e.name === 'hollow-knight:darkness'),
    );
    expect(effect.params).toEqual({ seconds: 10 });
    await waitFor('applied in the feed', () =>
      host.view.feed.find((f) => f.kind === 'applied' && f.toName === 'Sara'),
    );
    expect(a.effects.find((e) => e.name === 'hollow-knight:darkness')).toBeUndefined();
    // The defend answer did not count as a race answer.
    expect(host.view.players[1]).toMatchObject({ right: 0, answered: 0 });
  }, 20_000);

  it('a right defend cancels the sabotage', async () => {
    const { a, b, host, guest } = await race({ cards: ['soul-drain'] });
    await a.answerQuestion(true);
    await waitFor('card', () => host.view.hand[0]);
    host.client.play(1);
    const defend = await waitFor('defend', () =>
      b.challenges.find((c) => c.reason === 'race.defend'),
    );
    b.answer(defend.id, true);
    await waitFor('defended', () => guest.view.feed.find((f) => f.kind === 'defended'));
    expect(b.effects.find((e) => e.name === 'hollow-knight:soul.drain')).toBeUndefined();
    expect(guest.view.defend).toBeUndefined();
  }, 20_000);

  it('a ward blocks the sabotage; boosts reach the own game; the race ends at the goal', async () => {
    const { a, b, host, guest } = await race({
      cards: ['ward', 'darkness', 'geo'],
      goal: 30,
      handSize: 5,
      catchUp: false,
      sabotageCooldownSeconds: 0,
      targetCooldownSeconds: 0,
    });
    const has = (view: typeof host.view, kind: CardKind) => view.hand.find((c) => c.kind === kind);
    for (let i = 0; i < 25 && !(has(host.view, 'darkness') && has(guest.view, 'ward')); i++) {
      if (!has(host.view, 'darkness')) await counted(a, host, 0);
      if (!has(guest.view, 'ward')) await counted(b, guest, 1);
    }
    const ward = has(guest.view, 'ward');
    const dark = has(host.view, 'darkness');
    if (!ward || !dark) throw new Error('no ward/darkness dealt');
    guest.client.play(ward.id);
    await waitFor('ward up', () => host.view.players[1]?.ward);
    host.client.play(dark.id);
    await waitFor('blocked', () => guest.view.feed.find((f) => f.kind === 'blocked'));
    expect(b.challenges.find((c) => c.reason === 'race.defend')).toBeUndefined();
    expect(b.effects.find((e) => e.name === 'hollow-knight:darkness')).toBeUndefined();

    // A boost (geo) goes to the player's own game.
    for (let i = 0; i < 25 && !has(host.view, 'geo'); i++) {
      await counted(a, host, 0);
    }
    const geo = has(host.view, 'geo');
    if (geo) {
      host.client.play(geo.id);
      await waitFor("geo in A's game", () => a.effects.find((e) => e.name === 'currency.grant'));
    }

    // Race to the goal.
    const right = () => host.view.players[0]?.right ?? 0;
    while (host.view.phase === 'racing') {
      await a.answerQuestion(true);
      const before = right();
      await waitFor('counted', () => right() > before || host.view.phase === 'ended');
    }
    const ended = await waitFor('ended', () => guest.view.ended);
    expect(ended.winnerName).toBe('Ali');
    expect(ended.standings[0]).toMatchObject({ name: 'Ali', right: 30 });
    expect(host.view.ended?.learned).toEqual(['Bones are hard.']);
  }, 60_000);
});

describe('RaceLanHost security', () => {
  async function host(options: { allowAny?: boolean } = {}) {
    const lan = new RaceLanHost({ port: 0, host: '127.0.0.1', ...options });
    await lan.start();
    cleanup.push(() => lan.stop());
    return lan;
  }
  const attempt = (url: string, headers: Record<string, string> = {}) =>
    new Promise<number | 'open'>((resolve) => {
      const socket = new WebSocket(url, { headers });
      socket.once('open', () => {
        socket.close();
        resolve('open');
      });
      socket.once('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
      socket.once('error', () => resolve(0));
    });

  it('refuses a wrong code, browser pages, and guessers', async () => {
    const lan = await host();
    const base = `ws://127.0.0.1:${lan.port}`;
    expect(await attempt(`${base}/rooms/${lan.code}`)).toBe('open');
    expect(await attempt(`${base}/rooms/${lan.code.toLowerCase()}`)).toBe('open');
    expect(await attempt(`${base}/rooms/${lan.code}`, { origin: 'http://evil.example' })).toBe(403);
    expect(await attempt(`${base}/rooms/AAAAAA`)).toBe(404);
    for (let i = 0; i < 10; i++) await attempt(`${base}/rooms/CCCCCC`);
    // Too many guesses from this address: even the right code waits a minute.
    expect(await attempt(`${base}/rooms/${lan.code}`)).toBe(429);
  });

  it('runs the room: join gets a welcome with a token', async () => {
    const lan = await host();
    const socket = new WebSocket(`ws://127.0.0.1:${lan.port}/rooms/${lan.code}`);
    cleanup.push(() => socket.close());
    const inbox: { type: string }[] = [];
    socket.on('message', (raw) => inbox.push(JSON.parse(String(raw))));
    await new Promise((r) => socket.once('open', r));
    socket.send(
      JSON.stringify({
        type: 'race.join',
        protocol: RACE_PROTOCOL,
        code: lan.code,
        name: 'A',
        game: 'none',
        capabilities: [],
      }),
    );
    const welcome = await waitFor('welcome', () => inbox.find((m) => m.type === 'race.welcome'));
    expect(welcome).toMatchObject({ host: true });
    socket.send('{"type":"nope"}');
    await waitFor('error', () => inbox.find((m) => m.type === 'race.error'));
  });
});

describe('RaceClient reconnects with its token', () => {
  it('rejoins as the same player after the connection drops', async () => {
    const a = await player('Ali');
    const room = createRoom('ACDEFG');
    let conn = 0;
    const sockets: { close(): void }[] = [];
    // A fake socket wired straight to a room (no network).
    const factory = (): RaceSocket => {
      const id = `c${++conn}`;
      const handlers: Record<string, ((x?: unknown) => void)[]> = {};
      const emit = (event: string, x?: unknown) => {
        for (const h of handlers[event] ?? []) h(x);
      };
      let open = true;
      const socket = {
        send(data: string) {
          for (const o of room.handle(id, data, Date.now())) {
            if (o.to === id) queueMicrotask(() => open && emit('message', JSON.stringify(o.msg)));
          }
        },
        close() {
          if (!open) return;
          open = false;
          room.disconnect(id, Date.now());
          queueMicrotask(() => emit('close'));
        },
        on(event: string, listener: (x?: unknown) => void) {
          handlers[event] = [...(handlers[event] ?? []), listener];
          return socket;
        },
      };
      sockets.push(socket);
      queueMicrotask(() => emit('open'));
      return socket as RaceSocket;
    };
    const session = RaceSession.join(
      { hub: a.hub, name: 'Ali', socket: factory },
      { url: 'ws://fake/rooms/ACDEFG', code: 'ACDEFG', lan: true },
    );
    // Reconnect fast in the test.
    cleanup.push(() => session.client.close());
    const first = await waitFor('welcome', () => session.view.me);
    sockets[0]?.close();
    await waitFor('reconnecting', () => session.view.status === 'reconnecting');
    await waitFor('back', () => session.view.status === 'connected' && conn === 2, 5000);
    expect(session.view.me).toBe(first);
    expect(room.players()).toHaveLength(1);
    expect(room.players()[0]?.connected).toBe(true);
  });
});
