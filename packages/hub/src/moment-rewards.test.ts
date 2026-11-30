import type { Question } from '@game-learning/content';
import { Engine, EventQuestions, MemoryProgressStore } from '@game-learning/core';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { rewardRulesFor } from './create.ts';
import { Hub } from './server.ts';
import { DEFAULT_SETTINGS, type Settings, validSettings } from './settings.ts';

const questions: Question[] = [
  {
    id: 'q1',
    type: 'true-false',
    factIds: ['f1'],
    prompt: 'The cell is the unit of life.',
    answer: true,
    explanation: 'Yes.',
    difficulty: 1,
  },
];

const HK = [
  'currency.grant',
  'health.restore',
  'hollow-knight:soul.grant',
  'hollow-knight:shield',
  'hollow-knight:lifeblood',
];

let hub: Hub | undefined;
afterEach(async () => {
  await hub?.stop();
  hub = undefined;
});

/** A hub with the reward rules made from the settings, as the app does. */
async function startHub(settings: Partial<Settings> = {}) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const engine = new Engine({
    pack: { id: 'p', title: 'P', language: 'en' },
    questions,
    store: new MemoryProgressStore(),
    // Every moment asks at once (the app's own cooldowns would slow the test down).
    mechanics: [
      new EventQuestions({
        id: 'all',
        events: ['player.died', 'player.rested', 'boss.started', 'area.entered'],
        cooldownMs: 0,
      }),
    ],
    rewards: rewardRulesFor({
      // The streak bonus would double every 3rd answer; these tests look at the moments alone.
      streakBonus: false,
      currencyReward: s.currencyReward,
      rewardsInGame: s.rewardsInGame,
      companionPowers: s.companionPowers,
      momentRewards: {
        onDeath: s.rewardOnDeath,
        beforeBoss: s.rewardBeforeBoss,
        atBench: s.rewardAtBench,
        streakLifeblood: s.rewardStreakLifeblood,
        lifebloodMasks: s.lifebloodMasks,
      },
    }),
  });
  hub = new Hub({ engine, port: 0, discoveryPath: false });
  await hub.start();
  return hub;
}

async function connect(h: Hub, hello: Record<string, unknown>) {
  const socket = new WebSocket(`ws://127.0.0.1:${h.port}/`);
  const inbox: Record<string, unknown>[] = [];
  socket.on('message', (raw) => inbox.push(JSON.parse(String(raw))));
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  socket.send(JSON.stringify({ protocol: '1', token: h.token, ...hello, type: 'hello' }));
  const next = async (type: string) => {
    for (let i = 0; i < 200; i++) {
      const index = inbox.findIndex((m) => m.type === type);
      if (index >= 0) return inbox.splice(index, 1)[0] as Record<string, unknown>;
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error(`no "${type}" message`);
  };
  return { socket, inbox, next, send: (m: unknown) => socket.send(JSON.stringify(m)) };
}

/** A fake Hollow Knight (applies every effect) and a screen, both connected. */
async function play(settings: Partial<Settings> = {}) {
  const h = await startHub(settings);
  const screen = await connect(h, {
    role: 'client',
    client: { id: 'ui', name: 'UI', version: '0' },
  });
  await screen.next('welcome');
  const game = await connect(h, {
    role: 'game',
    integration: { id: 'hk', name: 'HK', version: '0' },
    game: { id: 'hk', name: 'HK' },
    capabilities: {
      events: ['player.died', 'player.rested', 'boss.started', 'area.entered'],
      effects: HK,
    },
  });
  await game.next('welcome');
  let n = 0;
  /** The game reports `event`; the player answers right; returns the effects and the rewards shown. */
  const moment = async (event: string) => {
    game.send({ type: 'event', id: `e${++n}`, name: event, at: new Date().toISOString() });
    const challenge = await screen.next('challenge');
    screen.send({
      type: 'answer',
      challengeId: challenge.id,
      answer: { kind: 'boolean', value: true },
    });
    await screen.next('feedback');
    await new Promise((r) => setTimeout(r, 30));
    const effects = game.inbox.filter((m) => m.type === 'effect');
    game.inbox.length = 0;
    for (const effect of effects) {
      game.send({ type: 'effect.result', effectId: effect.id, status: 'applied' });
    }
    const rewards = [];
    for (const _ of effects) rewards.push(await screen.next('reward'));
    return {
      effects: effects.map((e) => [e.name, e.params]),
      lines: rewards.flatMap((r) => (r.line ? [r.line] : [])),
    };
  };
  return { moment, close: () => [screen.socket.close(), game.socket.close()] };
}

describe('Rewards that fit the moment, through the hub', () => {
  it('gives each moment its own reward with the default settings', async () => {
    const { moment, close } = await play();
    expect(await moment('player.died')).toEqual({
      effects: [
        ['currency.grant', { amount: 25 }],
        ['hollow-knight:soul.grant', { amount: 99 }],
      ],
      lines: ['respawn'],
    });
    expect(await moment('boss.started')).toEqual({
      effects: [
        ['currency.grant', { amount: 25 }],
        ['hollow-knight:shield', { amount: 8 }],
        ['hollow-knight:soul.grant', { amount: 33 }],
      ],
      lines: ['boss'],
    });
    // A bench already heals: no health, no powers.
    expect(await moment('player.rested')).toEqual({
      effects: [['currency.grant', { amount: 25 }]],
      lines: [],
    });
    expect(await moment('area.entered')).toEqual({
      effects: [
        ['currency.grant', { amount: 50 }],
        ['hollow-knight:soul.grant', { amount: 33 }],
        ['hollow-knight:shield', { amount: 5 }],
      ],
      lines: [],
    });
    // Fifth right answer in a row: one Lifeblood mask, on top of the moment's reward.
    expect(await moment('area.entered')).toEqual({
      effects: [
        ['currency.grant', { amount: 50 }],
        ['hollow-knight:soul.grant', { amount: 33 }],
        ['hollow-knight:shield', { amount: 5 }],
        ['hollow-knight:lifeblood', { masks: 1 }],
      ],
      lines: ['streak'],
    });
    close();
  });

  it('follows the settings: standard moments, two masks every 2 in a row', async () => {
    const { moment, close } = await play({
      rewardOnDeath: 'standard',
      rewardBeforeBoss: 'standard',
      rewardStreakLifeblood: 2,
      lifebloodMasks: 2,
      currencyReward: 30,
    });
    expect((await moment('player.died')).effects).toEqual([
      ['currency.grant', { amount: 30 }],
      ['hollow-knight:soul.grant', { amount: 33 }],
      ['hollow-knight:shield', { amount: 5 }],
    ]);
    expect((await moment('boss.started')).effects.at(-1)).toEqual([
      'hollow-knight:lifeblood',
      { masks: 2 },
    ]);
    close();
  });

  it('companion powers off: Geo only (the full Geo after a death), no Lifeblood', async () => {
    const { moment, close } = await play({ companionPowers: false, rewardStreakLifeblood: 1 });
    expect(await moment('player.died')).toEqual({
      effects: [['currency.grant', { amount: 50 }]],
      lines: [],
    });
    close();
  });
});

describe('moment reward settings', () => {
  it('have gentle defaults and keep bad values out', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      rewardOnDeath: 'respawn',
      rewardBeforeBoss: 'shield',
      rewardAtBench: 'calm',
      rewardStreakLifeblood: 5,
      lifebloodMasks: 1,
    });
    const log: string[] = [];
    expect(
      validSettings({ lifebloodMasks: 9, rewardOnDeath: 'revive', rewardStreakLifeblood: 0 }, (m) =>
        log.push(m),
      ),
    ).toEqual({ rewardStreakLifeblood: 0 });
    expect(log).toHaveLength(2);
  });
});
