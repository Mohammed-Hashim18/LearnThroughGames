import type { ChallengeView } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { canAnswerByVoice, matchSpokenAnswer, spokenPosition } from './voice.ts';

const planets: ChallengeView = {
  kind: 'multiple-choice',
  prompt: 'Which planet is the largest?',
  choices: ['Mars', 'Jupiter', 'Venus', 'Mercury'],
};
const arabic: ChallengeView = {
  kind: 'multiple-choice',
  prompt: 'ما أكبر كوكب؟',
  choices: ['المريخ', 'المشتري', 'الزُّهَرة', 'عطارد'],
};
const numbers: ChallengeView = {
  kind: 'multiple-choice',
  prompt: 'How many legs does a spider have?',
  choices: ['4', '6', '8', '2'],
};
const trueFalse: ChallengeView = { kind: 'true-false', prompt: 'The Sun is a star.' };
const typed: ChallengeView = { kind: 'typed', prompt: 'Name the red planet.' };

const choiceOf = (transcript: string, view = planets, removedChoices: number[] = []) => {
  const result = matchSpokenAnswer(transcript, view, { removedChoices });
  return result.ok && result.answer.kind === 'choice' ? result.answer.index : result;
};
const booleanOf = (transcript: string) => {
  const result = matchSpokenAnswer(transcript, trueFalse);
  return result.ok && result.answer.kind === 'boolean' ? result.answer.value : result;
};
const textOf = (transcript: string) => {
  const result = matchSpokenAnswer(transcript, typed);
  return result.ok && result.answer.kind === 'text' ? result.answer.value : result;
};

describe('multiple choice by voice (English)', () => {
  it.each([
    ['Jupiter', 1],
    [' jupiter. ', 1],
    ['Jupiter!', 1],
    ['The answer is Jupiter.', 1],
    ["I think it's Venus", 2],
    ['Mercury, please', 3],
    ['Jupitor', 1], // a small slip
    ['um, I think the answer is Mars', 0],
  ])('the choice text: %j → %i', (said, index) => {
    expect(choiceOf(said)).toBe(index);
  });

  it.each([
    ['1', 0],
    ['2.', 1],
    ['One.', 0],
    ['two', 1],
    ['Three!', 2],
    ['four', 3],
    ['for', 3],
    ['first', 0],
    ['The second one.', 1],
    ['third one', 2],
    ['Number 4', 3],
    ['number two', 1],
    ['Option 3', 2],
    ['choice one', 0],
    ['A', 0],
    ['B.', 1],
    ['c', 2],
    ['Letter D', 3],
    ['the answer is B', 1],
    ['answer number three', 2],
  ])('a position: %j → %i', (said, index) => {
    expect(choiceOf(said)).toBe(index);
  });

  it('does not answer when nothing fits or two answers fit', () => {
    expect(choiceOf('Saturn')).toMatchObject({ ok: false, reason: 'no-match' });
    expect(choiceOf('Is it Mars or Venus?')).toMatchObject({ ok: false, reason: 'ambiguous' });
    expect(choiceOf('number seven')).toMatchObject({ ok: false });
    expect(choiceOf('five')).toMatchObject({ ok: false, reason: 'no-match' });
    expect(choiceOf('two or three')).toMatchObject({ ok: false });
    expect(choiceOf('I do not know')).toMatchObject({ ok: false });
  });

  it('ignores silence and the usual noise of speech recognisers', () => {
    expect(choiceOf('')).toMatchObject({ ok: false, reason: 'empty' });
    expect(choiceOf('   ')).toMatchObject({ ok: false, reason: 'empty' });
    expect(choiceOf('[BLANK_AUDIO]')).toMatchObject({ ok: false, reason: 'empty' });
    expect(choiceOf('(music)')).toMatchObject({ ok: false, reason: 'empty' });
    expect(choiceOf('Thank you.')).toMatchObject({ ok: false, reason: 'empty' });
  });

  it('never picks a choice a hint took away', () => {
    expect(choiceOf('Mars', planets, [0])).toMatchObject({ ok: false, reason: 'removed' });
    expect(choiceOf('first', planets, [0])).toMatchObject({ ok: false, reason: 'removed' });
    expect(choiceOf('Jupiter', planets, [0])).toBe(1);
  });

  it('prefers the longer choice when one choice is inside another', () => {
    const view: ChallengeView = {
      kind: 'multiple-choice',
      prompt: 'Which?',
      choices: ['Mars', 'Mars and Venus', 'Earth'],
    };
    expect(choiceOf('I think it is mars and venus', view)).toBe(1);
    expect(choiceOf('Mars', view)).toBe(0);
  });

  it('with number choices, a bare number is the value and "number n" the position', () => {
    expect(choiceOf('eight', numbers)).toBe(2);
    expect(choiceOf('8', numbers)).toBe(2);
    expect(choiceOf('two', numbers)).toBe(3);
    expect(choiceOf('number two', numbers)).toBe(1);
    expect(choiceOf('the first one', numbers)).toBe(0);
    expect(choiceOf('ثمانية', numbers)).toBe(2);
  });
});

describe('multiple choice by voice (Arabic)', () => {
  it.each([
    ['المشتري', 1],
    ['مشتري', 1],
    ['المُشْتَرِي', 1], // with vowel marks
    ['الزهرة', 2],
    ['الزُّهَرَة', 2],
    ['زهره', 2],
    ['عطارد.', 3],
    ['الجواب هو المريخ', 0],
    ['الإجابة هي المشتري', 1],
    ['أعتقد أنه المشتري', 1],
  ])('the choice text: %j → %i', (said, index) => {
    expect(choiceOf(said, arabic)).toBe(index);
  });

  it.each([
    ['الأول', 0],
    ['الاول', 0],
    ['أول', 0],
    ['الأولى', 0],
    ['الثاني', 1],
    ['الثانية', 1],
    ['الثالث', 2],
    ['الرابع', 3],
    ['الخيار الأول', 0],
    ['الخيار الثالث', 2],
    ['الاختيار الثاني', 1],
    ['رقم اثنين', 1],
    ['رقم ٣', 2],
    ['٤', 3],
    ['واحد', 0],
    ['اثنان', 1],
    ['اتنين', 1],
    ['ثلاثة', 2],
    ['ثلاثه', 2],
    ['أربعة', 3],
    ['الجواب الثاني', 1],
    ['حرف ب', 1],
    ['أ', 0],
    ['ج', 2],
    ['دال', 3],
  ])('a position: %j → %i', (said, index) => {
    expect(choiceOf(said, arabic)).toBe(index);
  });

  it('does not answer when nothing fits or two answers fit', () => {
    expect(choiceOf('زحل', arabic)).toMatchObject({ ok: false });
    expect(choiceOf('المريخ أو الزهرة', arabic)).toMatchObject({ ok: false, reason: 'ambiguous' });
    expect(choiceOf('الخامس', arabic)).toMatchObject({ ok: false });
    expect(choiceOf('ترجمة نانسي قنقر', arabic)).toMatchObject({ ok: false, reason: 'empty' });
  });
});

describe('true or false by voice', () => {
  it.each([
    'True',
    'true.',
    'Yes',
    'yeah',
    "That's right",
    'Correct!',
    'yes, it is true',
    'one',
    'first',
    'صح',
    'صحيح',
    'صَحِيح',
    'نعم',
    'أجل',
    'اجل',
    'نعم صح',
    'إجابة صحيحة',
    '١',
  ])('%j → true', (said) => {
    expect(booleanOf(said)).toBe(true);
  });

  it.each([
    'False',
    'false!',
    'No',
    'nope',
    'Wrong',
    'incorrect',
    'not true',
    "that's not right",
    "No, it's not correct",
    'two',
    'second',
    'خطأ',
    'خطا',
    'خَطَأ',
    'غلط',
    'لا',
    'لا، خطأ',
    'غير صحيح',
    'ليس صحيحا',
    'مش صح',
    'خاطئ',
  ])('%j → false', (said) => {
    expect(booleanOf(said)).toBe(false);
  });

  it('does not answer when unclear', () => {
    expect(booleanOf('true or false')).toMatchObject({ ok: false, reason: 'ambiguous' });
    expect(booleanOf('صح أو خطأ')).toMatchObject({ ok: false, reason: 'ambiguous' });
    expect(booleanOf('maybe')).toMatchObject({ ok: false, reason: 'no-match' });
    expect(booleanOf('three')).toMatchObject({ ok: false, reason: 'no-match' });
    expect(booleanOf('')).toMatchObject({ ok: false, reason: 'empty' });
  });
});

describe('typed answers by voice', () => {
  it.each([
    ['Mars', 'Mars'],
    ['Mars.', 'Mars'],
    ['The answer is Mars.', 'Mars'],
    ["I think it's Mars!", 'Mars'],
    ['  Red planet Mars ', 'Red planet Mars'],
    ['المريخ.', 'المريخ'],
    ['الجواب هو المريخ', 'المريخ'],
    ['الإجابة: المريخ', 'المريخ'],
  ])('%j → %j (the engine grades it)', (said, value) => {
    expect(textOf(said)).toBe(value);
  });

  it('sends nothing for silence', () => {
    expect(textOf('[BLANK_AUDIO]')).toMatchObject({ ok: false, reason: 'empty' });
    expect(textOf('...')).toMatchObject({ ok: false, reason: 'empty' });
  });

  it('keeps the answer within the protocol limit', () => {
    const value = textOf('a'.repeat(500));
    expect(typeof value === 'string' && value.length).toBe(200);
  });
});

describe('kinds not answered by voice', () => {
  it('ordering and matching are left to keys and clicks', () => {
    expect(canAnswerByVoice('ordering')).toBe(false);
    expect(canAnswerByVoice('matching')).toBe(false);
    expect(canAnswerByVoice('typed')).toBe(true);
    expect(
      matchSpokenAnswer('first', { kind: 'ordering', prompt: 'Order', items: ['a', 'b'] }),
    ).toEqual({ ok: false, reason: 'unsupported' });
  });
});

describe('spokenPosition', () => {
  it('tells a bare number from an explicit position', () => {
    expect(spokenPosition('two')).toEqual({ position: 2, explicit: false });
    expect(spokenPosition('number two')).toEqual({ position: 2, explicit: true });
    expect(spokenPosition('second')).toEqual({ position: 2, explicit: true });
    expect(spokenPosition('الخيار الثاني')).toEqual({ position: 2, explicit: true });
    expect(spokenPosition('to be or not')).toBeUndefined();
  });
});

describe('near misses of the speech recogniser', () => {
  it.each([
    ['Jupyter', 1],
    ['Joopiter', 1],
    ['I think its Venos', 2],
    ['mercurry', 3],
  ])('English: %j → %i', (said, index) => {
    expect(choiceOf(said, planets)).toBe(index);
  });

  const animals: ChallengeView = {
    kind: 'multiple-choice',
    prompt: 'أي هذه الحيوانات من الثدييات؟',
    choices: ['الحيتان', 'القرش', 'السلمون', 'الأخطبوط'],
  };
  it.each([
    ['الحيطان', 0], // ت heard as ط
    ['الهيتان', 0], // ح heard as ه
    ['الجواب هو الكرش', 1], // ق heard as ك
    ['اخطبوت', 3],
  ])('Arabic: %j → %i', (said, index) => {
    expect(choiceOf(said, animals)).toBe(index);
  });

  it('still refuses when two choices are about as close, or nothing is close', () => {
    const close: ChallengeView = {
      kind: 'multiple-choice',
      prompt: 'Which?',
      choices: ['cat', 'car', 'dog', 'sun'],
    };
    expect(choiceOf('cap', close)).toMatchObject({ ok: false });
    expect(choiceOf('Saturn', planets)).toMatchObject({ ok: false });
    expect(choiceOf('banana', planets)).toMatchObject({ ok: false });
  });

  it('never guesses a choice a hint took away', () => {
    expect(choiceOf('Jupyter', planets, [1])).toMatchObject({ ok: false });
  });
});
