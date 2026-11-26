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
