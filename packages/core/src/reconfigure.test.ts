import type { Question } from '@game-learning/content';
import type { GameEvent, GameHello } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { Engine, MemoryProgressStore } from './engine.ts';
import { DeathRecovery } from './mechanics.ts';

const question: Question = {
  id: 'q1',
  type: 'true-false',
  factIds: ['f1'],
  prompt: 'The Sun is a star.',
  answer: true,
  explanation: 'Yes.',
  difficulty: 1,
};

const hello: GameHello = {
  type: 'hello',
  protocol: '1',
  role: 'game',
  token: 't',
  integration: { id: 'sim', name: 'Simulator', version: '0' },
  game: { id: 'sim', name: 'Sim' },
  capabilities: { events: ['player.died'], effects: ['currency.grant', 'sim:shield'] },
};

let n = 0;
const died = (): GameEvent => ({
  type: 'event',
  id: `e${++n}`,
  name: 'player.died',
  at: new Date().toISOString(),
});

function setup() {
  let now = new Date('2026-11-26T12:00:00Z');
  const engine = new Engine({
    random: () => 0,
    pack: { id: 'p', title: 'P', language: 'en' },
    questions: [question],
    store: new MemoryProgressStore(),
    mechanics: [],
    rewards: { xpForCorrect: 10, effects: [{ name: 'currency.grant', amount: 50 }] },
    clock: () => now,
  });
  engine.gameConnected(hello);
  return { engine, advance: (ms: number) => (now = new Date(now.getTime() + ms)) };
}

describe('Engine.reconfigure (settings without a restart)', () => {
  it('turns a moment on while running', () => {
    const { engine } = setup();
    engine.handleGameEvent('sim', died());
    expect(engine.activeChallenge).toBeUndefined();

    const out = engine.reconfigure({ mechanics: [new DeathRecovery({ cooldownMs: 0 })] });
    expect(out.at(-1)?.message.type).toBe('state');
    engine.handleGameEvent('sim', died());
    expect(engine.activeChallenge).toBeDefined();
  });

  it('uses the new rewards for the next answer', () => {
    const { engine } = setup();
    engine.reconfigure({
      mechanics: [new DeathRecovery({ cooldownMs: 0 })],
      rewards: {
        xpForCorrect: 10,
        effects: [
          { name: 'currency.grant', amount: 75 },
          { name: 'sim:shield', amount: 5 },
        ],
      },
    });
    engine.handleGameEvent('sim', died());
    const challenge = engine.activeChallenge;
    if (!challenge) throw new Error('no challenge');
    const out = engine.handleAnswer({
      type: 'answer',
      challengeId: challenge.id,
      answer: { kind: 'boolean', value: true },
    });
    const effects = out.flatMap((o) => (o.message.type === 'effect' ? [o.message] : []));
    expect(effects.map((e) => [e.name, e.params])).toEqual([
      ['currency.grant', { amount: 75 }],
      ['sim:shield', { amount: 5 }],
    ]);
  });

  it('ends a study break in progress when breaks are turned off', () => {
    const { engine, advance } = setup();
    engine.reconfigure({
      studyBreak: { everyMs: 60_000, unlock: 'right-answers', amount: 3, skippable: true },
    });
    engine.handleGameEvent('sim', {
      type: 'event',
      id: 'play',
      name: 'play.started',
      at: new Date().toISOString(),
    });
    for (let i = 0; i < 70; i++) {
      advance(1_000);
      engine.tick();
    }
    const out = engine.reconfigure({ studyBreak: undefined });
    const ended = out.find((o) => o.message.type === 'break');
    expect(ended?.message).toMatchObject({ type: 'break', state: 'ended' });
  });
});
