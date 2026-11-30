import type { Question } from '@game-learning/content';
import type { GameHello } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { Engine, MemoryProgressStore } from './engine.ts';
import { DeathRecovery } from './mechanics.ts';

const questions: Question[] = [
  {
    id: 'q1',
    type: 'true-false',
    factIds: ['f'],
    prompt: 'Q',
    answer: true,
    explanation: '',
    difficulty: 1,
  },
];
const hello: GameHello = {
  type: 'hello',
  protocol: '1',
  role: 'game',
  token: 't',
  integration: { id: 'sim', name: 'Sim', version: '0' },
  game: { id: 'sim', name: 'Sim' },
  capabilities: { events: ['player.died'], effects: ['currency.grant'] },
};

function setup(limit?: { max: number; perMinutes: number }) {
  let now = new Date('2026-11-30T12:00:00Z');
  const engine = new Engine({
    random: () => 0,
    pack: { id: 'p', title: 'P', language: 'en' },
    questions,
    store: new MemoryProgressStore(),
    mechanics: [new DeathRecovery({ cooldownMs: 0 })],
    rewards: {
      xpForCorrect: 10,
      effects: [
        { name: 'currency.grant', amount: 50 },
        { name: 'other:effect', amount: 5 },
      ],
    },
    clock: () => now,
    ...(limit ? { companionBonus: limit } : {}),
  });
  engine.gameConnected(hello);
  const geo = (size: 'small' | 'big') =>
    engine
      .handleCompanionBonus(size)
      .map((o) =>
        o.message.type === 'effect' ? `${o.message.name}=${o.message.params.amount}` : '',
      );
  const later = (minutes: number) => {
    now = new Date(now.getTime() + minutes * 60_000);
  };
  return { engine, geo, later };
}

describe('companion bonus (live voice give_bonus)', () => {
  it("gives the game's usual rewards it supports: half (small) or all (big)", () => {
    const { geo } = setup({ max: 3, perMinutes: 10 });
    expect(geo('small')).toEqual(['currency.grant=25']);
    expect(geo('big')).toEqual(['currency.grant=50']);
  });

  it('at most max in the window, then again after it', () => {
    const { geo, later } = setup({ max: 2, perMinutes: 10 });
    expect(geo('small')).toHaveLength(1);
    expect(geo('small')).toHaveLength(1);
    expect(geo('small')).toEqual([]);
    later(11);
    expect(geo('small')).toHaveLength(1);
  });

  it('never while a question is open, and never when off', () => {
    const { engine, geo } = setup({ max: 3, perMinutes: 10 });
    engine.handleGameEvent('sim', {
      type: 'event',
      id: 'e1',
      name: 'player.died',
      at: new Date('2026-11-30T12:01:00Z').toISOString(),
    });
    expect(geo('big')).toEqual([]);
    expect(setup().geo('big')).toEqual([]);
  });
});
