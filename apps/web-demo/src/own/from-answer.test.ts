import { PackManifest } from '@game-learning/content';
import { readOwnAiAnswer } from '@game-learning/pipeline/own-ai';
import { describe, expect, it } from 'vitest';
import { packFromOwnAnswer } from './from-answer.ts';

const answer = {
  title: 'Water',
  facts: [
    { lesson: 1, text: 'The sun warms the water and it evaporates.' },
    { lesson: 2, text: 'Clouds are tiny drops of water.' },
  ],
  lessons: [
    { title: 'Up', sections: [{ kind: 'explain', body: 'The sun…', facts: [1] }] },
    { title: 'Clouds', sections: [{ kind: 'explain', body: 'Clouds…', facts: [2] }] },
  ],
  questions: Array.from({ length: 8 }, (_, i) => ({
    type: 'multiple-choice',
    facts: [1 + (i % 2)],
    prompt: `Question ${i + 1}?`,
    choices: ['Right', 'Wrong A', 'Wrong B', 'Wrong C'],
    answer: 0,
  })),
};

describe('packFromOwnAnswer', () => {
  it('makes a valid pack with every lesson, and spreads the right answers', () => {
    const read = readOwnAiAnswer(`Here:\n${JSON.stringify(answer)}`, 'en');
    if (!read.ok) throw new Error(read.problem);
    const pack = packFromOwnAnswer(read.pack, 'en', new Date('2026-11-27T12:00:00Z'));
    expect(() => PackManifest.parse(pack.manifest)).not.toThrow();
    expect(pack.manifest.units[0]?.lessons.map((l) => l.title)).toEqual(['Up', 'Clouds']);
    expect(pack.facts.map((f) => f.lessonId)).toEqual(['u1-l1', 'u1-l2']);
    const positions = new Set(
      pack.questions.map((q) => (q.type === 'multiple-choice' ? q.answerIndex : -1)),
    );
    expect(positions.size).toBeGreaterThan(1); // not always the first choice any more
    for (const q of pack.questions) {
      if (q.type === 'multiple-choice') expect(q.choices[q.answerIndex]).toBe('Right');
    }
  });
});
