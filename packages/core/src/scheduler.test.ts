import type { Question } from '@game-learning/content';
import { describe, expect, it } from 'vitest';
import { MemoryProgressStore } from './engine.ts';
import { QuestionScheduler, RETRY_AFTER } from './scheduler.ts';

const questions: Question[] = Array.from({ length: 12 }, (_, i) => ({
  id: `q${i + 1}`,
  type: 'true-false',
  factIds: [`f${i + 1}`],
  prompt: `Statement ${i + 1}`,
  answer: true,
  explanation: '.',
  difficulty: 1,
}));

function session(random = () => 0.5) {
  const store = new MemoryProgressStore();
  const scheduler = new QuestionScheduler(questions, store, { random });
  let now = new Date('2026-11-26T12:00:00Z');
  let last: string | undefined;
  const ask = (correct = true) => {
    const q = scheduler.next(now, last);
    scheduler.record(q.id, correct, now);
    last = q.id;
    now = new Date(now.getTime() + 60_000);
    return q.id;
  };
  return { ask, store, advance: (ms: number) => (now = new Date(now.getTime() + ms)) };
}

describe('QuestionScheduler', () => {
  it('does not repeat a question in a session while there are unseen ones', () => {
    const { ask } = session();
    const asked = Array.from({ length: 12 }, () => ask());
    expect(new Set(asked).size).toBe(12);
  });

  it('a right answer is not due again the same day (no ten-minute learning step)', () => {
    const { ask, store } = session();
    const id = ask(true);
    const due = new Date(store.getCard(id)?.due ?? 0).getTime();
    expect(due - new Date('2026-11-26T12:00:00Z').getTime()).toBeGreaterThan(20 * 3600_000);
  });

  it('a wrong answer comes back after a few other questions, not straight away', () => {
    const { ask } = session();
    const wrong = ask(false);
    const next = Array.from({ length: RETRY_AFTER }, () => ask());
    expect(next).not.toContain(wrong);
    expect(ask()).toBe(wrong);
  });

  it('mixes the order of new questions', () => {
    const orders = [0, 0.99].map((r) => {
      const { ask } = session(() => r);
      return Array.from({ length: 5 }, () => ask()).join(',');
    });
    expect(orders[0]).not.toBe(orders[1]);
  });

  it('brings back reviews when they are due (likely forgotten), days later', () => {
    const { ask, advance } = session();
    const first = Array.from({ length: 12 }, () => ask());
    advance(60 * 24 * 3600_000);
    const later = ask();
    expect(first).toContain(later);
  });
});

describe('QuestionScheduler: rules from issue #4', () => {
  const now = new Date('2026-11-26T12:00:00Z');

  it('with no history, new questions come from the start of the pack', () => {
    // random 0 always takes the first of the next few: plain pack order.
    const { ask } = session(() => 0);
    expect(Array.from({ length: 4 }, () => ask())).toEqual(['q1', 'q2', 'q3', 'q4']);
    // Any random: the first question is one of the first few in the pack, never from the end.
    for (const r of [0, 0.3, 0.6, 0.99]) {
      const scheduler = new QuestionScheduler(questions, new MemoryProgressStore(), {
        random: () => r,
      });
      const index = questions.indexOf(scheduler.next(now));
      expect(index, String(r)).toBeLessThan(questions.length / 2);
    }
  });

  it('never returns the excluded question while there are others', () => {
    for (const r of [0, 0.5, 0.99]) {
      const scheduler = new QuestionScheduler(questions, new MemoryProgressStore(), {
        random: () => r,
      });
      for (const q of questions.slice(0, 4)) {
        expect(scheduler.next(now, q.id).id).not.toBe(q.id);
      }
    }
  });

  it('returns the excluded question when it is the only one', () => {
    const only = questions.slice(0, 1);
    const scheduler = new QuestionScheduler(only, new MemoryProgressStore());
    expect(scheduler.next(now, 'q1').id).toBe('q1');
  });

  it('a wrong answer is due sooner than a right one', () => {
    const store = new MemoryProgressStore();
    const scheduler = new QuestionScheduler(questions, store);
    scheduler.record('q1', false, now);
    scheduler.record('q2', true, now);
    const due = (id: string) => new Date(store.getCard(id)?.due ?? 0).getTime();
    expect(due('q1')).toBeLessThan(due('q2'));
  });

  it('asks only allowed questions, and falls back to all when none are allowed', () => {
    const scheduler = new QuestionScheduler(questions, new MemoryProgressStore(), {
      random: () => 0,
    });
    expect(scheduler.next(now, undefined, (q) => q.id === 'q7').id).toBe('q7');
    expect(scheduler.next(now, undefined, () => false).id).toBe('q1');
  });
});
