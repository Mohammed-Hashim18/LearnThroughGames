import type { Question } from '@game-learning/content';
import type { GameHello } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { Engine, MemoryProgressStore, type RewardRules, streakMultiplier } from './engine.ts';
import { DeathRecovery } from './mechanics.ts';

// Issue #18: the 3rd right answer in a row gives double Geo; a wrong answer resets the count.

const questions: Question[] = Array.from({ length: 8 }, (_, i) => ({
  id: `q${i + 1}`,
  type: 'true-false',
  factIds: [`f${i + 1}`],
  prompt: `Statement ${i + 1}`,
  answer: true,
  explanation: '.',
  difficulty: 1,
}));

const hello: GameHello = {
  type: 'hello',
  protocol: '1',
  role: 'game',
  token: 't',
  integration: { id: 'sim', name: 'Sim', version: '0' },
  game: { id: 'sim', name: 'Sim' },
  capabilities: { events: ['player.died'], effects: ['currency.grant'] },
};

function setup(rules: Partial<RewardRules> = { streakBonusEvery: 3 }) {
  let now = new Date('2026-11-29T12:00:00Z');
  let ids = 0;
  const engine = new Engine({
    random: () => 0,
    pack: { id: 'p', title: 'P', language: 'en' },
    questions,
    store: new MemoryProgressStore(),
    mechanics: [new DeathRecovery({ cooldownMs: 0 })],
    rewards: { xpForCorrect: 10, effects: [{ name: 'currency.grant', amount: 50 }], ...rules },
    clock: () => now,
    newId: () => `id${++ids}`,
  });
  engine.gameConnected(hello);
  let n = 0;
  /** What each question's card said about the streak bonus (undefined: none). */
  const badges: (number | undefined)[] = [];
  /** A death and an answer; returns the Geo the game was asked to give (0 when none). */
  const answer = (correct: boolean): number => {
    now = new Date(now.getTime() + 60_000);
    const out = engine.handleGameEvent('sim', {
      type: 'event',
      id: `e${++n}`,
      name: 'player.died',
      at: now.toISOString(),
    });
    const challenge = out.find((o) => o.message.type === 'challenge')?.message;
    if (challenge?.type !== 'challenge') throw new Error('no challenge');
    badges.push(challenge.streakBonus);
    const result = engine.handleAnswer({
      type: 'answer',
      challengeId: challenge.id,
      answer: { kind: 'boolean', value: correct },
    });
    const effect = result.find((o) => o.message.type === 'effect')?.message;
    return effect?.type === 'effect' ? Number(effect.params.amount) : 0;
  };
  return { answer, badges };
}

describe('streak bonus (issue #18)', () => {
  it('the third right answer in a row gives double Geo, then the count goes on', () => {
    const { answer } = setup();
    expect([answer(true), answer(true), answer(true)]).toEqual([50, 50, 100]);
    expect([answer(true), answer(true), answer(true)]).toEqual([50, 50, 100]);
  });

  it('a wrong answer resets the count', () => {
    const { answer } = setup();
    expect([answer(true), answer(true), answer(false)]).toEqual([50, 50, 0]);
    expect([answer(true), answer(true), answer(true)]).toEqual([50, 50, 100]);
  });

  it('off when streakBonusEvery is not set', () => {
    const { answer } = setup({});
    expect([answer(true), answer(true), answer(true)]).toEqual([50, 50, 50]);
  });

  it('the multiplier and the step can be changed', () => {
    expect(
      streakMultiplier(5, {
        xpForCorrect: 0,
        effects: [],
        streakBonusEvery: 5,
        streakMultiplier: 3,
      }),
    ).toBe(3);
    expect(streakMultiplier(4, { xpForCorrect: 0, effects: [], streakBonusEvery: 5 })).toBe(1);
    expect(streakMultiplier(0, { xpForCorrect: 0, effects: [], streakBonusEvery: 3 })).toBe(1);
  });

  it('the card says so before the answer (streakBonus on the challenge)', () => {
    const { answer, badges } = setup();
    answer(true);
    answer(true);
    answer(true);
    expect(badges).toEqual([undefined, undefined, 2]);
  });
});
