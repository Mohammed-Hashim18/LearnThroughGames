import type { Question } from '@game-learning/content';
import type { Effect, GameEvent, GameHello, HubToClient } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { Engine, MemoryProgressStore, type Outbound } from './engine.ts';
import { EventQuestions } from './mechanics.ts';
import { HK_EFFECTS, MOMENTS, momentRewardTable, rewardsFor } from './rewards.ts';

const ALL_HK = ['currency.grant', HK_EFFECTS.soul, HK_EFFECTS.shield, HK_EFFECTS.lifeblood];

describe('momentRewardTable', () => {
  it('gives each moment its own reward by default', () => {
    const table = momentRewardTable({ currency: 50 });
    expect(table.effects).toEqual([
      { name: 'currency.grant', amount: 50 },
      { name: HK_EFFECTS.soul, amount: 33 },
      { name: HK_EFFECTS.shield, amount: 5 },
    ]);
    expect(table.moments[MOMENTS.death]).toEqual([
      { name: 'currency.grant', amount: 25 },
      { name: HK_EFFECTS.soul, amount: 99, fixed: true, line: 'respawn' },
    ]);
    expect(table.moments[MOMENTS.boss]).toEqual([
      { name: 'currency.grant', amount: 25 },
      { name: HK_EFFECTS.shield, amount: 8, line: 'boss' },
      { name: HK_EFFECTS.soul, amount: 33 },
    ]);
    // A bench already heals: XP and a small Geo, no powers.
    expect(table.moments[MOMENTS.bench]).toEqual([{ name: 'currency.grant', amount: 25 }]);
    expect(table.streak).toEqual({
      every: 5,
      effects: [
        { name: HK_EFFECTS.lifeblood, amount: 1, param: 'masks', fixed: true, line: 'streak' },
      ],
    });
  });

  it('each moment can go back to the standard reward', () => {
    const table = momentRewardTable({
      onDeath: 'standard',
      beforeBoss: 'standard',
      atBench: 'standard',
      streakLifeblood: 0,
    });
    expect(table.moments).toEqual({});
    expect(table.streak).toBeUndefined();
  });

  it('without the companion powers: Geo only, and death and boss give the full Geo', () => {
    const table = momentRewardTable({ currency: 40, companionPowers: false });
    expect(table.effects).toEqual([{ name: 'currency.grant', amount: 40 }]);
    expect(table.moments[MOMENTS.death]).toBeUndefined();
    expect(table.moments[MOMENTS.boss]).toBeUndefined();
    expect(table.moments[MOMENTS.bench]).toEqual([{ name: 'currency.grant', amount: 20 }]);
    expect(table.streak).toBeUndefined();
  });

  it('without rewards in the game: nothing', () => {
    expect(momentRewardTable({ rewardsInGame: false })).toEqual({ effects: [], moments: {} });
  });

  it('keeps Lifeblood masks between 1 and 3', () => {
    expect(momentRewardTable({ lifebloodMasks: 9 }).streak?.effects[0]?.amount).toBe(3);
    expect(momentRewardTable({ lifebloodMasks: 0 }).streak?.effects[0]?.amount).toBe(1);
  });
});

describe('rewardsFor', () => {
  const table = momentRewardTable({ currency: 50, streakLifeblood: 5 });
  it('uses the moment, or the standard reward for other reasons', () => {
    expect(rewardsFor(table, 'player.died', 1).map((r) => r.name)).toEqual([
      'currency.grant',
      HK_EFFECTS.soul,
    ]);
    expect(rewardsFor(table, 'timer', 1)).toEqual(table.effects);
    expect(rewardsFor(table, 'area.entered', 2)).toEqual(table.effects);
  });

  it('adds Lifeblood on every fifth right answer in a row', () => {
    expect(rewardsFor(table, 'timer', 4).map((r) => r.name)).not.toContain(HK_EFFECTS.lifeblood);
    expect(rewardsFor(table, 'timer', 5).map((r) => r.name)).toContain(HK_EFFECTS.lifeblood);
    expect(rewardsFor(table, 'player.rested', 10).map((r) => r.name)).toEqual([
      'currency.grant',
      HK_EFFECTS.lifeblood,
    ]);
  });
});

// ─── The engine with the moment table ───────────────────────────────────────

const question: Question = {
  id: 'q1',
  type: 'multiple-choice',
  factIds: ['f1'],
  prompt: 'ما وحدة بناء الكائن الحي؟',
  choices: ['الحجر', 'الخلية', 'العدسة'],
  answerIndex: 1,
  explanation: 'نعم.',
  difficulty: 1,
};

const hello = (effects: string[]): GameHello => ({
  type: 'hello',
  protocol: '1',
  role: 'game',
  token: 't',
  integration: { id: 'hk', name: 'HK', version: '0' },
  game: { id: 'hk', name: 'HK' },
  capabilities: {
    events: ['player.died', 'boss.started', 'player.rested', 'area.entered'],
    effects,
  },
});

function setup(
  options: {
    effects?: string[];
    settings?: Parameters<typeof momentRewardTable>[0];
    hints?: number;
    knowledgeBonus?: boolean;
  } = {},
) {
  let ids = 0;
  let events = 0;
  const store = new MemoryProgressStore();
  const engine = new Engine({
    random: () => 0,
    pack: { id: 'p', title: 'P', language: 'en' },
    questions: [question],
    store,
    hints: options.hints ?? 0,
    mechanics: [
      new EventQuestions({
        id: 'all',
        events: ['player.died', 'boss.started', 'player.rested', 'area.entered'],
        cooldownMs: 0,
      }),
    ],
    rewards: {
      xpForCorrect: 10,
      knowledgeBonus: options.knowledgeBonus ?? false,
      ...momentRewardTable({ currency: 50, ...options.settings }),
    },
    newId: () => `id${++ids}`,
  });
  engine.gameConnected(hello(options.effects ?? ALL_HK));
  const event = (name: string): GameEvent => ({
    type: 'event',
    id: `e${++events}`,
    name,
    at: new Date().toISOString(),
  });
  /** Asks for this reason, answers (right by default), and returns what the game is sent. */
  const answer = (reason: string, right = true) => {
    const asked = engine.handleGameEvent('hk', event(reason));
    const challenge = asked.find((o) => o.message.type === 'challenge')?.message;
    if (challenge?.type !== 'challenge') throw new Error('no challenge');
    const out = engine.handleAnswer({
      type: 'answer',
      challengeId: challenge.id,
      answer: { kind: 'choice', index: right ? 1 : 0 },
    });
    const effects = out.filter((o) => o.to === 'game').map((o) => o.message as Effect);
    return { challenge, out, effects };
  };
  return { engine, store, answer, event };
}

const effectsOf = (effects: Effect[]) => effects.map((e) => [e.name, e.params]);

describe('Engine: rewards that fit the moment', () => {
  it('after a death: full soul and half the Geo, with the respawn line', () => {
    const { answer } = setup();
    const { challenge, effects } = answer('player.died');
    expect(challenge.offer).toEqual([
      { kind: 'xp', name: 'xp', amount: 10 },
      { kind: 'effect', name: 'currency.grant', amount: 25 },
      { kind: 'effect', name: HK_EFFECTS.soul, amount: 99, line: 'respawn' },
    ]);
    expect(effectsOf(effects)).toEqual([
      ['currency.grant', { amount: 25 }],
      [HK_EFFECTS.soul, { amount: 99 }],
    ]);
  });

  it('before a boss: a shield for the fight, soul and half the Geo', () => {
    const { answer } = setup();
    expect(effectsOf(answer('boss.started').effects)).toEqual([
      ['currency.grant', { amount: 25 }],
      [HK_EFFECTS.shield, { amount: 8 }],
      [HK_EFFECTS.soul, { amount: 33 }],
    ]);
  });

  it('at a bench: XP and a small Geo, no health or powers', () => {
    const { answer, store } = setup({ effects: [...ALL_HK, 'health.restore'] });
    expect(effectsOf(answer('player.rested').effects)).toEqual([
      ['currency.grant', { amount: 25 }],
    ]);
    expect(store.xp).toBe(10);
  });

  it('other moments (a new area): the Geo and the powers as before', () => {
    const { answer } = setup();
    expect(effectsOf(answer('area.entered').effects)).toEqual([
      ['currency.grant', { amount: 50 }],
      [HK_EFFECTS.soul, { amount: 33 }],
      [HK_EFFECTS.shield, { amount: 5 }],
    ]);
  });

  it('five right in a row: one Lifeblood mask (param "masks"), on top of the moment', () => {
    const { answer } = setup();
    for (let i = 0; i < 4; i++) {
      expect(answer('area.entered').effects.map((e) => e.name)).not.toContain(HK_EFFECTS.lifeblood);
    }
    const fifth = answer('player.died');
    expect(fifth.challenge.offer.at(-1)).toEqual({
      kind: 'effect',
      name: HK_EFFECTS.lifeblood,
      amount: 1,
      line: 'streak',
    });
    expect(effectsOf(fifth.effects).at(-1)).toEqual([HK_EFFECTS.lifeblood, { masks: 1 }]);
    // The streak starts again: no Lifeblood on the sixth.
    expect(answer('area.entered').effects.map((e) => e.name)).not.toContain(HK_EFFECTS.lifeblood);
  });

  it('a wrong answer breaks the streak and gives nothing', () => {
    const { answer } = setup({ settings: { streakLifeblood: 2 } });
    answer('area.entered');
    expect(answer('area.entered', false).effects).toEqual([]);
    expect(answer('area.entered').effects.map((e) => e.name)).not.toContain(HK_EFFECTS.lifeblood);
    expect(answer('area.entered').effects.map((e) => e.name)).toContain(HK_EFFECTS.lifeblood);
  });

  it('only offers effects the game announced (a game without powers gets Geo)', () => {
    const { answer } = setup({ effects: ['currency.grant'] });
    expect(effectsOf(answer('player.died').effects)).toEqual([['currency.grant', { amount: 25 }]]);
  });

  it('respects companionPowers off: the full Geo after a death', () => {
    const { answer } = setup({ settings: { companionPowers: false } });
    expect(effectsOf(answer('player.died').effects)).toEqual([['currency.grant', { amount: 50 }]]);
  });

  it('a hinted right answer earns half (Lifeblood stays at least one mask)', () => {
    const { engine } = setup({ hints: 1, settings: { streakLifeblood: 1 } });
    const asked = engine.handleGameEvent('hk', {
      type: 'event',
      id: 'hinted',
      name: 'boss.started',
      at: new Date().toISOString(),
    });
    const challenge = asked[0]?.message;
    if (challenge?.type !== 'challenge') throw new Error('no challenge');
    engine.handleHintRequest(challenge.id);
    const out = engine.handleAnswer({
      type: 'answer',
      challengeId: challenge.id,
      answer: { kind: 'choice', index: 1 },
    });
    expect(effectsOf(out.filter((o) => o.to === 'game').map((o) => o.message as Effect))).toEqual([
      ['currency.grant', { amount: 13 }],
      [HK_EFFECTS.shield, { amount: 4 }],
      [HK_EFFECTS.soul, { amount: 17 }],
      [HK_EFFECTS.lifeblood, { masks: 1 }],
    ]);
  });

  it('the knowledge bonus grows Geo and shield, but not full soul or Lifeblood', () => {
    const { answer } = setup({ knowledgeBonus: true, settings: { streakLifeblood: 1 } });
    // Streak 0 when asked, nothing known yet: x1 for the first question.
    answer('area.entered');
    // Streak 1 and the only question known long-term: x2.1.
    const { effects } = answer('player.died');
    expect(effectsOf(effects)).toEqual([
      ['currency.grant', { amount: 53 }],
      [HK_EFFECTS.soul, { amount: 99 }],
      [HK_EFFECTS.lifeblood, { masks: 1 }],
    ]);
  });

  it('names the line only when the game confirmed the reward', () => {
    const { engine, answer } = setup();
    const { effects } = answer('player.died');
    const soul = effects.find((e) => e.name === HK_EFFECTS.soul);
    const geo = effects.find((e) => e.name === 'currency.grant');
    if (!soul || !geo) throw new Error('missing effects');
    const reward = (out: Outbound[]) => out[0]?.message as HubToClient;
    expect(
      reward(
        engine.handleEffectResult({ type: 'effect.result', effectId: soul.id, status: 'applied' }),
      ),
    ).toEqual({
      type: 'reward',
      challengeId: expect.any(String),
      name: HK_EFFECTS.soul,
      amount: 99,
      status: 'applied',
      line: 'respawn',
    });
    expect(
      reward(
        engine.handleEffectResult({ type: 'effect.result', effectId: geo.id, status: 'failed' }),
      ),
    ).not.toHaveProperty('line');
  });
});
