import type { Question } from '@game-learning/content';
import type { GameEvent, GameHello } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { Engine, MemoryProgressStore } from './engine.ts';
import { EventQuestions, type Mechanic, TimedQuestions } from './mechanics.ts';

const questions: Question[] = [
  {
    id: 'q1',
    type: 'true-false',
    factIds: ['f1'],
    prompt: 'Bones are hard.',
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
  capabilities: { events: ['player.rested', 'area.entered'], effects: [] },
};

let n = 0;
const event = (name: string): GameEvent => ({
  type: 'event',
  id: `e${++n}`,
  name,
  at: new Date().toISOString(),
});

function setup(mechanics: Mechanic[], connect = true) {
  let now = new Date('2026-11-23T12:00:00Z');
  const engine = new Engine({
    random: () => 0,
    pack: { id: 'p', title: 'P', language: 'en' },
    questions,
    store: new MemoryProgressStore(),
    mechanics,
    rewards: { xpForCorrect: 10, effects: [] },
    clock: () => now,
  });
  if (connect) engine.gameConnected(hello);
  const challenges = (out: ReturnType<Engine['tick']>) =>
    out.filter((o) => o.message.type === 'challenge').map((o) => o.message);
  return {
    engine,
    challenges,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
    dismissActive: () => {
      const active = engine.activeChallenge;
      if (active) engine.handleDismiss(active.id);
    },
  };
}

describe('EventQuestions', () => {
  it('asks on its events only, with a cooldown', () => {
    const t = setup([
      new EventQuestions({ id: 'bench', events: ['player.rested'], cooldownMs: 60_000 }),
    ]);
    expect(t.challenges(t.engine.handleGameEvent('sim', event('area.entered')))).toHaveLength(0);
    const first = t.challenges(t.engine.handleGameEvent('sim', event('player.rested')));
    expect(first[0]).toMatchObject({ reason: 'player.rested' });
    t.dismissActive();
    t.advance(30_000);
    expect(t.challenges(t.engine.handleGameEvent('sim', event('player.rested')))).toHaveLength(0);
    t.advance(31_000);
    expect(t.challenges(t.engine.handleGameEvent('sim', event('player.rested')))).toHaveLength(1);
  });
});

describe('TimedQuestions', () => {
  it('asks every N minutes while a game is connected', () => {
    const t = setup([new TimedQuestions({ everyMs: 5 * 60_000 })]);
    expect(t.challenges(t.engine.tick())).toHaveLength(0); // starts the clock
    t.advance(4 * 60_000);
    expect(t.challenges(t.engine.tick())).toHaveLength(0);
    t.advance(60_000);
    expect(t.challenges(t.engine.tick())[0]).toMatchObject({ reason: 'timer' });
  });

  it('does nothing without a game', () => {
    const t = setup([new TimedQuestions({ everyMs: 1000 })], false);
    t.engine.tick();
    t.advance(10_000);
    expect(t.challenges(t.engine.tick())).toHaveLength(0);
  });

  it('does not stack questions', () => {
    const t = setup([new TimedQuestions({ everyMs: 1000 })]);
    t.engine.tick();
    t.advance(1000);
    expect(t.challenges(t.engine.tick())).toHaveLength(1);
    t.advance(1000);
    expect(t.challenges(t.engine.tick())).toHaveLength(0);
  });
});

describe('WarmUp', () => {
  it('asks N questions in a row once a game is connected, with a pause after each', async () => {
    const { WarmUp } = await import('./mechanics.ts');
    const t = setup([new WarmUp({ questions: 2, gapMs: 5000 })]);
    const first = t.challenges(t.engine.tick());
    expect(first[0]).toMatchObject({ reason: 'warm-up' });
    t.dismissActive();
    t.engine.tick(); // the dismissal is seen; wait for the gap
    t.advance(2000);
    expect(t.challenges(t.engine.tick())).toHaveLength(0);
    t.advance(6000);
    expect(t.challenges(t.engine.tick())).toHaveLength(1);
    t.dismissActive();
    t.advance(10_000);
    expect(t.challenges(t.engine.tick())).toHaveLength(0); // only two
  });

  it('waits for a game', async () => {
    const { WarmUp } = await import('./mechanics.ts');
    const t = setup([new WarmUp({ questions: 3 })], false);
    expect(t.challenges(t.engine.tick())).toHaveLength(0);
  });

  it('waits at the title screen until the game says play started', async () => {
    const { WarmUp } = await import('./mechanics.ts');
    const t = setup([new WarmUp({ questions: 1 })], false);
    const reports = {
      ...hello,
      capabilities: { ...hello.capabilities, events: ['play.started', 'play.stopped'] },
    };
    t.engine.gameConnected(reports);
    expect(t.challenges(t.engine.tick())).toHaveLength(0); // at the menu
    expect(t.engine.state().games[0]?.playing).toBe(false);
    const out = t.engine.handleGameEvent('sim', event('play.started'));
    // Screens hear about it at once (the companion greets the player).
    expect(out.some((o) => o.message.type === 'state' && o.message.games[0]?.playing)).toBe(true);
    expect(t.challenges(t.engine.tick())).toHaveLength(1);
  });
});

describe('BenchLesson and LoadingFacts', () => {
  const lessons = [
    {
      id: 'l1',
      unitId: 'u1',
      sourceLessonId: 'l1',
      title: 'Bones',
      sections: [
        {
          kind: 'explain' as const,
          title: 'Hard bones',
          body: 'Bones are **hard**.',
          factIds: ['f1'],
        },
      ],
      keyWords: [],
    },
  ];
  const facts = [{ id: 'f1', statement: 'Bones are hard.', lessonId: 'l1' }];

  async function lessonEngine() {
    const { BenchLesson, LoadingFacts } = await import('./mechanics.ts');
    const engine = new Engine({
      pack: { id: 'p', title: 'P', language: 'en' },
      questions,
      lessons: lessons as never,
      facts,
      store: new MemoryProgressStore(),
      mechanics: [new BenchLesson(), new LoadingFacts()],
      rewards: { xpForCorrect: 10, effects: [] },
      random: () => 0,
    });
    engine.gameConnected(hello);
    return engine;
  }

  it('shows a lesson at a bench, then asks its question when the player continues', async () => {
    const engine = await lessonEngine();
    const out = engine.handleGameEvent('sim', event('player.rested'));
    const lesson = out[0]?.message;
    expect(lesson).toMatchObject({
      type: 'lesson',
      title: 'Hard bones',
      body: 'Bones are **hard**.',
    });
    if (lesson?.type !== 'lesson') throw new Error('no lesson');
    expect(engine.handleGameEvent('sim', event('player.died'))).toHaveLength(0); // busy
    const next = engine.handleLessonDone(lesson.id);
    expect(next[0]?.message).toMatchObject({ type: 'challenge', reason: 'player.rested' });
  });

  it('shows a fact while loading, without a question', async () => {
    const engine = await lessonEngine();
    const out = engine.handleGameEvent('sim', event('loading.started'));
    expect(out[0]?.message).toMatchObject({
      type: 'fact',
      text: 'Bones are hard.',
      source: 'Bones',
    });
    expect(engine.activeChallenge).toBeUndefined();
  });
});

describe('Study break', () => {
  function breakEngine(unlock: 'right-answers' | 'questions' | 'minutes', skippable = true) {
    let now = new Date('2026-11-23T12:00:00Z');
    const engine = new Engine({
      random: () => 0,
      pack: { id: 'p', title: 'P', language: 'en' },
      questions,
      store: new MemoryProgressStore(),
      mechanics: [],
      rewards: { xpForCorrect: 10, effects: [] },
      clock: () => now,
      studyBreak: { everyMs: 10 * 60_000, unlock, amount: 2, skippable },
    });
    engine.gameConnected(hello);
    const advance = (ms: number) => {
      now = new Date(now.getTime() + ms);
    };
    // Ticks every 5 s like the hub; returns everything sent.
    const play = (ms: number) => {
      const out = [];
      for (let t = 0; t < ms; t += 5000) {
        advance(5000);
        out.push(...engine.tick());
      }
      return out.map((o) => o.message);
    };
    const answer = (value: boolean) => {
      const active = engine.activeChallenge;
      if (!active) throw new Error('no question');
      return engine
        .handleAnswer({
          type: 'answer',
          challengeId: active.id,
          answer: { kind: 'boolean', value },
        })
        .map((o) => o.message);
    };
    return { engine, play, answer, advance };
  }

  it('starts after N minutes of play and ends after enough right answers', () => {
    const t = breakEngine('right-answers');
    t.engine.tick();
    expect(t.play(9 * 60_000).some((m) => m.type === 'break')).toBe(false);
    const started = t.play(60_000);
    expect(started.find((m) => m.type === 'break')).toMatchObject({ state: 'started', needed: 2 });
    expect(started.some((m) => m.type === 'challenge')).toBe(true);

    expect(t.answer(false).find((m) => m.type === 'break')).toMatchObject({ done: 0 });
    t.play(5000); // next question after a pause
    expect(t.answer(true).find((m) => m.type === 'break')).toMatchObject({
      state: 'progress',
      done: 1,
    });
    t.play(5000);
    expect(t.answer(true).find((m) => m.type === 'break')).toMatchObject({ state: 'ended' });
  });

  it('ends after the minutes, and other modes wait during the break', () => {
    const t = breakEngine('minutes');
    t.engine.tick();
    t.play(10 * 60_000);
    const later = t.play(2 * 60_000 + 5000);
    expect(later.find((m) => m.type === 'break' && m.state === 'ended')).toBeTruthy();
  });

  it('can be skipped only when allowed', () => {
    for (const skippable of [true, false]) {
      const t = breakEngine('questions', skippable);
      t.engine.tick();
      const started = t.play(10 * 60_000).find((m) => m.type === 'break');
      if (started?.type !== 'break') throw new Error('no break');
      expect(t.engine.handleBreakSkip(started.id).length > 0).toBe(skippable);
    }
  });
});

describe('NpcFacts', () => {
  it('sometimes shows a fact when an NPC talks, with a cooldown', async () => {
    const { NpcFacts } = await import('./mechanics.ts');
    let roll = 0.1;
    const engine = new Engine({
      pack: { id: 'p', title: 'P', language: 'en' },
      questions,
      facts: [{ id: 'f1', statement: 'Bones are hard.', lessonId: 'l1' }],
      store: new MemoryProgressStore(),
      mechanics: [new NpcFacts({ chance: 0.33, cooldownMs: 0, random: () => roll })],
      rewards: { xpForCorrect: 10, effects: [] },
    });
    engine.gameConnected(hello);
    expect(engine.handleGameEvent('sim', event('npc.talked'))[0]?.message).toMatchObject({
      type: 'fact',
      reason: 'npc.talked',
    });
    roll = 0.9; // not this time
    expect(engine.handleGameEvent('sim', event('npc.talked'))).toHaveLength(0);
  });
});

describe('knowledgeMultiplier', () => {
  it('grows with the streak and mastery, within limits', async () => {
    const { knowledgeMultiplier } = await import('./engine.ts');
    expect(knowledgeMultiplier(0, 0)).toBe(1);
    expect(knowledgeMultiplier(5, 0)).toBeCloseTo(1.5);
    expect(knowledgeMultiplier(50, 0)).toBeCloseTo(2);
    expect(knowledgeMultiplier(10, 0.5)).toBeCloseTo(2.5);
    expect(knowledgeMultiplier(99, 9)).toBeCloseTo(3);
  });
});

describe('answer time limit', () => {
  it('counts running out of time as a wrong answer, with a countdown in the question', () => {
    let now = new Date('2026-11-23T12:00:00Z');
    const store = new MemoryProgressStore();
    const engine = new Engine({
      random: () => 0,
      pack: { id: 'p', title: 'P', language: 'en' },
      questions,
      store,
      mechanics: [new EventQuestions({ id: 'x', events: ['player.died'], cooldownMs: 0 })],
      rewards: { xpForCorrect: 10, effects: [] },
      clock: () => now,
      answerSeconds: 10,
    });
    engine.gameConnected(hello);
    const asked = engine.handleGameEvent('sim', event('player.died'))[0]?.message;
    expect(asked).toMatchObject({ type: 'challenge', timeLimitSeconds: 10 });
    now = new Date(now.getTime() + 9_000);
    expect(engine.tick()).toHaveLength(0);
    now = new Date(now.getTime() + 3_000);
    const out = engine.tick().map((o) => o.message);
    expect(out[0]).toMatchObject({ type: 'feedback', correct: false, timedOut: true });
    expect(engine.activeChallenge).toBeUndefined();
    expect(store.streak).toBe(0);
  });
});

describe('HomeworkFirst', () => {
  it('asks every 2 minutes in the first minutes of play, then stops', async () => {
    const { HomeworkFirst } = await import('./mechanics.ts');
    const t = setup([new HomeworkFirst({ minutes: 5 })]);
    const asked: unknown[] = [];
    // Play for 10 minutes, ticking every 10 s and answering at once (the question is dismissed).
    for (let s = 0; s < 600; s += 10) {
      const out = t.challenges(t.engine.tick());
      asked.push(...out.map((c) => ({ at: s, reason: (c as { reason: string }).reason })));
      t.dismissActive();
      t.advance(10_000);
    }
    expect(asked).toEqual([
      { at: 120, reason: 'homework' },
      { at: 240, reason: 'homework' },
    ]);
  });

  it('counts only time in play', async () => {
    const { HomeworkFirst } = await import('./mechanics.ts');
    const t = setup([new HomeworkFirst({ minutes: 5 })], false);
    t.engine.tick();
    t.advance(60 * 60_000); // an hour at the menu
    expect(t.challenges(t.engine.tick())).toHaveLength(0);
  });
});

describe('mistakes at the bench', () => {
  const tf = (id: string, prompt: string): Question => ({
    id,
    type: 'true-false',
    factIds: ['f1'],
    prompt,
    answer: true,
    explanation: '',
    difficulty: 1,
  });
  const pair: Question[] = [
    tf('q1', 'Bones are hard.'),
    tf('q2', 'Teeth are soft.'),
    tf('q3', 'Blood is red.'),
  ];

  it('a bench asks a question missed last time, even from an earlier session', () => {
    const store = new MemoryProgressStore();
    store.recordAnswer('q2', false, new Date('2026-11-20T10:00:00Z')); // missed days ago
    const engine = new Engine({
      random: () => 0,
      pack: { id: 'p', title: 'P', language: 'en' },
      questions: pair,
      store,
      mechanics: [new EventQuestions({ id: 'bench', events: ['player.rested'], cooldownMs: 0 })],
      rewards: { xpForCorrect: 10, effects: [] },
    });
    engine.gameConnected(hello);
    const out = engine.handleGameEvent('sim', event('player.rested'));
    const challenge = out.find((o) => o.message.type === 'challenge')?.message as
      | { view: { prompt: string } }
      | undefined;
    expect(challenge?.view.prompt).toBe('Teeth are soft.');
  });

  it('other moments keep the usual order', () => {
    const store = new MemoryProgressStore();
    store.recordAnswer('q2', false, new Date('2026-11-20T10:00:00Z'));
    const engine = new Engine({
      random: () => 0,
      pack: { id: 'p', title: 'P', language: 'en' },
      questions: pair,
      store,
      mechanics: [new EventQuestions({ id: 'area', events: ['area.entered'], cooldownMs: 0 })],
      rewards: { xpForCorrect: 10, effects: [] },
    });
    engine.gameConnected(hello);
    const out = engine.handleGameEvent('sim', event('area.entered'));
    const challenge = out.find((o) => o.message.type === 'challenge')?.message as
      | { view: { prompt: string } }
      | undefined;
    expect(challenge?.view.prompt).toBe('Bones are hard.');
  });
});
