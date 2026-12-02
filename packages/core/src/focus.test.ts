import type { Question } from '@game-learning/content';
import type { ChallengeMessage, GameEvent, GameHello } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { Engine, MemoryProgressStore } from './engine.ts';
import { DeathRecovery, EventQuestions, LoadingFacts } from './mechanics.ts';

// Lesson A: a1-a3 (fact fa); lesson B: b1-b3 (fact fb).
const questions: Question[] = ['a1', 'a2', 'a3', 'b1', 'b2', 'b3'].map((id) => ({
  id,
  type: 'true-false',
  factIds: [id.startsWith('a') ? 'fa' : 'fb'],
  prompt: id,
  answer: true,
  explanation: '',
  difficulty: 1,
}));
const facts = [
  { id: 'fa', statement: 'A', lessonId: 'A' },
  { id: 'fb', statement: 'B', lessonId: 'B' },
];
const hello: GameHello = {
  type: 'hello',
  protocol: '1',
  role: 'game',
  token: 't',
  integration: { id: 'sim', name: 'Sim', version: '0' },
  game: { id: 'sim', name: 'Sim' },
  capabilities: { events: ['player.died'], effects: [] },
};

function asked(focusLesson: string | undefined, count = 6): string[] {
  let now = new Date('2026-11-27T12:00:00Z');
  const engine = new Engine({
    random: () => 0,
    pack: { id: 'p', title: 'P', language: 'en' },
    questions,
    facts,
    store: new MemoryProgressStore(),
    mechanics: [new DeathRecovery({ cooldownMs: 0 })],
    rewards: { xpForCorrect: 10, effects: [] },
    clock: () => now,
    focusLesson,
  });
  engine.gameConnected(hello);
  const prompts: string[] = [];
  for (let i = 0; i < count; i++) {
    now = new Date(now.getTime() + 60_000);
    const event: GameEvent = {
      type: 'event',
      id: `e${i}`,
      name: 'player.died',
      at: now.toISOString(),
    };
    const c = engine
      .handleGameEvent('sim', event)
      .map((o) => o.message)
      .find((m) => m.type === 'challenge') as ChallengeMessage | undefined;
    if (!c) continue;
    prompts.push(c.view.prompt);
    engine.handleAnswer({
      type: 'answer',
      challengeId: c.id,
      answer: { kind: 'boolean', value: true },
    });
  }
  return prompts;
}

describe("focus lesson (tomorrow's test)", () => {
  it('asks only the focus lesson', () => {
    const prompts = asked('B');
    expect(prompts.length).toBeGreaterThan(3);
    expect(prompts.every((p) => p.startsWith('b'))).toBe(true);
  });

  it('every lesson without focus, or with an unknown lesson', () => {
    expect(asked(undefined).some((p) => p.startsWith('a'))).toBe(true);
    expect(asked('nope').some((p) => p.startsWith('a'))).toBe(true);
  });

  it('loading screens show facts of the focus lesson only', () => {
    let now = new Date('2026-11-27T12:00:00Z');
    let pick = 0;
    const engine = new Engine({
      // Alternates the random pick, so without focus both facts would show.
      random: () => (pick++ % 2 === 0 ? 0 : 0.99),
      pack: { id: 'p', title: 'P', language: 'en' },
      questions,
      facts,
      store: new MemoryProgressStore(),
      mechanics: [new LoadingFacts({ cooldownMs: 0 })],
      rewards: { xpForCorrect: 10, effects: [] },
      clock: () => now,
      focusLesson: 'B',
    });
    engine.gameConnected(hello);
    const shown: string[] = [];
    for (let i = 0; i < 6; i++) {
      now = new Date(now.getTime() + 60_000);
      for (const out of engine.handleGameEvent('sim', {
        type: 'event',
        id: `l${i}`,
        name: 'loading.started',
        at: now.toISOString(),
      })) {
        if (out.message.type === 'fact') shown.push(out.message.text);
      }
    }
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.every((text) => text === 'B')).toBe(true);
  });
});

describe('focus lesson with other rules', () => {
  const event = (name: string, i: number): GameEvent => ({
    type: 'event',
    id: `${name}${i}`,
    name,
    at: new Date(Date.UTC(2026, 10, 27, 12, i)).toISOString(),
  });
  const challengeOf = (out: ReturnType<Engine['handleGameEvent']>) =>
    out.map((o) => o.message).find((m) => m.type === 'challenge') as ChallengeMessage | undefined;

  it('brings back only the focus lesson’s mistakes at the bench', () => {
    class MissedA1 extends MemoryProgressStore {
      override missedLastTime(id: string) {
        return id === 'a1';
      }
    }
    const benchQuestion = (focusLesson: string | undefined) => {
      const engine = new Engine({
        random: () => 0,
        pack: { id: 'p', title: 'P', language: 'en' },
        questions,
        facts,
        store: new MissedA1(),
        mechanics: [new EventQuestions({ id: 'rest', events: ['player.rested'], cooldownMs: 0 })],
        rewards: { xpForCorrect: 10, effects: [] },
        focusLesson,
      });
      engine.gameConnected({
        ...hello,
        capabilities: { events: ['player.rested'], effects: [] },
      });
      return challengeOf(engine.handleGameEvent('sim', event('player.rested', 0)))?.view.prompt;
    };
    expect(benchQuestion(undefined)).toBe('a1');
    expect(benchQuestion('B')?.startsWith('b')).toBe(true);
  });

  it('still asks something the game can draw when the focus lesson has none', () => {
    // Lesson A has only typed questions, which a controller cannot answer.
    const mixed: Question[] = questions.map((q) =>
      q.id.startsWith('a') ? { ...q, type: 'typed', answers: ['x'] } : q,
    ) as Question[];
    const engine = new Engine({
      random: () => 0,
      pack: { id: 'p', title: 'P', language: 'en' },
      questions: mixed,
      facts,
      store: new MemoryProgressStore(),
      mechanics: [new DeathRecovery({ cooldownMs: 0 })],
      rewards: { xpForCorrect: 10, effects: [] },
      focusLesson: 'A',
    });
    engine.gameConnected({
      ...hello,
      capabilities: {
        events: ['player.died'],
        effects: [],
        surface: { kind: 'in-game', input: ['controller'] },
      },
    });
    const challenge = challengeOf(engine.handleGameEvent('sim', event('player.died', 0)));
    expect(challenge?.view.kind).toBe('true-false');
  });
});
