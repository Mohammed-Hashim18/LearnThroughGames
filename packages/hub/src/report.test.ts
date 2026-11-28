import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProgressFile } from './progress-store.ts';
import { formatReport, packKnowledgeMap, packReport, reportHtml } from './report.ts';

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
