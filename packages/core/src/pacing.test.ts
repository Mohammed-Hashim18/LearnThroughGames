import { describe, expect, it } from 'vitest';
import { CalmQueue, QuestionBudget, RollingWindow, SkipBackOff } from './pacing.ts';

const MIN = 60_000;
const wait = { calmMaxWaitMs: 60_000, calmFallback: 'drop' as const };

describe('RollingWindow', () => {
  it('forgets what is older than the window', () => {
    const w = new RollingWindow(1000);
    w.add(0);
    w.add(500);
    expect(w.count(900)).toBe(2);
    expect(w.count(1200)).toBe(1);
    expect(w.count(1600)).toBe(0);
  });
});

describe('QuestionBudget', () => {
  it('allows at most N per rolling hour', () => {
    const b = new QuestionBudget();
    for (let i = 0; i < 3; i++) {
      expect(b.allows('timer', i * MIN, 3)).toBe(true);
      b.record('timer', i * MIN);
    }
    expect(b.allows('player.died', 10 * MIN, 3)).toBe(false);
    // The first one leaves the window an hour after it was asked.
    expect(b.allows('player.died', 60 * MIN, 3)).toBe(true);
  });

  it('never caps with 0, and never counts the warm-up or study breaks', () => {
    const b = new QuestionBudget();
    for (let i = 0; i < 50; i++) b.record('timer', i);
    expect(b.allows('timer', 100, 0)).toBe(true);
    const c = new QuestionBudget();
    for (let i = 0; i < 5; i++) c.record('study-break', i);
    c.record('warm-up', 6);
    expect(c.allows('timer', 10, 1)).toBe(true);
    expect(c.allows('study-break', 10, 1)).toBe(true);
  });
});

describe('SkipBackOff', () => {
  it('starts after 3 skips in 10 minutes and lasts 15 minutes', () => {
    const b = new SkipBackOff();
    expect(b.skip(0)).toBe(false);
    expect(b.skip(4 * MIN)).toBe(false);
    expect(b.scale(5 * MIN)).toBe(1);
    expect(b.skip(9 * MIN)).toBe(true); // the third within 10 minutes: say it once
    expect(b.scale(9 * MIN)).toBe(2);
    expect(b.skip(10 * MIN)).toBe(false); // more skips while backing off say nothing
    expect(b.scale(23 * MIN)).toBe(2);
    expect(b.scale(24 * MIN)).toBe(1);
  });

  it('does not start when the skips are spread out', () => {
    const b = new SkipBackOff();
    expect(b.skip(0)).toBe(false);
    expect(b.skip(6 * MIN)).toBe(false);
    expect(b.skip(12 * MIN)).toBe(false); // the first is 12 minutes old
    expect(b.scale(12 * MIN)).toBe(1);
  });

  it('can be reset', () => {
    const b = new SkipBackOff({ skips: 1 });
    expect(b.skip(0)).toBe(true);
    b.reset();
    expect(b.active(1)).toBe(false);
  });
});

describe('CalmQueue', () => {
  it('releases the question at the first calm moment', () => {
    const q = new CalmQueue<string>();
    q.request('timer', 0);
    expect(q.poll(1000, false, true, wait)).toEqual({ kind: 'wait' });
    expect(q.poll(2000, true, false, wait)).toEqual({ kind: 'wait' }); // something on screen
    expect(q.poll(3000, true, true, wait)).toEqual({ kind: 'ask', item: 'timer', late: false });
    expect(q.waiting).toBeUndefined();
  });

  it('keeps one question: later requests do not pile up', () => {
    const q = new CalmQueue<string>();
    q.request('timer', 0);
    q.request('area.entered', 10);
    expect(q.poll(20, true, true, wait)).toMatchObject({ item: 'timer' });
    expect(q.poll(30, true, true, wait)).toEqual({ kind: 'wait' });
  });

  it('drops the question after the longest wait', () => {
    const q = new CalmQueue<string>();
    q.request('timer', 0);
    expect(q.poll(59_999, false, true, wait)).toEqual({ kind: 'wait' });
    expect(q.poll(60_000, false, true, wait)).toEqual({ kind: 'drop', item: 'timer' });
    expect(q.waiting).toBeUndefined();
  });

  it('asks anyway after the longest wait with the "ask" fallback, unless the screen is busy', () => {
    const ask = { calmMaxWaitMs: 1000, calmFallback: 'ask' as const };
    const q = new CalmQueue<string>();
    q.request('timer', 0);
    expect(q.poll(1000, false, true, ask)).toEqual({ kind: 'ask', item: 'timer', late: true });
    q.request('timer', 2000);
    expect(q.poll(3000, false, false, ask)).toEqual({ kind: 'drop', item: 'timer' });
  });
});
