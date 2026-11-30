import type { Question } from '@game-learning/content';
import type { GameEvent, GameHello } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { Engine, MemoryProgressStore } from './engine.ts';
import { DeathRecovery } from './mechanics.ts';
import { QuestionScheduler } from './scheduler.ts';

// "Practise this area" (knowledge map): the chosen facts are asked first.

const questions: Question[] = Array.from({ length: 10 }, (_, i) => ({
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
  integration: { id: 'sim', name: 'Simulator', version: '0' },
  game: { id: 'sim', name: 'Sim' },
  capabilities: { events: ['player.died'], effects: [] },
};

let n = 0;
const died = (): GameEvent => ({
  type: 'event',
  id: `e${++n}`,
  name: 'player.died',
  at: new Date().toISOString(),
});

function setup(store = new MemoryProgressStore()) {
  let now = new Date('2026-11-21T12:00:00Z');
  let ids = 0;
  const engine = new Engine({
    random: () => 0,
    pack: { id: 'p', title: 'P', language: 'en' },
    questions,
    store,
    mechanics: [new DeathRecovery({ cooldownMs: 0 })],
    rewards: { xpForCorrect: 10, effects: [] },
    clock: () => now,
    newId: () => `id${++ids}`,
  });
  engine.gameConnected(hello);
  /** A death, then the answer; returns the fact the question was about. */
  const die = (correct = true): string => {
    now = new Date(now.getTime() + 60_000);
    engine.handleGameEvent('sim', died());
    const c = engine.activeChallenge;
    if (!c) throw new Error('no challenge');
    const statement = c.view.prompt;
    engine.handleAnswer({
      type: 'answer',
      challengeId: c.id,
      answer: { kind: 'boolean', value: correct },
    });
    return `f${statement.split(' ')[1]}`;
  };
  return { engine, die };
}

describe('practise this area', () => {
  it('asks about the chosen facts first, each once, then goes back to normal', () => {
    const { engine, die } = setup();
    expect(engine.practise(['f7', 'f9', 'f10'])).toEqual(['f7', 'f9', 'f10']);
    const asked = [die(), die(), die()];
    expect(asked.sort()).toEqual(['f10', 'f7', 'f9']);
    expect(engine.practising()).toEqual([]);
    // Back to pack order: new questions from the start of the pack.
    expect(['f1', 'f2', 'f3', 'f4', 'f5', 'f6']).toContain(die());
  });

  it('skips facts that no question tests, and an empty list stops practising', () => {
    const { engine } = setup();
    expect(engine.practise(['f2', 'nope'])).toEqual(['f2']);
    expect(engine.practise([])).toEqual([]);
    expect(engine.practising()).toEqual([]);
  });

  it('a wrong answer during practice still comes back', () => {
    const { engine, die } = setup();
    engine.practise(['f8', 'f9', 'f10']);
    const first = die(false);
    expect(engine.practising()).not.toContain(first);
    const later = [die(), die(), die(), die()];
    expect(later).toContain(first);
  });
});

describe('practise this area after a restart', () => {
  it('the facts still waiting are saved in the store and picked up by a new engine', () => {
    const store = new MemoryProgressStore();
    const first = setup(store);
    first.engine.practise(['f7', 'f9', 'f10']);
    const asked = first.die();
    const left = ['f7', 'f9', 'f10'].filter((f) => f !== asked);
    expect(store.practice).toEqual(left);

    // The app restarts: same progress, new engine.
    const second = setup(store);
    expect(second.engine.practising()).toEqual(left);
    expect([second.die(), second.die()].sort()).toEqual([...left].sort());
    expect(store.practice).toEqual([]);
  });

  it('stopping clears the saved facts, and facts the pack no longer asks about are dropped', () => {
    const store = new MemoryProgressStore();
    setup(store).engine.practise(['f2', 'f3']);
    store.setPractice(['f3', 'gone']);
    expect(setup(store).engine.practising()).toEqual(['f3']);
    expect(store.practice).toEqual(['f3']);
    setup(store).engine.practise([]);
    expect(store.practice).toEqual([]);
  });
});

describe('QuestionScheduler prefer', () => {
  it('picks preferred questions while there are any, and ignores prefer when none match', () => {
    const store = new MemoryProgressStore();
    const scheduler = new QuestionScheduler(questions, store, { random: () => 0 });
    const now = new Date('2026-11-26T12:00:00Z');
    expect(scheduler.next(now, undefined, undefined, false, (q) => q.id === 'q6').id).toBe('q6');
    expect(scheduler.next(now, undefined, undefined, false, () => false).id).toBe('q1');
  });
});
