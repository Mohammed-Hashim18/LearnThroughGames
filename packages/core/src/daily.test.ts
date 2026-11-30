import type { Question } from '@game-learning/content';
import { createEmptyCard, fsrs, type Grade, Rating } from 'ts-fsrs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  addDays,
  dailyProgress,
  dayMark,
  dayNoon,
  pickDailyQuestion,
  rankForReview,
  streakDays,
} from './daily.ts';
import { Engine, MemoryProgressStore } from './engine.ts';
import { addDay, type DayStats, dayKey, dayStreak, lastDays } from './report.ts';

const originalTz = process.env.TZ;
afterEach(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

describe('day keys', () => {
  it('adds days across months, years and leap days', () => {
    expect(addDays('2026-11-28', 1)).toBe('2026-11-29');
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2026-11-28', -28)).toBe('2026-10-31');
  });

  it('works the same on days clocks change (DST), in any time zone', () => {
    // Santiago changes clocks at midnight: some local midnights do not exist there.
    for (const tz of ['America/Santiago', 'Europe/Berlin', 'America/New_York', 'Asia/Aden']) {
      process.env.TZ = tz;
      expect(addDays('2026-09-05', 1)).toBe('2026-09-06');
      expect(addDays('2026-03-29', -1)).toBe('2026-03-28');
      expect(addDays('2026-11-01', 1)).toBe('2026-11-02');
      expect(dayKey(dayNoon('2026-09-06'))).toBe('2026-09-06');
      expect(dayKey(dayNoon('2026-03-29'))).toBe('2026-03-29');
    }
  });

  it('rejects text that is not a day', () => {
    expect(() => addDays('yesterday', 1)).toThrow();
  });
});

// ── Picking ────────────────────────────────────────────────────────────────────

const q = (id: string, type = 'multiple-choice') => ({ id, type });
const curve = fsrs({ enable_fuzz: false, enable_short_term: false });

/** A card reviewed at `at` with these ratings (one review per day before it). */
function cardAfter(ratings: Rating[], at: Date) {
  let card = createEmptyCard(at);
  ratings.forEach((rating, i) => {
    const when = new Date(at.getTime() - (ratings.length - 1 - i) * 86_400_000);
    card = curve.next(card, when, rating as Grade).card;
  });
  // As saved in the progress file (dates become strings).
  return JSON.parse(JSON.stringify(card));
}

describe('question of the day', () => {
  const now = new Date(2026, 10, 28, 9);
  const day = dayKey(now);

  it('picks the seen question most at risk of being forgotten', () => {
    const cards: Record<string, ReturnType<typeof cardAfter>> = {
      strong: cardAfter([Rating.Good, Rating.Good, Rating.Good], new Date(2026, 10, 27)),
      old: cardAfter([Rating.Good], new Date(2026, 9, 1)),
      forgotten: cardAfter([Rating.Good, Rating.Again], new Date(2026, 10, 20)),
    };
    const input = {
      questions: [q('new1'), q('strong'), q('old'), q('forgotten')],
      getCard: (id: string) => cards[id],
      day,
    };
    const ranked = rankForReview(input);
    expect(ranked[0]).toBe('old');
    expect(ranked.indexOf('strong')).toBeLessThan(ranked.indexOf('new1'));
    expect(ranked.at(-1)).toBe('new1');
    expect(pickDailyQuestion(input)).toBe('old');
  });

  it('is the same every time for the same day, and varies between days', () => {
    const questions = Array.from({ length: 5 }, (_, i) => q(`n${i}`));
    const input = { questions, getCard: () => undefined, seed: 'pack', day };
    expect(pickDailyQuestion(input)).toBe(pickDailyQuestion(input));
    const picks = new Set(
      Array.from({ length: 10 }, (_, i) => pickDailyQuestion({ ...input, day: addDays(day, i) })),
    );
    expect(picks.size).toBeGreaterThan(1);
  });

  it('picks new questions only among the next few in pack order', () => {
    const questions = Array.from({ length: 30 }, (_, i) => q(`n${i}`));
    for (let i = 0; i < 20; i++) {
      const pick = pickDailyQuestion({ questions, getCard: () => undefined, day: addDays(day, i) });
      expect(Number(pick?.slice(1))).toBeLessThan(5);
    }
  });

  it('skips excluded questions and prefers kinds the screens can show', () => {
    const questions = [q('a'), q('b', 'matching'), q('c')];
    const base = { questions, getCard: () => undefined, day };
    expect(rankForReview({ ...base, exclude: new Set(['a', 'c']) })).toEqual(['b']);
    expect(
      rankForReview({ ...base, exclude: new Set(['a', 'c']), kinds: new Set(['true-false']) }),
    ).toEqual(['b']);
    expect(rankForReview({ ...base, kinds: new Set(['multiple-choice']) })).not.toContain('b');
    expect(pickDailyQuestion({ ...base, questions: [] })).toBeUndefined();
  });
});

// ── Streak with shields ────────────────────────────────────────────────────────

/** Days from a compact list: "met", "shield" (review only), "some" (a few answers). */
function history(today: string, marks: ('met' | 'shield' | 'some' | 'none')[], tz = 0) {
  const days: Record<string, DayStats> = {};
  marks.forEach((mark, i) => {
    const key = addDays(today, -(marks.length - 1 - i));
    if (mark === 'met') days[key] = { asked: 10, right: 8, tz };
    if (mark === 'some') days[key] = { asked: 2, right: 1, tz };
    if (mark === 'shield') {
      days[key] = { asked: 5, right: 4, tz, qotd: 'q', qotdCorrect: true };
      days[key].review = ['q', 'a', 'b', 'c', 'd'];
    }
  });
  return days;
}

describe('streak with shields', () => {
  const rules = { goal: 10, reviewSize: 5 };
  const today = '2026-11-28';

  it('marks days: goal met, kept by a review, some answers, nothing', () => {
    expect(dayMark({ asked: 10, right: 0 }, rules)).toBe('met');
    expect(dayMark({ asked: 5, right: 0, review: ['1', '2', '3', '4', '5'] }, rules)).toBe(
      'shield',
    );
    expect(dayMark({ asked: 4, right: 0, review: ['1', '2', '3', '4'] }, rules)).toBe('some');
    expect(dayMark({ asked: 5, right: 0, review: ['1', '2', '3', '4', '5'] }, { goal: 10 })).toBe(
      'some',
    );
    expect(dayMark({ asked: 0, right: 0, qotd: 'q' }, rules)).toBe('none');
    expect(dayMark(undefined, rules)).toBe('none');
  });

  it('a review day keeps the streak and counts in it', () => {
    const days = history(today, ['met', 'shield', 'met', 'met']);
    expect(streakDays(days, rules, today)).toBe(4);
    // Shields off: the review day breaks it.
    expect(streakDays(days, { goal: 10 }, today)).toBe(2);
  });

  it('a short review (fewer questions than needed) does not keep it', () => {
    const days = history(today, ['met', 'shield', 'met']);
    const middle = days[addDays(today, -1)];
    if (middle) middle.review = ['q', 'a'];
    expect(streakDays(days, rules, today)).toBe(1);
    expect(streakDays(days, { goal: 10, reviewSize: 2 }, today)).toBe(3);
  });

  it('is not lost before today is over', () => {
    const days = history(addDays(today, -1), ['met', 'shield']);
    expect(streakDays(days, rules, today)).toBe(2);
    // The next day without anything: gone.
    expect(streakDays(days, rules, addDays(today, 1))).toBe(0);
  });

  it('no daily goal means no streak', () => {
    expect(streakDays(history(today, ['met']), { goal: 0, reviewSize: 5 }, today)).toBe(0);
  });

  it('forgives a date skipped by flying east over the date line', () => {
    // Recorded in Honolulu (UTC-10), then in Tokyo (UTC+9): the 27th never happened there.
    const days = history(addDays(today, -2), ['met', 'met'], -600);
    days[today] = { asked: 10, right: 10, tz: 540 };
    expect(streakDays(days, rules, today)).toBe(3);
    // The same gap without travel breaks the streak.
    const home = history(addDays(today, -2), ['met', 'met'], 540);
    home[today] = { asked: 10, right: 10, tz: 540 };
    expect(streakDays(home, rules, today)).toBe(1);
  });

  it('counts by the player local days, also when clocks change', () => {
    process.env.TZ = 'Europe/Berlin';
    let days: Record<string, DayStats> = {};
    // Late evening answers on the night clocks go back (25 October 2026), and the day after.
    for (let i = 0; i < 10; i++) days = addDay(days, true, new Date(2026, 9, 24, 23, 30));
    for (let i = 0; i < 10; i++) days = addDay(days, true, new Date(2026, 9, 25, 23, 30));
    for (let i = 0; i < 10; i++) days = addDay(days, true, new Date(2026, 9, 26, 0, 30));
    expect(Object.keys(days).sort()).toEqual(['2026-10-24', '2026-10-25', '2026-10-26']);
    expect(dayStreak(days, 10, new Date(2026, 9, 26, 23, 59))).toBe(3);
    expect(days['2026-10-24']?.tz).toBe(120);
    expect(days['2026-10-26']?.tz).toBe(60);
  });

  it('works on a day that has no local midnight (Santiago)', () => {
    process.env.TZ = 'America/Santiago';
    // Clocks jump from 00:00 to 01:00 on 6 September 2026 there.
    const days = history('2026-09-06', ['met', 'met', 'met']);
    expect(dayStreak(days, 10, new Date(2026, 8, 6, 1, 15))).toBe(3);
    expect(lastDays(days, 10, new Date(2026, 8, 6, 1, 15), 3).map((d) => d.day)).toEqual([
      '2026-09-04',
      '2026-09-05',
      '2026-09-06',
    ]);
  });

  it('shows shields in the calendar', () => {
    const days = history(today, ['met', 'shield', 'some']);
    const calendar = lastDays(days, 10, dayNoon(today), 4, 5);
    expect(calendar.map((d) => d.mark)).toEqual(['none', 'met', 'shield', 'some']);
    expect(calendar[2]).toMatchObject({ met: false, shield: true });
  });

  it('reports today’s review progress', () => {
    expect(dailyProgress(undefined, 5)).toEqual({ answered: false, done: 0, needed: 5 });
    expect(dailyProgress({ asked: 1, right: 0, qotdCorrect: false, review: ['q'] }, 0)).toEqual({
      answered: true,
      correct: false,
      done: 1,
      needed: 1,
    });
  });
});

// ── In the engine ──────────────────────────────────────────────────────────────

const questions: Question[] = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({
  id,
  type: 'true-false',
  factIds: [`f-${id}`],
  prompt: `Statement ${id}`,
  answer: true,
  explanation: `Because ${id}.`,
  difficulty: 1,
}));

function setup(daily = { xp: 20, reviewSize: 3, shields: true }) {
  let now = new Date(2026, 10, 28, 18);
  let ids = 0;
  const store = new MemoryProgressStore();
  const engine = new Engine({
    pack: { id: 'p', title: 'P', language: 'en' },
    questions,
    store,
    mechanics: [],
    rewards: { xpForCorrect: 10, effects: [{ name: 'currency.grant', amount: 50 }] },
    dailyGoal: 10,
    daily,
    clock: () => now,
    newId: () => `id${++ids}`,
    random: () => 0,
  });
  return {
    engine,
    store,
    setNow: (d: Date) => {
      now = d;
    },
  };
}

function ask(engine: Engine) {
  const [out] = engine.handleDailyAsk();
  if (out?.to !== 'reply' || out.message.type !== 'daily.question') throw new Error('no question');
  return out.message;
}

function answer(engine: Engine, id: string, value: boolean) {
  const out = engine.handleDailyAnswer({
    type: 'daily.answer',
    id,
    answer: { kind: 'boolean', value },
  });
  const feedback = out.find((o) => o.message.type === 'daily.feedback')?.message;
  if (feedback?.type !== 'daily.feedback') throw new Error('no feedback');
  return { feedback, out };
}

describe('daily review in the engine', () => {
  it('asks the same question of the day on every screen until it is answered', () => {
    const { engine, store } = setup();
    const first = ask(engine);
    const again = ask(engine);
    expect(first.step).toBe(0);
    expect(first.steps).toBe(3);
    expect(first.xp).toBe(20);
    expect(again.view.prompt).toBe(first.view.prompt);
    expect(store.days()['2026-11-28']?.qotd).toBeDefined();
    // Only the newest copy can be answered.
    expect(
      engine.handleDailyAnswer({
        type: 'daily.answer',
        id: first.id,
        answer: { kind: 'boolean', value: true },
      }),
    ).toEqual([]);
  });

  it('a right answer gives the daily XP, counts for the day and starts the review', () => {
    const { engine, store } = setup();
    const question = ask(engine);
    const { feedback, out } = answer(engine, question.id, true);
    expect(feedback).toMatchObject({ correct: true, step: 0, done: 1, needed: 3 });
    expect(feedback.rewards).toEqual([{ kind: 'xp', name: 'xp', amount: 20 }]);
    expect(store.xp).toBe(20);
    expect(store.answeredOn(new Date(2026, 10, 28))).toBe(1);
    const state = out.find((o) => o.to === 'clients')?.message;
    expect(state?.type === 'state' && state.daily).toMatchObject({
      answered: true,
      correct: true,
      done: 1,
      needed: 3,
      dayStreak: 0,
    });
    // Spaced repetition heard it too.
    expect(store.getCard(store.days()['2026-11-28']?.qotd ?? '')).toBeDefined();
  });

  it('a wrong answer counts too, with no XP and a lesson pointer', () => {
    const { engine, store } = setup();
    const { feedback } = answer(engine, ask(engine).id, false);
    expect(feedback.correct).toBe(false);
    expect(feedback.rewards).toEqual([]);
    expect(store.xp).toBe(0);
    expect(store.days()['2026-11-28']).toMatchObject({
      qotdCorrect: false,
      review: [expect.any(String)],
    });
  });

  it('follow-up questions are new ones, then the review is done and keeps the streak', () => {
    const { engine, store, setNow } = setup();
    const seen = new Set<string>();
    for (let step = 0; step < 3; step++) {
      const question = ask(engine);
      expect(question.step).toBe(step);
      expect(seen.has(question.view.prompt)).toBe(false);
      seen.add(question.view.prompt);
      const { feedback } = answer(engine, question.id, true);
      expect(feedback.done).toBe(step + 1);
      if (step > 0) expect(feedback.rewards[0]?.amount).toBe(10);
    }
    expect(store.xp).toBe(40);
    // Done for today: asking again only gets the state.
    const [done] = engine.handleDailyAsk();
    expect(done?.message.type).toBe('state');
    expect(engine.state().daily).toMatchObject({ done: 3, needed: 3, dayStreak: 1 });
    // Tomorrow: a fresh question of the day, and the streak still stands until the day ends.
    setNow(new Date(2026, 10, 29, 8));
    expect(engine.state().daily).toMatchObject({ answered: false, done: 0, dayStreak: 1 });
    expect(ask(engine).step).toBe(0);
  });

  it('without shields the review does not keep the streak', () => {
    const { engine } = setup({ xp: 20, reviewSize: 1, shields: false });
    answer(engine, ask(engine).id, true);
    expect(engine.state().daily).toMatchObject({
      done: 1,
      needed: 1,
      dayStreak: 0,
      shields: false,
    });
  });

  it('is off without daily options: no state, asking gets the state', () => {
    const store = new MemoryProgressStore();
    const engine = new Engine({
      pack: { id: 'p', title: 'P', language: 'en' },
      questions,
      store,
      mechanics: [],
      rewards: { xpForCorrect: 10, effects: [] },
    });
    expect(engine.state().daily).toBeUndefined();
    expect(engine.handleDailyAsk()[0]?.message.type).toBe('state');
    expect(
      engine.handleDailyAnswer({
        type: 'daily.answer',
        id: 'x',
        answer: { kind: 'boolean', value: true },
      }),
    ).toEqual([]);
  });

  it('does not touch a game question on screen, or the right-in-a-row streak', () => {
    const { engine, store } = setup();
    store.setStreak(4);
    answer(engine, ask(engine).id, false);
    expect(store.streak).toBe(4);
    expect(engine.activeChallenge).toBeUndefined();
  });

  it('an answer after midnight counts as a review question of the new day', () => {
    const { engine, store, setNow } = setup();
    const question = ask(engine);
    setNow(new Date(2026, 10, 29, 0, 5));
    const { feedback } = answer(engine, question.id, true);
    expect(feedback.rewards[0]?.amount).toBe(10);
    expect(store.days()['2026-11-29']).toMatchObject({ review: [expect.any(String)] });
    expect(store.days()['2026-11-29']?.qotdCorrect).toBeUndefined();
  });
});
