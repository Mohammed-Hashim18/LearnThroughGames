import type { Question } from '@game-learning/content';
import { describe, expect, it } from 'vitest';
import { daysToExam, examSoon, MemoryProgressStore } from './engine.ts';
import { QuestionScheduler } from './scheduler.ts';

const day = (d: number, h = 12) => new Date(2026, 11, d, h); // December 2026, local

describe('exam countdown', () => {
  it('counts days to the exam and knows when it is soon', () => {
    expect(daysToExam(day(1), '2026-12-10')).toBe(9);
    expect(daysToExam(day(10, 23), '2026-12-10')).toBe(0);
    expect(daysToExam(day(11), '2026-12-10')).toBe(-1);
    expect(daysToExam(day(1), 'soon')).toBeUndefined();
    expect(examSoon(day(1), '2026-12-10')).toBe(true);
    expect(examSoon(day(1), '2026-12-31')).toBe(false); // 30 days
    expect(examSoon(day(11), '2026-12-10')).toBe(false); // over
    expect(examSoon(day(1), '')).toBe(false);
  });

  it('every question gets its turn: the one reviewed longest ago comes first', () => {
    const questions: Question[] = ['q1', 'q2', 'q3', 'q4'].map((id) => ({
      id,
      type: 'true-false',
      factIds: ['f'],
      prompt: id,
      answer: true,
      explanation: '',
      difficulty: 1,
    }));
    const store = new MemoryProgressStore();
    const scheduler = new QuestionScheduler(questions, store, { random: () => 0 });
    // All four answered right, q3 longest ago: nothing is due for days.
    scheduler.record('q3', true, day(1));
    scheduler.record('q1', true, day(2));
    scheduler.record('q2', true, day(3));
    scheduler.record('q4', true, day(4));
    // A new scheduler (a new session), so "recently asked" plays no part.
    const fresh = new QuestionScheduler(questions, store, { random: () => 0 });
    expect(fresh.next(day(5), undefined, () => true, true).id).toBe('q3');
  });
});
