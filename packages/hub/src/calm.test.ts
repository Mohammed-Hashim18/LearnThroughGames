import type { Question } from '@game-learning/content';
import { Engine, MemoryProgressStore } from '@game-learning/core';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { DEFAULT_TRIGGERS, mechanicsFor, pacingFrom, type Triggers } from './create.ts';
import { Hub } from './server.ts';
import { DEFAULT_SETTINGS, TEMPLATES } from './settings.ts';

// Calm-moment timing end to end: a game that reports player.calm / player.busy over the
// WebSocket, the real moments (mechanicsFor) and pacing (pacingFrom), and a screen.

const questions: Question[] = [
  {
    id: 'q1',
    type: 'true-false',
    factIds: ['f1'],
    prompt: 'The cell is the unit of life.',
    answer: true,
    explanation: '',
    difficulty: 1,
  },
];

const MIN = 60_000;
let hub: Hub | undefined;
afterEach(async () => {
  await hub?.stop();
  hub = undefined;
});

/** A hub that ticks every few ms on a clock the test moves forward. */
async function start(
  triggers: Partial<Triggers>,
  pacing: Parameters<typeof pacingFrom>[0],
  cooldownSeconds = 30,
) {
  let now = Date.parse('2026-11-28T12:00:00Z');
  const engine = new Engine({
    pack: { id: 'p', title: 'P', language: 'en' },
    questions,
    store: new MemoryProgressStore(),
    mechanics: mechanicsFor({ ...DEFAULT_TRIGGERS, ...triggers }, cooldownSeconds),
    rewards: { xpForCorrect: 10, effects: [] },
    clock: () => new Date(now),
    pacing: pacingFrom(pacing),
  });
  hub = new Hub({ engine, port: 0, discoveryPath: false, tickMs: 5 });
  await hub.start();
  const h = hub;

  const open = async (hello: Record<string, unknown>) => {
    const socket = new WebSocket(`ws://127.0.0.1:${h.port}/`);
    const inbox: Record<string, unknown>[] = [];
    socket.on('message', (raw) => inbox.push(JSON.parse(String(raw))));
    await new Promise((resolve, reject) => {
      socket.once('open', resolve);
      socket.once('error', reject);
    });
    socket.send(JSON.stringify({ protocol: '1', token: h.token, ...hello, type: 'hello' }));
    return { socket, inbox, send: (m: unknown) => socket.send(JSON.stringify(m)) };
  };
  const screen = await open({ role: 'client', client: { id: 'ui', name: 'UI', version: '0' } });
  const game = await open({
    role: 'game',
    integration: { id: 'hk', name: 'HK', version: '0' },
    game: { id: 'hk', name: 'HK' },
    capabilities: {
      events: ['player.died', 'area.entered', 'player.calm', 'player.busy'],
      effects: [],
    },
  });
  await settle();

  let n = 0;
  return {
    advance: async (ms: number) => {
      now += ms;
      await settle();
    },
    event: async (name: string) => {
      game.send({ type: 'event', id: `e${++n}`, name, at: new Date(now).toISOString() });
      await settle();
    },
    /** Questions the screen got since the last call. */
    questions: () => take(screen.inbox, 'challenge'),
    notices: () => take(screen.inbox, 'notice'),
    /**
     * Waits until at least `count` messages of this type came (a busy machine can take longer
     * than settle()), then takes them.
     */
    arrived: async (type: 'challenge' | 'notice', count = 1) => {
      for (let i = 0; i < 300 && screen.inbox.filter((m) => m.type === type).length < count; i++) {
        await new Promise((r) => setTimeout(r, 10));
      }
      return take(screen.inbox, type);
    },
    later: async (challenge: Record<string, unknown>) => {
      screen.send({ type: 'dismiss', challengeId: challenge.id });
      await settle();
    },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 150));
function take(inbox: Record<string, unknown>[], type: string) {
  const found = inbox.filter((m) => m.type === type);
  inbox.splice(0, inbox.length, ...inbox.filter((m) => m.type !== type));
  return found;
}

describe('calm moments over the protocol', () => {
  it('timer while busy: no question; calm: the question comes', async () => {
    const t = await start({ askOnDeath: false, askAtBench: false, askEveryMinutes: 1 }, {});
    await t.event('player.busy');
    await t.advance(MIN);
    expect(t.questions()).toHaveLength(0);
    await t.advance(10_000);
    expect(t.questions()).toHaveLength(0);
    await t.event('player.calm');
    expect(await t.arrived('challenge')).toMatchObject([{ reason: 'timer' }]);
  });

  it('dropped after calmMaxWaitSeconds', async () => {
    const t = await start(
      { askOnDeath: false, askAtBench: false, askEveryMinutes: 1 },
      { calmMaxWaitSeconds: 30 },
    );
    await t.event('player.busy');
    await t.advance(MIN); // the timer fires, the question waits
    await t.advance(31_000); // too long: dropped
    await t.event('player.calm');
    expect(t.questions()).toHaveLength(0);
  });

  it('a new area waits for calm; a death does not', async () => {
    const t = await start({ askOnNewArea: true }, {}, 0);
    await t.event('player.busy');
    await t.event('area.entered');
    expect(t.questions()).toHaveLength(0);
    await t.event('player.died');
    const [death] = await t.arrived('challenge');
    expect(death).toMatchObject({ reason: 'player.died' });
  });

  it('stops at maxQuestionsPerHour', async () => {
    const t = await start({}, { maxQuestionsPerHour: 2 }, 0);
    for (let i = 0; i < 3; i++) {
      await t.event('player.died');
      // The third must not come: a short look, not a wait for it.
      const [q] = i < 2 ? await t.arrived('challenge') : t.questions();
      if (i < 2) {
        expect(q).toMatchObject({ reason: 'player.died' });
        await t.later(q as Record<string, unknown>);
      } else expect(q).toBeUndefined();
      await t.advance(MIN);
    }
  });

  it('backs off after "Later" three times and says so once', async () => {
    const t = await start({}, { backOffOnSkip: true }, 60);
    for (let i = 0; i < 3; i++) {
      await t.event('player.died');
      const [q] = await t.arrived('challenge');
      expect(q).toBeDefined();
      await t.later(q as Record<string, unknown>);
      await t.advance(MIN);
    }
    expect(await t.arrived('notice')).toMatchObject([{ kind: 'back-off', language: 'en' }]);
    // The 60 s death cooldown is now 120 s: one minute after the last question, nothing.
    await t.event('player.died');
    expect(t.questions()).toHaveLength(0);
    await t.advance(MIN);
    await t.event('player.died');
    expect(await t.arrived('challenge')).toHaveLength(1);
  });
});

describe('pacing settings', () => {
  it('have gentle defaults and reach the engine in ms', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      waitForCalm: true,
      calmMaxWaitSeconds: 60,
      calmFallback: 'drop',
      calmAfterHitSeconds: 4,
      maxQuestionsPerHour: 20,
      backOffOnSkip: true,
    });
    expect(pacingFrom({ calmMaxWaitSeconds: 90, calmFallback: 'ask' })).toMatchObject({
      calmMaxWaitMs: 90_000,
      calmFallback: 'ask',
    });
  });

  it('presets: hardcore has no cap and no back-off; the child preset asks the least', () => {
    expect(TEMPLATES.hardcore.settings).toMatchObject({
      maxQuestionsPerHour: 0,
      backOffOnSkip: false,
    });
    const caps = Object.values(TEMPLATES).map(
      (t) =>
        (t.settings as { maxQuestionsPerHour?: number }).maxQuestionsPerHour ??
        DEFAULT_SETTINGS.maxQuestionsPerHour,
    );
    expect(Math.min(...caps.filter((c) => c > 0))).toBe(
      TEMPLATES.child.settings.maxQuestionsPerHour,
    );
  });
});
