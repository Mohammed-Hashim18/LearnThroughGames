import type { Question } from '@game-learning/content';
import type { ChallengeMessage, FeedbackMessage, GameHello } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { Engine, MemoryProgressStore } from './engine.ts';
import { DeathRecovery } from './mechanics.ts';

const questions: Question[] = ['q1', 'q2'].map((id) => ({
  id,
  type: 'true-false',
  factIds: ['f'],
  prompt: id,
  answer: true,
  explanation: '',
  difficulty: 1,
}));
const hello: GameHello = {
  type: 'hello',
  protocol: '1',
  role: 'game',
  token: 't',
  integration: { id: 'sim', name: 'Sim', version: '0' },
  game: { id: 'sim', name: 'Sim' },
  capabilities: { events: ['player.died'], effects: [] },
};

function setup() {
  let now = new Date('2026-11-27T12:00:00Z');
  const store = Object.assign(new MemoryProgressStore(), {
    sure: { asked: 0, right: 0 },
    recordSure(correct: boolean) {
      this.sure.asked++;
      if (correct) this.sure.right++;
    },
  });
  const engine = new Engine({
    random: () => 0,
    pack: { id: 'p', title: 'P', language: 'en' },
    questions,
    store,
    mechanics: [new DeathRecovery({ cooldownMs: 0 })],
    rewards: { xpForCorrect: 10, effects: [] },
    clock: () => now,
  });
  engine.gameConnected(hello);
  let n = 0;
  const ask = () => {
    now = new Date(now.getTime() + 60_000);
    return engine
      .handleGameEvent('sim', {
        type: 'event',
        id: `e${++n}`,
        name: 'player.died',
        at: now.toISOString(),
      })
      .map((o) => o.message)
      .find((m) => m.type === 'challenge') as ChallengeMessage;
  };
  const answer = (c: ChallengeMessage, value: boolean, sure?: boolean) =>
    engine
      .handleAnswer({
        type: 'answer',
        challengeId: c.id,
        answer: { kind: 'boolean', value },
        ...(sure === undefined ? {} : { sure }),
      })
      .map((o) => o.message)
      .find((m) => m.type === 'feedback') as FeedbackMessage;
  return { store, ask, answer };
}

describe('"I\'m sure"', () => {
  it('sure and right doubles the reward, and says so', () => {
    const { ask, answer, store } = setup();
    const plain = answer(ask(), true);
    expect(plain.rewards).toEqual([{ kind: 'xp', name: 'xp', amount: 10 }]);
    expect(plain.sure).toBeUndefined();
    const sure = answer(ask(), true, true);
    expect(sure.rewards).toEqual([{ kind: 'xp', name: 'xp', amount: 20 }]);
    expect(sure.sure).toBe(true);
    expect(store.xp).toBe(30);
  });

  it('sure and wrong earns nothing, and both are counted for "when you are sure"', () => {
    const { ask, answer, store } = setup();
    const wrong = answer(ask(), false, true);
    expect(wrong.correct).toBe(false);
    expect(wrong.rewards).toEqual([]);
    answer(ask(), true, true);
    expect(store.sure).toEqual({ asked: 2, right: 1 });
  });
});
