import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProgressFile } from './progress-store.ts';
import {
  formatReport,
  knowsWhatTheyKnow,
  packKnowledgeMap,
  packReport,
  reportHtml,
} from './report.ts';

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

describe('certificates', () => {
  it('a lesson with most facts strong earns a certificate with the player and lesson', async () => {
    const empty = await packReport(examplePack, { version: 1, xp: 0, streak: 0, cards: {} });
    const none = reportHtml(empty, { title: 'Solar', language: 'en', player: 'Sara' });
    expect(none).not.toContain('class="certificate"');
    expect(none).toContain('to earn its certificate');

    // Make every fact of the first lesson strong.
    const lesson = empty.lessons.find((l) => l.facts.length > 0);
    if (!lesson) throw new Error('no lesson');
    const mastered = {
      ...empty,
      lessons: empty.lessons.map((l) =>
        l.id === lesson.id
          ? {
              ...l,
              counts: { strong: l.facts.length, learning: 0, weak: 0, 'not-seen': 0 },
            }
          : l,
      ),
    };
    const html = reportHtml(mastered, {
      title: 'Solar',
      language: 'en',
      player: 'Sara <3',
      now: new Date('2026-11-27T10:00:00Z'),
    });
    expect(html.match(/class="certificate"/g)).toHaveLength(1);
    expect(html).toContain('Sara &#60;3');
    expect(html).toContain(lesson.title);
    expect(html).toContain('27 November 2026');
    expect(html).toContain('@media print');
  });
});

describe('mistake notebook', () => {
  it('shows the questions missed last time with the right answer', async () => {
    const { Pack } = await import('@game-learning/content/fs');
    const questions = await new Pack(examplePack).readQuestions();
    const q = questions.find((x) => x.type === 'true-false');
    if (!q) throw new Error('no true/false question');
    const report = await packReport(examplePack, {
      version: 1,
      xp: 0,
      streak: 0,
      cards: {},
      answers: {
        [q.id]: { asked: 1, right: 0, lastAt: '2026-11-27T10:00:00Z', lastCorrect: false },
      },
    });
    expect(report.mistakes?.map((m) => m.questionId)).toEqual([q.id]);
    const html = reportHtml(report, { title: 'Solar', language: 'en' });
    expect(html).toContain('Mistake notebook');
    expect(html).toContain(q.answer ? 'Right answer: <bdi>True' : 'Right answer: <bdi>False');
  });
});

describe('"You know what you know"', () => {
  const report = (sure?: { asked: number; right: number }) =>
    reportHtml(
      {
        xp: 0,
        totals: { strong: 0, learning: 0, weak: 0, 'not-seen': 0, facts: 0, asked: 0, right: 0 },
        lessons: [],
        ...(sure ? { sure } : {}),
      },
      { title: 'Science', language: 'en' },
    );

  it('is earned with 9 in 10 right over 20 sure answers', () => {
    expect(knowsWhatTheyKnow({ asked: 20, right: 18 })).toBe(true);
    expect(knowsWhatTheyKnow({ asked: 20, right: 17 })).toBe(false);
    expect(knowsWhatTheyKnow({ asked: 10, right: 10 })).toBe(false); // too few yet
    expect(knowsWhatTheyKnow(undefined)).toBe(false);
  });

  it('shows on "My progress" only when earned', () => {
    expect(report({ asked: 25, right: 24 })).toContain('You know what you know!');
    expect(report({ asked: 25, right: 20 })).not.toContain('You know what you know!');
    expect(report()).not.toContain('class="badge"');
  });
});

describe('packKnowledgeMap', () => {
  it('draws the pack as a map with the saved progress', async () => {
    const progress: ProgressFile = {
      version: 1,
      xp: 0,
      streak: 0,
      cards: { 'u1-l1-q01': { state: 2, reps: 4, due: '2026-12-20T00:00:00Z' } as never },
      answers: {
        'u1-l1-q01': { asked: 4, right: 4, lastAt: '2026-11-23T10:00:00Z', lastCorrect: true },
      },
    };
    const map = await packKnowledgeMap(examplePack, progress);
    expect(map.areas).toHaveLength(1);
    expect(map.totals.rooms).toBe(6);
    expect(map.areas[0]?.rooms.find((r) => r.id === 'u1-l1-f01')?.state).toBe('mastered');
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
