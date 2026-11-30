import type { Question } from '@game-learning/content';
import type { GameHello } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { Engine, MemoryProgressStore } from './engine.ts';
import { DeathRecovery } from './mechanics.ts';
import {
  asReason,
  buildWhy,
  clearlyDifferent,
  lessonKey,
  shouldAskWhy,
  WHY_DELAY_MS,
  whyBonus,
} from './why.ts';

const mc = (id: string, fact: string, explanation: string, extra: Partial<Question> = {}) =>
  ({
    id,
    type: 'multiple-choice',
    factIds: [fact],
    prompt: `Question ${id}?`,
    choices: ['A', 'B', 'C'],
    answerIndex: 1,
    explanation,
    difficulty: 1,
    ...extra,
  }) as Question;

const lesson: Question[] = [
  mc('u1-l1-q01', 'f1', 'Yes! The Sun is a star that gives us light and heat.'),
  mc('u1-l1-q02', 'f2', 'Eight planets move around the Sun in their orbits.'),
  mc('u1-l1-q03', 'f3', 'The Moon moves around the Earth about once a month.'),
  mc('u1-l1-q04', 'f4', 'Jupiter is the largest planet, much bigger than Earth.'),
];

const byId = lessonKey();
const fixed = () => 0;

describe('shouldAskWhy', () => {
  const right = {
    correct: true,
    hinted: false,
    timedOut: false,
    lastHadWhy: false,
    inBreak: false,
  };

  it('asks after a plain right answer, by chance', () => {
    expect(shouldAskWhy(right, 0.25, () => 0.1)).toBe(true);
    expect(shouldAskWhy(right, 0.25, () => 0.3)).toBe(false);
    expect(shouldAskWhy(right, 0, () => 0)).toBe(false);
  });

  it('never after a wrong, hinted or timed-out answer, twice in a row or in a study break', () => {
    for (const change of [
      { correct: false },
      { hinted: true },
      { timedOut: true },
      { lastHadWhy: true },
      { inBreak: true },
    ]) {
      expect(shouldAskWhy({ ...right, ...change }, 1, () => 0)).toBe(false);
    }
  });
});

describe('whyBonus', () => {
  it('is a share of each offer, at least 1', () => {
    const offers = [
      { kind: 'xp' as const, name: 'xp', amount: 10 },
      { kind: 'effect' as const, name: 'currency.grant', amount: 1 },
    ];
    expect(whyBonus(offers, 50).map((o) => o.amount)).toEqual([5, 1]);
    expect(whyBonus(offers, 0)).toEqual([]);
  });
});

describe('buildWhy', () => {
  it('uses the explanation and two clearly different reasons from the same lesson', () => {
    const step = buildWhy(lesson[0] as Question, lesson, byId, 'en', fixed);
    expect(step).toBeDefined();
    if (!step) return;
    expect(step.choices).toHaveLength(3);
    expect(step.reason).toBe('The Sun is a star that gives us light and heat.');
    expect(step.choices[step.answerIndex]).toBe(step.reason);
    expect(step.prompt).toBe('Question u1-l1-q01? B. Why is that?');
  });

  it('skips when the lesson has too few other reasons', () => {
    const two = lesson.slice(0, 2);
    expect(buildWhy(two[0] as Question, two, byId, 'en', fixed)).toBeUndefined();
    // Another lesson's explanations are not used.
    const other = [
      lesson[0] as Question,
      ...lesson.slice(1).map((q) => ({ ...q, id: `u2-${q.id}` })),
    ];
    expect(buildWhy(other[0] as Question, other, byId, 'en', fixed)).toBeUndefined();
  });

  it('skips when the explanation only repeats the question and its answer', () => {
    const q = mc('u1-l1-q08', 'f8', 'Yes! Jupiter is the largest planet.', {
      prompt: 'Which is the largest planet?',
      choices: ['Mars', 'Jupiter', 'Venus'],
    } as Partial<Question>);
    expect(buildWhy(q, [q, ...lesson.slice(1)], byId, 'en', fixed)).toBeUndefined();
  });

  it('skips reasons that are too short, about the same fact, or nearly the same words', () => {
    const tricky = [
      lesson[0] as Question,
      mc('u1-l1-q05', 'f5', 'Yes!'),
      mc('u1-l1-q06', 'f1', 'Our star, the Sun, gives light and heat.'),
      mc('u1-l1-q07', 'f7', 'The Sun is a star that gives us light and warmth.'),
      lesson[1] as Question,
    ];
    expect(buildWhy(tricky[0] as Question, tricky, byId, 'en', fixed)).toBeUndefined();
  });

  it('prefers the question’s own why', () => {
    const q = mc('u1-l1-q09', 'f9', 'x', {
      why: {
        reason: 'Because it is hot gas.',
        wrong: ['Because it is a planet.', 'Because it is close.'],
      },
    });
    const step = buildWhy(q, [q], byId, 'ar', fixed);
    expect(step?.choices).toHaveLength(3);
    expect(step?.choices[step.answerIndex]).toBe('Because it is hot gas.');
    expect(step?.prompt).toBe('Question u1-l1-q09? B. لماذا؟');
  });

  it('true/false prompts name the answer; ordering prompts do not', () => {
    const tf = { ...lesson[0], type: 'true-false', answer: true } as Question;
    expect(buildWhy(tf, [tf, ...lesson.slice(1)], byId, 'en', fixed)?.prompt).toBe(
      'Question u1-l1-q01? True. Why is that?',
    );
    const order = { ...lesson[0], type: 'ordering', items: ['a', 'b', 'c'] } as Question;
    expect(buildWhy(order, [order, ...lesson.slice(1)], byId, 'en', fixed)?.prompt).toBe(
      'Question u1-l1-q01? Why is that?',
    );
  });
});

describe('helpers', () => {
  it('asReason drops a short cheer', () => {
    expect(asReason('Yes! The Sun is a star.')).toBe('The Sun is a star.');
    expect(asReason('أحسنت! الشمس نجم.')).toBe('الشمس نجم.');
    expect(asReason('The Sun is a star!')).toBe('The Sun is a star!');
  });

  it('clearlyDifferent compares words', () => {
    expect(clearlyDifferent('The Sun is a star', 'The Moon moves around Earth')).toBe(true);
    expect(clearlyDifferent('The Sun is a hot star', 'The Sun is a star')).toBe(false);
  });

  it('lessonKey uses facts first, then the id', () => {
    const key = lessonKey([{ id: 'f1', lessonId: 'u9-l9' }]);
    expect(key(lesson[0] as Question)).toBe('u9-l9');
    expect(key(lesson[1] as Question)).toBe('u1-l1');
  });
});

describe('Engine: why after a right answer', () => {
  const hello: GameHello = {
    type: 'hello',
    protocol: '1',
    role: 'game',
    token: 't',
    integration: { id: 'sim', name: 'Sim', version: '0' },
    game: { id: 'sim', name: 'Sim' },
    capabilities: { events: ['player.died'], effects: ['currency.grant'] },
  };
  let n = 0;
  const died = () => ({
    type: 'event' as const,
    id: `e${++n}`,
    name: 'player.died',
    at: new Date().toISOString(),
  });

  function setup(chance = 1) {
    let now = new Date('2026-11-21T12:00:00Z');
    let ids = 0;
    const store = new MemoryProgressStore();
    const engine = new Engine({
      random: () => 0,
      pack: { id: 'p', title: 'P', language: 'en' },
      questions: lesson,
      store,
      mechanics: [new DeathRecovery({ cooldownMs: 0 })],
      rewards: { xpForCorrect: 10, effects: [{ name: 'currency.grant', amount: 50 }] },
      why: { chance, bonusPercent: 50 },
      clock: () => now,
      newId: () => `id${++ids}`,
    });
    engine.gameConnected(hello);
    const advance = (ms: number) => {
      now = new Date(now.getTime() + ms);
    };
    const answerRight = () => {
      const c = engine.activeChallenge;
      if (!c) throw new Error('no challenge');
      const q = lesson.find((x) => x.type === 'multiple-choice' && x.prompt === c.view.prompt);
      const index =
        c.followUp === 'why'
          ? -1
          : (q as Extract<Question, { type: 'multiple-choice' }>).answerIndex;
      return engine.handleAnswer({
        type: 'answer',
        challengeId: c.id,
        answer: { kind: 'choice', index },
      });
    };
    return { engine, store, advance, answerRight };
  }

  it('asks why after the feedback had time, and a right why gives the bonus and an easy review', () => {
    const { engine, store, advance, answerRight } = setup();
    engine.handleGameEvent('sim', died());
    const asked = engine.activeChallenge;
    answerRight();
    expect(store.xp).toBe(10);
    const goodDue = new Date(store.getCard(lesson[0]?.id as string)?.due ?? 0);
    // Nothing else is asked while the why waits, and it waits for the feedback.
    expect(engine.handleGameEvent('sim', died())).toEqual([]);
    expect(engine.tick().some((o) => o.message.type === 'challenge')).toBe(false);
    advance(WHY_DELAY_MS);
    const out = engine.tick();
    const why = out.find((o) => o.message.type === 'challenge')?.message;
    if (why?.type !== 'challenge' || why.view.kind !== 'multiple-choice') throw new Error('no why');
    expect(why.followUp).toBe('why');
    expect(why.view.choices).toHaveLength(3);
    expect(why.offer).toEqual([
      { kind: 'xp', name: 'xp', amount: 5 },
      { kind: 'effect', name: 'currency.grant', amount: 25 },
    ]);
    expect(JSON.stringify(why)).not.toContain('answerIndex');
    expect(asked?.id).not.toBe(why.id);

    const reason = 'The Sun is a star that gives us light and heat.';
    const res = engine.handleAnswer({
      type: 'answer',
      challengeId: why.id,
      answer: { kind: 'choice', index: why.view.choices.indexOf(reason) },
    });
    const feedback = res.find((o) => o.message.type === 'feedback')?.message;
    expect(feedback).toMatchObject({ correct: true, explanation: reason });
    expect(res.some((o) => o.to === 'game' && o.message.params.amount === 25)).toBe(true);
    expect(store.xp).toBe(15);
    // Same review, graded "easy": due later than "good", and not counted twice.
    const easyDue = new Date(store.getCard(lesson[0]?.id as string)?.due ?? 0);
    expect(easyDue.getTime()).toBeGreaterThan(goodDue.getTime());
    expect(store.getCard(lesson[0]?.id as string)?.reps).toBe(1);
    expect(store.streak).toBe(1);
    expect(store.answeredOn(new Date('2026-11-21T12:00:00Z'))).toBe(1);
  });

  it('a wrong why takes nothing away and shows the reason', () => {
    const { engine, store, advance, answerRight } = setup();
    engine.handleGameEvent('sim', died());
    answerRight();
    const before = store.getCard(lesson[0]?.id as string)?.due;
    advance(WHY_DELAY_MS);
    engine.tick();
    const res = answerRight(); // index -1: wrong
    expect(res.find((o) => o.message.type === 'feedback')?.message).toMatchObject({
      correct: false,
      rewards: [],
    });
    expect(store.xp).toBe(10);
    expect(store.streak).toBe(1);
    expect(store.getCard(lesson[0]?.id as string)?.due).toEqual(before);
  });

  it('never twice in a row, and never when the chance is 0', () => {
    const { engine, advance, answerRight } = setup();
    engine.handleGameEvent('sim', died());
    answerRight();
    advance(WHY_DELAY_MS);
    engine.tick();
    answerRight();
    engine.handleGameEvent('sim', died());
    answerRight();
    advance(WHY_DELAY_MS);
    expect(engine.tick().some((o) => o.message.type === 'challenge')).toBe(false);

    const off = setup(0);
    off.engine.handleGameEvent('sim', died());
    off.answerRight();
    off.advance(WHY_DELAY_MS);
    expect(off.engine.tick().some((o) => o.message.type === 'challenge')).toBe(false);
  });
});
