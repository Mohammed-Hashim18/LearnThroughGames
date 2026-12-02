import type { Question } from '@game-learning/content';
import { describe, expect, it } from 'vitest';
import {
  addAnswer,
  answerText,
  buildReport,
  earnedCertificates,
  mistakes,
  type ReportInput,
} from './report.ts';

const at = (minute: number) => new Date(Date.UTC(2026, 10, 23, 10, minute));

function input(overrides: Partial<ReportInput> = {}): ReportInput {
  return {
    lessons: [{ id: 'l1', title: 'Cells', unitTitle: 'Unit 1' }],
    facts: [
      { id: 'f1', lessonId: 'l1', statement: 'Cells are the units of life.' },
      { id: 'f2', lessonId: 'l1', statement: 'A microscope makes things look bigger.' },
      { id: 'f3', lessonId: 'l1', statement: 'Cells have a membrane.' },
      { id: 'f4', lessonId: 'l1', statement: 'Never asked.' },
    ],
    questions: [
      { id: 'q1', factIds: ['f1'] },
      { id: 'q2', factIds: ['f2'] },
      { id: 'q3', factIds: ['f3'] },
      { id: 'q4', factIds: ['f4'] },
    ],
    cards: {
      q1: { state: 2, reps: 3, lapses: 0 },
      q2: { state: 1, reps: 2, lapses: 0 },
      q3: { state: 3, reps: 3, lapses: 1 },
    },
    answers: {
      q1: { asked: 3, right: 3, lastAt: at(3).toISOString(), lastCorrect: true },
      q2: { asked: 2, right: 2, lastAt: at(2).toISOString(), lastCorrect: true },
      q3: { asked: 3, right: 1, lastAt: at(4).toISOString(), lastCorrect: false },
    },
    xp: 50,
    ...overrides,
  };
}

describe('buildReport', () => {
  it('sorts facts into strong, learning, weak and not seen', () => {
    const report = buildReport(input());
    const status = Object.fromEntries(report.lessons[0]?.facts.map((f) => [f.id, f.status]) ?? []);
    expect(status).toEqual({ f1: 'strong', f2: 'learning', f3: 'weak', f4: 'not-seen' });
    expect(report.lessons[0]?.counts).toEqual({ strong: 1, learning: 1, weak: 1, 'not-seen': 1 });
    expect(report.totals).toMatchObject({ facts: 4, asked: 8, right: 6 });
    expect(report.xp).toBe(50);
  });

  it('marks a fact weak when its last answer was wrong, even with a good record', () => {
    const report = buildReport(
      input({
        answers: { q1: { asked: 10, right: 9, lastAt: at(9).toISOString(), lastCorrect: false } },
      }),
    );
    expect(report.lessons[0]?.facts[0]?.status).toBe('weak');
  });

  it('works with old progress files that have only cards', () => {
    const { answers: _none, ...old } = input();
    const report = buildReport(old);
    const status = report.lessons[0]?.facts.map((f) => f.status);
    expect(status).toEqual(['strong', 'learning', 'weak', 'not-seen']);
  });
});

describe('addAnswer', () => {
  it('counts answers and remembers the last one', () => {
    const first = addAnswer(undefined, true, at(1));
    const second = addAnswer(first, false, at(2));
    expect(second).toEqual({
      asked: 2,
      right: 1,
      lastAt: at(2).toISOString(),
      lastCorrect: false,
    });
  });
});

describe('daily goal', () => {
  const day = (d: number) => new Date(2026, 10, d, 15, 0);

  it('counts days per local day and keeps a streak until the day is over', async () => {
    const { addDay, dayStreak } = await import('./report.ts');
    let days = {};
    for (const d of [20, 21, 22]) for (let i = 0; i < 10; i++) days = addDay(days, true, day(d));
    // Today (the 23rd) not done yet: the streak still counts the three days before.
    expect(dayStreak(days, 10, day(23))).toBe(3);
    for (let i = 0; i < 10; i++) days = addDay(days, false, day(23));
    expect(dayStreak(days, 10, day(23))).toBe(4);
    // A missed day breaks it.
    expect(dayStreak(days, 10, day(25))).toBe(0);
  });

  it('builds a calendar of the last days, oldest first', async () => {
    const { addDay, lastDays } = await import('./report.ts');
    const days = addDay({}, true, day(23));
    const calendar = lastDays(days, 1, day(23), 7);
    expect(calendar).toHaveLength(7);
    expect(calendar.at(-1)).toEqual({ day: '2026-11-23', asked: 1, met: true });
    expect(calendar[0]?.met).toBe(false);
  });
});

describe('mistake notebook', () => {
  const q = (id: string, extra: Record<string, unknown>) =>
    ({
      id,
      factIds: ['f'],
      prompt: `P ${id}`,
      explanation: `Why ${id}`,
      difficulty: 1,
      ...extra,
    }) as never;
  const questions = [
    q('mc', { type: 'multiple-choice', choices: ['A', 'B'], answerIndex: 1 }),
    q('tf', { type: 'true-false', answer: false }),
    q('ok', { type: 'typed', answers: ['x'] }),
  ];
  const stat = (lastCorrect: boolean, lastAt: string) => ({
    asked: 1,
    right: 0,
    lastAt,
    lastCorrect,
  });

  it('lists what was wrong last time, newest first, with the right answer and why', () => {
    const list = mistakes(questions, {
      mc: stat(false, '2026-11-26T10:00:00Z'),
      tf: stat(false, '2026-11-27T10:00:00Z'),
      ok: stat(true, '2026-11-27T11:00:00Z'),
    });
    expect(list.map((m) => [m.questionId, m.answer])).toEqual([
      ['tf', 'false'],
      ['mc', 'B'],
    ]);
    expect(list[1]?.explanation).toBe('Why mc');
  });

  it('is empty without answers', () => {
    expect(mistakes(questions, undefined)).toEqual([]);
  });

  it('writes an order in the pack’s direction', () => {
    const order = {
      id: 'o',
      type: 'ordering',
      factIds: ['f'],
      prompt: 'Order',
      items: ['one', 'two'],
      explanation: '',
      difficulty: 1,
    } as Question;
    expect(answerText(order)).toBe('one → two');
    expect(answerText(order, 'ar')).toBe('one ← two');
  });
});

describe('earnedCertificates', () => {
  it("needs 80% of a lesson's facts strong", () => {
    const lesson = (id: string, strong: number, total: number) => ({
      id,
      title: id,
      counts: { strong, learning: total - strong, weak: 0, 'not-seen': 0 },
      facts: Array.from({ length: total }, () => ({}) as never),
    });
    const report = {
      xp: 0,
      totals: {} as never,
      lessons: [lesson('a', 4, 5), lesson('b', 3, 5), lesson('c', 0, 0)],
    };
    expect(earnedCertificates(report).map((l) => l.id)).toEqual(['a']);
  });
});
