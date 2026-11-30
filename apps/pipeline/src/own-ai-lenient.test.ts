import { describe, expect, it } from 'vitest';
import { isCutOff, readOwnAiAnswer } from './own-ai.ts';

// Answers as real chats write them: the format is followed loosely. Each should still become a
// playable pack; only a really unusable answer gets a message.

const read = (answer: unknown) => {
  const result = readOwnAiAnswer(JSON.stringify(answer), 'en');
  if (!result.ok) throw new Error(`${result.problem}: ${result.detail}`);
  return result.pack;
};

describe('use your own AI: forgiving real answers', () => {
  it('question types with underscores, spaces or other names', () => {
    const pack = read({
      title: 'Rain',
      facts: [{ lesson: 1, text: 'Clouds are tiny drops.' }],
      lessons: [{ title: 'Rain', sections: [{ kind: 'explain', body: 'Clouds…', facts: [1] }] }],
      questions: [
        {
          type: 'multiple_choice',
          facts: [1],
          prompt: 'Clouds are?',
          choices: ['Drops', 'Smoke', 'Cotton'],
          answer: 0,
        },
        { type: 'True/False', facts: [1], prompt: 'Clouds are drops.', answer: true },
        { type: 'Short Answer', facts: [1], prompt: 'Clouds are tiny …?', answers: ['drops'] },
        {
          type: 'MCQ',
          facts: [1],
          prompt: 'Clouds?',
          choices: ['Drops', 'Smoke', 'Cotton'],
          answer: 0,
        },
      ],
    });
    expect(pack.questions.map((q) => q.type)).toEqual([
      'multiple-choice',
      'true-false',
      'typed',
      'multiple-choice',
    ]);
    expect(pack.skipped).toEqual([]);
  });

  it('a multiple-choice answer as a letter, the choice text, a string number, or under another key', () => {
    const choices = ["The sun's heat", 'The wind', 'The moon'];
    const pack = read({
      facts: [{ lesson: 1, text: 'The sun makes water evaporate.' }],
      lessons: [{ title: 'Sun', sections: [{ kind: 'explain', body: '…', facts: [1] }] }],
      questions: [
        { type: 'multiple-choice', facts: [1], prompt: 'a', choices, answer: 'B' },
        { type: 'multiple-choice', facts: [1], prompt: 'b', choices, answer: 'The moon' },
        { type: 'multiple-choice', facts: [1], prompt: 'c', choices, answer: '1' },
        {
          type: 'multiple-choice',
          facts: [1],
          prompt: 'd',
          options: choices,
          correctAnswer: 'A) The sun’s heat',
        },
        { type: 'multiple-choice', facts: [1], question: 'e', choices, answerIndex: 2 },
      ],
    });
    const answers = pack.questions.map((q) => (q.type === 'multiple-choice' ? q.answerIndex : -1));
    expect(answers).toEqual([1, 2, 1, 0, 2]);
    expect(pack.questions[4]?.prompt).toBe('e');
  });

  it('true / false as words, typed answers as one string, facts as a string', () => {
    const pack = read({
      facts: [
        { lesson: '1', text: 'Snow is frozen water.' },
        { lesson: 1, text: 'Rain falls from clouds.' },
      ],
      lessons: [{ title: 'Snow', sections: [{ kind: 'explain', body: '…', facts: '1, 2' }] }],
      questions: [
        { type: 'true-false', facts: ['1'], prompt: 'Snow is frozen water.', answer: 'True' },
        { type: 'true-false', facts: 2, prompt: 'Rain falls up.', answer: 'false' },
        { type: 'typed', facts: [1], prompt: 'Snow is frozen …?', answer: 'water' },
      ],
    });
    expect(pack.questions.map((q) => (q.type === 'true-false' ? q.answer : 'typed'))).toEqual([
      true,
      false,
      'typed',
    ]);
    const typed = pack.questions[2];
    expect(typed?.type === 'typed' && typed.answers).toEqual(['water']);
    expect(pack.lessons[0]?.sections[0]?.factIds).toHaveLength(2);
  });

  it('matching pairs as an object or as two-item lists', () => {
    const pack = read({
      facts: [{ lesson: 1, text: 'Vapour is water as a gas.' }],
      lessons: [{ title: 'Words', sections: [{ kind: 'explain', body: '…', facts: [1] }] }],
      questions: [
        {
          type: 'matching',
          facts: [1],
          prompt: 'Match.',
          pairs: { Vapour: 'Water as a gas', Cloud: 'Tiny drops', Rain: 'Drops that fall' },
        },
        {
          type: 'match',
          facts: [1],
          prompt: 'Match again.',
          pairs: [
            ['Vapour', 'Water as a gas'],
            ['Cloud', 'Tiny drops'],
            ['Rain', 'Drops that fall'],
          ],
        },
      ],
    });
    expect(pack.questions).toHaveLength(2);
    const first = pack.questions[0];
    expect(first?.type === 'matching' && first.pairs[0]).toEqual({
      left: 'Vapour',
      right: 'Water as a gas',
    });
  });

  it('facts as plain sentences and no lessons at all: one lesson is made from the facts', () => {
    const pack = read({
      title: 'Oceans',
      facts: ['Oceans cover most of Earth.', 'Ocean water is salty.'],
      questions: [
        { type: 'true-false', facts: [2], prompt: 'Ocean water is salty.', answer: true },
        {
          type: 'true-false',
          facts: [1],
          prompt: 'Oceans cover a small part of Earth.',
          answer: false,
        },
      ],
    });
    expect(pack.facts.map((f) => f.statement)).toEqual([
      'Oceans cover most of Earth.',
      'Ocean water is salty.',
    ]);
    expect(pack.lessons).toHaveLength(1);
    expect(pack.lessons[0]?.sections[0]?.factIds).toHaveLength(2);
    expect(pack.questions).toHaveLength(2);
  });

  it('curly quotes from a chat app, and an Arabic answer', () => {
    const text = `{“facts”: [“الماء يغلي عند 100 درجة.”], “questions”: [{“type”: “true_false”, “facts”: [1], “prompt”: “يغلي الماء عند 100 درجة.”, “answer”: “صح”}]}`;
    const result = readOwnAiAnswer(text, 'ar');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pack.questions[0]?.type === 'true-false' && result.pack.questions[0].answer).toBe(
      true,
    );
    expect(result.pack.title).toBe('ملاحظاتي');
  });

  it('an answer cut off in the middle is told apart from one that is not JSON', () => {
    const full = JSON.stringify({ facts: ['a'], questions: [{ type: 'true-false', prompt: 'x' }] });
    expect(isCutOff(full)).toBe(false);
    expect(isCutOff(full.slice(0, 40))).toBe(true);
    expect(isCutOff('{"text": "a } inside a string"}')).toBe(false);
    expect(readOwnAiAnswer(`Here you go:\n\`\`\`json\n${full.slice(0, 40)}`, 'en')).toMatchObject({
      ok: false,
      problem: 'cut-off',
    });
    expect(readOwnAiAnswer('I can make that for you!', 'en')).toMatchObject({
      ok: false,
      problem: 'no-json',
    });
  });

  it('still leaves out a question that cannot be right (and says why)', () => {
    const pack = read({
      facts: ['Clouds are drops.'],
      questions: [
        { type: 'multiple-choice', facts: [1], prompt: 'a', choices: ['x', 'y', 'z'], answer: 'Q' },
        { type: 'essay', facts: [1], prompt: 'Write about clouds.' },
        { type: 'true-false', facts: [1], prompt: 'Clouds are drops.', answer: true },
      ],
    });
    expect(pack.questions).toHaveLength(1);
    expect(pack.skipped).toHaveLength(2);
  });
});
