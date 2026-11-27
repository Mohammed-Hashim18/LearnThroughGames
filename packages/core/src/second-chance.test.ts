import type { Question } from '@game-learning/content';
import type { ChallengeMessage, GameEvent, GameHello } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { Engine, MemoryProgressStore, type Outbound } from './engine.ts';
import { DeathRecovery, SecondChance } from './mechanics.ts';

const questions: Question[] = Array.from({ length: 6 }, (_, i) => ({
  id: `q${i + 1}`,
  type: 'true-false',
  factIds: [`f${i + 1}`],
  prompt: `Statement ${i + 1}`,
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
  capabilities: { events: ['player.died', 'player.recovered'], effects: [] },
};

let n = 0;
const event = (name: string): GameEvent => ({
  type: 'event',
  id: `e${++n}`,
  name,
  at: new Date().toISOString(),
});

function setup() {
  let now = new Date('2026-11-27T12:00:00Z');
  const engine = new Engine({
    random: () => 0,
    pack: { id: 'p', title: 'P', language: 'en' },
    questions,
    store: new MemoryProgressStore(),
    mechanics: [new DeathRecovery({ cooldownMs: 0 }), new SecondChance()],
    rewards: { xpForCorrect: 10, effects: [] },
    clock: () => now,
  });
  engine.gameConnected(hello);
  const challenge = (out: Outbound[]) =>
    out.map((o) => o.message).find((m) => m.type === 'challenge') as ChallengeMessage | undefined;
  const on = (name: string) => {
    now = new Date(now.getTime() + 60_000);
    return challenge(engine.handleGameEvent('sim', event(name)));
  };
  const answer = (c: ChallengeMessage, value: boolean) =>
    engine.handleAnswer({
      type: 'answer',
      challengeId: c.id,
      answer: { kind: 'boolean', value },
    });
  return { engine, on, answer };
}

describe('second chance: the Shade keeps your mistake', () => {
  it('asks the question missed at a death again when the player recovers', () => {
    const { on, answer } = setup();
    const atDeath = on('player.died');
    expect(atDeath).toBeDefined();
    answer(atDeath as ChallengeMessage, false);

    const again = on('player.recovered');
    expect(again?.view.prompt).toBe(atDeath?.view.prompt);
    expect(again?.reason).toBe('player.recovered');
    // Only once.
    answer(again as ChallengeMessage, true);
    expect(on('player.recovered')).toBeUndefined();
  });

  it('a question put off at a death also comes back', () => {
    const { engine, on } = setup();
    const atDeath = on('player.died') as ChallengeMessage;
    engine.handleDismiss(atDeath.id);
    expect(on('player.recovered')?.view.prompt).toBe(atDeath.view.prompt);
  });

  it('nothing comes back after a right answer, or without a death question', () => {
    const { on, answer } = setup();
    expect(on('player.recovered')).toBeUndefined();
    const atDeath = on('player.died') as ChallengeMessage;
    answer(atDeath, true);
    expect(on('player.recovered')).toBeUndefined();
  });

  it('the latest death counts: a right answer at the next death clears the old miss', () => {
    const { on, answer } = setup();
    answer(on('player.died') as ChallengeMessage, false);
    answer(on('player.died') as ChallengeMessage, true);
    expect(on('player.recovered')).toBeUndefined();
  });
});
