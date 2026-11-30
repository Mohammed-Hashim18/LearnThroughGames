import { describe, expect, it } from 'vitest';
import {
  applyReview,
  emptyReview,
  PackReview,
  questionFingerprint,
  questionFlags,
  questionsByLesson,
  recordDecision,
  reviewBadge,
  reviewedCopy,
  reviewProgress,
  validateEdit,
} from './review.ts';
import type { Fact, PackManifest, Question } from './schema.ts';

const mc: Question = {
  id: 'u1-l1-q01',
  type: 'multiple-choice',
  factIds: ['u1-l1-f01'],
  prompt: 'How many planets move around the Sun?',
  choices: ['Six', 'Eight', 'Ten'],
  answerIndex: 1,
  explanation: 'Eight planets.',
  difficulty: 1,
};
const tf: Question = {
  id: 'u1-l1-q02',
  type: 'true-false',
  factIds: ['u1-l1-f02'],
  prompt: 'The Sun is a star.',
  answer: true,
  explanation: 'Yes.',
  difficulty: 1,
};
const typed: Question = {
  id: 'u1-l2-q01',
  type: 'typed',
  factIds: ['u1-l2-f01'],
  prompt: 'Largest planet?',
  answers: ['Jupiter'],
  explanation: 'Jupiter.',
  difficulty: 2,
};
const questions = [mc, tf, typed];
const facts: Fact[] = [
  {
    id: 'u1-l1-f01',
    unitId: 'u1',
    lessonId: 'u1-l1',
    statement: 'Eight planets.',
    kind: 'fact',
    pages: [1],
    importance: 'core',
  },
  {
    id: 'u1-l1-f02',
    unitId: 'u1',
    lessonId: 'u1-l1',
    statement: 'The Sun is a star.',
    kind: 'fact',
    pages: [1],
    importance: 'core',
  },
  {
    id: 'u1-l2-f01',
    unitId: 'u1',
    lessonId: 'u1-l2',
    statement: 'Jupiter is largest.',
    kind: 'fact',
    pages: [2],
    importance: 'core',
  },
];
const manifest: PackManifest = {
  formatVersion: 1,
  id: 'test-pack',
  title: 'Test',
  language: 'en',
  subject: 'science',
  audience: {},
  source: { title: 'x', pageOffset: 0 },
  units: [
    {
      id: 'u1',
      title: 'Unit',
      lessons: [
        { id: 'u1-l1', title: 'One', pages: [1, 1] },
        { id: 'u1-l2', title: 'Two', pages: [2, 2] },
      ],
    },
  ],
};
const now = new Date('2026-11-28T10:00:00Z');

function reviewAll(): PackReview {
  let review = { ...emptyReview('test-pack'), reviewer: 'Ms Huda' };
  review = recordDecision(review, questions, mc.id, 'keep', now);
  review = recordDecision(review, questions, tf.id, 'remove', now);
  const edited = validateEdit(typed, { ...typed, prompt: 'Which planet is the largest?' });
  if (!edited.ok) throw new Error('edit should be valid');
  return recordDecision(review, questions, typed.id, 'edit', now, edited.question);
}

describe('questionFingerprint', () => {
  it('is stable and ignores key order, but sees any change', () => {
    const reordered = JSON.parse(JSON.stringify({ ...mc, choices: mc.choices })) as Question;
    expect(questionFingerprint(reordered)).toBe(questionFingerprint(mc));
    expect(questionFingerprint({ ...mc, prompt: 'Changed?' })).not.toBe(questionFingerprint(mc));
    expect(questionFingerprint(mc)).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe('applyReview', () => {
  it('leaves out removed questions and uses edited ones', () => {
    const result = applyReview(questions, reviewAll());
    expect(result.map((q) => q.id)).toEqual([mc.id, typed.id]);
    expect(result[1]?.prompt).toBe('Which planet is the largest?');
  });

  it('changes nothing without a review', () => {
    expect(applyReview(questions, undefined)).toBe(questions);
  });

  it('ignores a decision when the pack changed that question since', () => {
    const changed = [mc, { ...tf, prompt: 'The Sun is a big star.' }, typed];
    const result = applyReview(changed, reviewAll());
    expect(result.map((q) => q.id)).toContain(tf.id);
  });
});

describe('validateEdit', () => {
  it('accepts a good edit and trims the text', () => {
    const result = validateEdit(mc, { ...mc, prompt: '  How many planets?  ', answerIndex: 2 });
    expect(result).toMatchObject({
      ok: true,
      question: { prompt: 'How many planets?', answerIndex: 2 },
    });
  });

  it('keeps the facts of the pack', () => {
    const result = validateEdit(mc, { ...mc, factIds: ['made-up'] });
    expect(result.ok && result.question.factIds).toEqual(mc.factIds);
  });

  it('names every problem', () => {
    const result = validateEdit(mc, {
      ...mc,
      id: 'other',
      prompt: ' ',
      explanation: '',
      choices: ['A', 'a', ''],
      answerIndex: 5,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problems).toEqual(
        expect.arrayContaining([
          'changed-id',
          'empty-prompt',
          'empty-explanation',
          'empty-choice',
          'same-choices',
          'answer-out-of-range',
        ]),
      );
    }
  });

  it('refuses a different type and too few choices', () => {
    expect(validateEdit(mc, { ...tf, id: mc.id })).toMatchObject({ ok: false });
    expect(validateEdit(mc, { ...mc, choices: ['A', 'B'], answerIndex: 0 })).toMatchObject({
      ok: false,
      problems: ['too-few'],
    });
    expect(validateEdit(mc, null)).toEqual({ ok: false, problems: ['invalid'] });
  });

  it('checks matching pairs', () => {
    const matching: Question = {
      id: 'm',
      type: 'matching',
      factIds: ['f'],
      prompt: 'Match',
      pairs: [
        { left: 'A', right: '1' },
        { left: 'B', right: '2' },
        { left: 'C', right: '3' },
      ],
      explanation: 'x',
      difficulty: 1,
    };
    expect(validateEdit(matching, matching).ok).toBe(true);
    const twice = {
      ...matching,
      pairs: [...matching.pairs.slice(0, 2), { left: 'A', right: '4' }],
    };
    expect(validateEdit(matching, twice)).toMatchObject({ ok: false, problems: ['same-choices'] });
  });
});

describe('recordDecision and progress', () => {
  it('counts decisions and marks the review complete once', () => {
    let review = emptyReview('test-pack');
    review = recordDecision(review, questions, mc.id, 'keep', now);
    expect(reviewProgress(questions, review)).toMatchObject({ reviewed: 1, notReviewed: 2 });
    expect(review.completedAt).toBeUndefined();
    const done = reviewAll();
    expect(reviewProgress(questions, done)).toEqual({
      total: 3,
      reviewed: 3,
      kept: 1,
      edited: 1,
      removed: 1,
      notReviewed: 0,
    });
    expect(done.completedAt).toBe(now.toISOString());
  });

  it('turns an edit that changes nothing into a keep, and clears a decision', () => {
    let review = recordDecision(emptyReview('p'), questions, mc.id, 'edit', now, mc);
    expect(review.questions[mc.id]?.decision).toBe('keep');
    review = recordDecision(review, questions, mc.id, 'clear', now);
    expect(review.questions[mc.id]).toBeUndefined();
  });

  it('does not change the review it was given, and ignores unknown questions', () => {
    const review = emptyReview('p');
    recordDecision(review, questions, mc.id, 'keep', now);
    expect(review.questions).toEqual({});
    expect(recordDecision(review, questions, 'nope', 'keep', now)).toBe(review);
  });

  it('round-trips through the schema', () => {
    const parsed = PackReview.parse(JSON.parse(JSON.stringify(reviewAll())));
    expect(parsed).toEqual(reviewAll());
  });
});

describe('reviewBadge', () => {
  it('goes none → partial → checked', () => {
    expect(reviewBadge(questions, undefined)).toEqual({ state: 'none', total: 3 });
    const one = recordDecision(emptyReview('p'), questions, mc.id, 'keep', now);
    expect(reviewBadge(questions, one)).toEqual({ state: 'partial', reviewed: 1, total: 3 });
    expect(reviewBadge(questions, reviewAll())).toEqual({
      state: 'checked',
      reviewer: 'Ms Huda',
      date: now.toISOString(),
      total: 3,
    });
  });

  it('says how many new questions are not reviewed when the pack grows', () => {
    const grown = [...questions, { ...tf, id: 'u1-l2-q09' }, { ...mc, id: 'u1-l2-q10' }];
    expect(reviewBadge(grown, reviewAll())).toMatchObject({ state: 'outdated', notReviewed: 2 });
  });
});

describe('reviewedCopy', () => {
  it('writes the reviewed questions and the badge into pack.json', () => {
    const copy = reviewedCopy(manifest, questions, reviewAll(), now);
    expect(copy.questions.map((q) => q.id)).toEqual([mc.id, typed.id]);
    expect(copy.manifest.review).toMatchObject({ reviewer: 'Ms Huda', date: '2026-11-28' });
    // The copy alone (no review file) shows the badge…
    expect(reviewBadge(copy.questions, undefined, copy.manifest).state).toBe('checked');
    // …and a question added to it later is counted as not reviewed.
    const grown = [...copy.questions, { ...tf, id: 'new-q' }];
    expect(reviewBadge(grown, undefined, copy.manifest)).toMatchObject({
      state: 'outdated',
      notReviewed: 1,
      reviewer: 'Ms Huda',
    });
  });

  it('has no badge while questions are not reviewed', () => {
    const one = recordDecision(emptyReview('p'), questions, tf.id, 'remove', now);
    const copy = reviewedCopy(
      { ...manifest, review: { reviewer: 'x', date: 'y', fingerprints: [] } },
      questions,
      one,
      now,
    );
    expect(copy.questions).toHaveLength(2);
    expect(copy.manifest.review).toBeUndefined();
  });
});

describe('questionFlags', () => {
  it('shows the pipeline review and quick checks', () => {
    const bad: Question = {
      ...mc,
      id: 'bad',
      factIds: ['nope'],
      choices: ['A', 'A', 'B'],
      answerIndex: 3,
    };
    const long: Question = {
      ...tf,
      id: 'long',
      prompt: Array.from({ length: 30 }, () => 'word').join(' '),
    };
    const flags = questionFlags([mc, bad, long], facts, {
      questionIssues: [
        { questionId: mc.id, kind: 'several-right', problem: 'Two right', severity: 'high' },
      ],
    });
    expect(flags[mc.id]).toEqual([
      { source: 'pipeline', kind: 'several-right', severity: 'high', problem: 'Two right' },
    ]);
    expect(flags.bad?.map((f) => f.kind).sort()).toEqual([
      'answer-out-of-range',
      'same-choices',
      'unknown-fact',
    ]);
    expect(flags.long).toEqual([{ source: 'check', kind: 'long', severity: 'low' }]);
    expect(flags[tf.id]).toBeUndefined();
  });
});

describe('questionsByLesson', () => {
  it('groups by the lesson of the facts, in pack order', () => {
    const odd: Question = { ...tf, id: 'zz-q1', factIds: ['gone'] };
    const groups = questionsByLesson([typed, mc, tf, odd], facts, manifest);
    expect(groups.map((g) => [g.lessonId, g.questions.map((q) => q.id)])).toEqual([
      ['u1-l1', [mc.id, tf.id]],
      ['u1-l2', [typed.id]],
      ['', ['zz-q1']],
    ]);
    expect(groups[0]?.title).toBe('One');
  });
});
