import type { Question } from '@game-learning/content';
import { describe, expect, it } from 'vitest';
import { checkReport, pickCheckQuestions, summarizeChecks } from './check.ts';

const tf = (id: string, fact: string): Question => ({
  id,
  type: 'true-false',
  factIds: [fact],
  prompt: id,
  answer: true,
  explanation: '.',
  difficulty: 1,
});
const typed = (id: string, fact: string): Question => ({
  id,
  type: 'typed',
  factIds: [fact],
  prompt: id,
  answers: ['x'],
  explanation: '.',
  difficulty: 1,
});

// Three lessons: a1-a4 in lesson A, b1-b2 in B, c1 in C; t1 is typed (never used).
const questions = [
  tf('a1', 'fa'),
  tf('a2', 'fa'),
  tf('a3', 'fa'),
  tf('a4', 'fa'),
  tf('b1', 'fb'),
  tf('b2', 'fb'),
  tf('c1', 'fc'),
  typed('t1', 'fc'),
];
const facts = [
  { id: 'fa', lessonId: 'A' },
  { id: 'fb', lessonId: 'B' },
  { id: 'fc', lessonId: 'C' },
];

describe('the learning check', () => {
  it('takes one question from each lesson in turn, then more from the bigger ones', () => {
    const picked = pickCheckQuestions(questions, facts, 5, () => 0);
    expect(picked).toHaveLength(5);
    // Every lesson is in the first round.
    expect(
      picked
        .slice(0, 3)
        .map((id) => id[0])
        .sort(),
    ).toEqual(['a', 'b', 'c']);
    expect(picked).not.toContain('t1');
    expect(new Set(picked).size).toBe(5);
  });

  it('uses only questions with one clear answer, and fewer when the pack is small', () => {
    const picked = pickCheckQuestions([tf('x', 'fa'), typed('y', 'fa')], facts, 5);
    expect(picked).toEqual(['x']);
  });

  it('summarises the first and the latest score and the change', () => {
    expect(summarizeChecks([])).toEqual({ checks: 0 });
    const one = summarizeChecks([{ at: '2026-11-27T10:00:00Z', right: 2, total: 5 }]);
    expect(one.gain).toBeUndefined();
    const two = summarizeChecks([
      { at: '2026-11-27T10:00:00Z', right: 2, total: 5 },
      { at: '2026-11-28T10:00:00Z', right: 3, total: 5 },
      { at: '2026-11-29T10:00:00Z', right: 4, total: 5 },
    ]);
    expect(two).toMatchObject({ checks: 3, first: { right: 2 }, latest: { right: 4 }, gain: 2 });
  });

  it('writes an anonymous report with dates and scores only', () => {
    const text = checkReport(
      [
        { at: '2026-11-27T10:00:00Z', right: 2, total: 5 },
        { at: '2026-11-29T10:00:00Z', right: 4, total: 5 },
      ],
      'Amazing animals',
    );
    expect(text).toBe(
      'Learning check: Amazing animals\n1. 2026-11-27: 2/5\n2. 2026-11-29: 4/5\nChange: +2',
    );
  });
});
