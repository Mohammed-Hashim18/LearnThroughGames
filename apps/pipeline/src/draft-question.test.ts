import { describe, expect, it } from 'vitest';
import { type DraftQuestion, toQuestion, whyField } from './draft-question.ts';

const draft: DraftQuestion = {
  type: 'multiple-choice',
  factIds: ['f1'],
  prompt: 'What makes water evaporate?',
  choices: ["The sun's heat", 'The wind', 'The moon'],
  answerIndex: 0,
  trueFalseAnswer: false,
  accepted: [],
  items: [],
  pairs: [],
  explanation: 'The sun warms it.',
  difficulty: 1,
};

describe('the "why" of a drafted question', () => {
  it('is kept with a reason and 2 or more different wrong reasons', () => {
    const q = toQuestion(
      {
        ...draft,
        whyReason: ' Heat turns water into gas. ',
        whyWrong: ['Wind blows it.', 'The moon pulls it.'],
      },
      'q1',
      new Set(['f1']),
    );
    expect(q?.why).toEqual({
      reason: 'Heat turns water into gas.',
      wrong: ['Wind blows it.', 'The moon pulls it.'],
    });
  });

  it('is left out when empty, missing or with too few wrong reasons', () => {
    expect(toQuestion(draft, 'q1', new Set(['f1']))?.why).toBeUndefined();
    expect(whyField('', ['a', 'b'])).toEqual({});
    expect(whyField('Heat.', ['Wind.', 'wind.', ' '])).toEqual({});
    expect(whyField('Heat.', ['Heat.', 'Wind.'])).toEqual({});
  });
});
