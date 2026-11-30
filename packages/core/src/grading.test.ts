import type { Question } from '@game-learning/content';
import type { Answer } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { correctAnswer, isCorrect, toView } from './grading.ts';

// Typed, ordering and matching answers have their own tests in question-types.test.ts.

const base = { factIds: ['f1'], explanation: '.', difficulty: 1 as const };

const multipleChoice: Question = {
  ...base,
  id: 'mc',
  type: 'multiple-choice',
  prompt: 'What is the closest star to Earth?',
  choices: ['Sirius', 'The Sun', 'Polaris'],
  answerIndex: 1,
};

const trueFalse: Question = {
  ...base,
  id: 'tf',
  type: 'true-false',
  prompt: 'The Sun is a star.',
  answer: true,
};

const falseStatement: Question = { ...trueFalse, id: 'tf2', answer: false };

const typed: Question = {
  ...base,
  id: 'ty',
  type: 'typed',
  prompt: 'Name the red planet.',
  answers: ['Mars'],
};

const ordering: Question = {
  ...base,
  id: 'or',
  type: 'ordering',
  prompt: 'Order from the Sun.',
  items: ['Mercury', 'Venus', 'Earth'],
};

const matching: Question = {
  ...base,
  id: 'ma',
  type: 'matching',
  prompt: 'Match the planet to its feature.',
  pairs: [
    { left: 'Saturn', right: 'Rings' },
    { left: 'Mars', right: 'Red' },
  ],
};

const all = [multipleChoice, trueFalse, typed, ordering, matching];

describe('isCorrect: multiple choice', () => {
  it('the right index is correct', () => {
    expect(isCorrect(multipleChoice, { kind: 'choice', index: 1 })).toBe(true);
  });

  it('any other index is wrong, also one outside the choices', () => {
    for (const index of [0, 2, 3, -1]) {
      expect(isCorrect(multipleChoice, { kind: 'choice', index }), String(index)).toBe(false);
    }
  });

  it('an answer of another kind is wrong', () => {
    const others: Answer[] = [
      { kind: 'boolean', value: true },
      { kind: 'text', value: 'The Sun' },
      { kind: 'text', value: '1' },
    ];
    for (const answer of others) expect(isCorrect(multipleChoice, answer)).toBe(false);
  });
});

describe('isCorrect: true / false', () => {
  it('the right value is correct and the other one wrong', () => {
    expect(isCorrect(trueFalse, { kind: 'boolean', value: true })).toBe(true);
    expect(isCorrect(trueFalse, { kind: 'boolean', value: false })).toBe(false);
    expect(isCorrect(falseStatement, { kind: 'boolean', value: false })).toBe(true);
    expect(isCorrect(falseStatement, { kind: 'boolean', value: true })).toBe(false);
  });

  it('an answer of another kind is wrong', () => {
    expect(isCorrect(trueFalse, { kind: 'choice', index: 0 })).toBe(false);
    expect(isCorrect(trueFalse, { kind: 'choice', index: 1 })).toBe(false);
    expect(isCorrect(trueFalse, { kind: 'text', value: 'true' })).toBe(false);
  });
});

describe('correctAnswer', () => {
  it('is graded correct for every question type', () => {
    for (const question of all) {
      expect(isCorrect(question, correctAnswer(question)), question.type).toBe(true);
    }
  });

  it('gives the right index and the right value', () => {
    expect(correctAnswer(multipleChoice)).toEqual({ kind: 'choice', index: 1 });
    expect(correctAnswer(falseStatement)).toEqual({ kind: 'boolean', value: false });
  });
});

describe('toView never shows the answer', () => {
  it('has no answer field for any question type', () => {
    for (const question of all) {
      const view = toView(question, () => 0) as unknown as Record<string, unknown>;
      for (const key of ['answer', 'answerIndex', 'answers', 'pairs', 'explanation']) {
        expect(view, `${question.type}.${key}`).not.toHaveProperty(key);
      }
    }
  });

  it('keeps what the player needs: prompt, choices in their order, the kind', () => {
    expect(toView(multipleChoice)).toEqual({
      kind: 'multiple-choice',
      prompt: multipleChoice.prompt,
      choices: ['Sirius', 'The Sun', 'Polaris'],
    });
    expect(toView(trueFalse)).toEqual({ kind: 'true-false', prompt: trueFalse.prompt });
    expect(toView(typed)).toEqual({ kind: 'typed', prompt: typed.prompt });
  });

  it('does not put the typed answer anywhere in the view', () => {
    expect(JSON.stringify(toView(typed))).not.toContain('Mars');
  });
});
