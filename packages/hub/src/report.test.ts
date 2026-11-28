import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProgressFile } from './progress-store.ts';
import { formatReport, packReport, reportHtml } from './report.ts';

const examplePack = resolve(import.meta.dirname, '../../../content/examples/solar-system');

describe('packReport', () => {
  it('reports facts from a pack and a progress file', async () => {
    const report = await packReport(examplePack, { version: 1, xp: 0, streak: 0, cards: {} });
    expect(report.totals.facts).toBeGreaterThan(0);
    expect(report.totals['not-seen']).toBe(report.totals.facts);
  });

  it('lists weak facts with their score', async () => {
    const empty = await packReport(examplePack, { version: 1, xp: 0, streak: 0, cards: {} });
    const lesson = empty.lessons.find((l) => l.facts.length > 0);
    const fact = lesson?.facts[0];
    if (!fact) throw new Error('example pack has no facts');

    // Find a question that tests this fact and answer it wrong twice.
    const { Pack } = await import('@game-learning/content/fs');
    const questions = await new Pack(examplePack).readQuestions();
    const question = questions.find((q) => q.factIds.includes(fact.id));
    if (!question) throw new Error('fact has no question');
    const progress: ProgressFile = {
      version: 1,
      xp: 10,
      streak: 0,
      cards: { [question.id]: { state: 1, reps: 2, lapses: 0 } as never },
      answers: {
        [question.id]: { asked: 2, right: 0, lastAt: '2026-11-23T10:00:00Z', lastCorrect: false },
      },
    };
    const text = formatReport(await packReport(examplePack, progress));
    expect(text).toContain('XP 10');
    expect(text).toContain(`${fact.id}  0/2`);
  });
});

describe('reportHtml', () => {
  it('escapes pack text and uses right-to-left for Arabic', () => {
    const html = reportHtml(
      {
        xp: 5,
        totals: { strong: 0, learning: 0, weak: 1, 'not-seen': 0, facts: 1, asked: 2, right: 0 },
        lessons: [
          {
            id: 'l1',
            title: '<b>درس</b>',
            counts: { strong: 0, learning: 0, weak: 1, 'not-seen': 0 },
            facts: [{ id: 'f1', statement: 'a < b', status: 'weak', asked: 2, right: 0 }],
          },
        ],
      },
      { title: 'علوم', language: 'ar' },
    );
    expect(html).toContain('dir="rtl"');
    expect(html).not.toContain('<b>درس</b>');
    expect(html).toContain('a &#60; b');
    expect(html).not.toContain('<script');
  });
});

describe('streak shields in the report', () => {
  it('keeps the streak on a review day and shows a shield in the calendar', async () => {
    const now = new Date(2026, 10, 28, 12);
    const review = ['a', 'b', 'c', 'd', 'e'];
    const progress = {
      version: 1 as const,
      xp: 0,
      streak: 0,
      cards: {},
      days: {
        '2026-11-26': { asked: 10, right: 9 },
        '2026-11-27': { asked: 5, right: 5, qotd: 'a', qotdCorrect: true, review },
        '2026-11-28': { asked: 10, right: 7 },
      },
    };
    const withShields = await packReport(examplePack, progress, {
      dailyGoal: 10,
      now,
      reviewSize: 5,
    });
    expect(withShields.daily?.streak).toBe(3);
    expect(withShields.daily?.calendar.at(-2)).toMatchObject({ day: '2026-11-27', shield: true });
    const html = reportHtml(withShields, { title: 'P', language: 'en' });
    expect(html).toContain('🛡');
    expect(html).toContain('streak shield');

    const without = await packReport(examplePack, progress, { dailyGoal: 10, now });
    expect(without.daily?.streak).toBe(1);
    expect(reportHtml(without, { title: 'P', language: 'en' })).not.toContain('🛡');
  });
});
