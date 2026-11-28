import type { Answer, ChallengeView } from '@game-learning/protocol';
import type { FunctionDeclaration } from './gemini-live.ts';

/**
 * What the companion may do. It never grades: `submit_answer` hands the player's answer to the
 * game's engine, which decides and rewards (so it cannot be talked into giving Geo).
 */
export const TOOL = {
  submitAnswer: 'submit_answer',
  getHint: 'get_hint',
  lessonDone: 'lesson_done',
} as const;

export function toolDeclarations(): FunctionDeclaration[] {
  return [
    {
      name: TOOL.submitAnswer,
      description:
        "Hand the player's answer to the game, which grades it and gives the reward. Call it as soon as the player clearly commits to an answer. If you are not sure what they chose, ask them instead. Fill only the field that fits the question.",
      parameters: {
        type: 'OBJECT',
        properties: {
          choice: {
            type: 'INTEGER',
            description: 'Multiple choice: the number of the chosen choice, starting at 1.',
          },
          true_or_false: { type: 'BOOLEAN', description: 'True/false questions.' },
          text: {
            type: 'STRING',
            description:
              'Typed-answer questions: the answer in a few words, as the player said it.',
          },
        },
      },
    },
    {
      name: TOOL.getHint,
      description:
        'Ask the game for a hint on the open question (only when the player asks for help, and only if hints are left). A right answer after a hint earns half the reward.',
    },
    {
      name: TOOL.lessonDone,
      description:
        'After teaching a lesson: the player is ready for the question about it. Call it when they say they are ready or have no more questions.',
    },
  ];
}

export type ToolAnswer = { ok: true; answer: Answer } | { ok: false; problem: string };

/** The `submit_answer` arguments as an answer to this question, or why they do not fit. */
export function toolAnswer(
  args: Record<string, unknown>,
  view: ChallengeView,
  removedChoices: readonly number[] = [],
): ToolAnswer {
  if (view.kind === 'multiple-choice') {
    const n = Number(args.choice);
    if (!Number.isInteger(n) || n < 1 || n > view.choices.length) {
      return { ok: false, problem: `choice must be a number from 1 to ${view.choices.length}` };
    }
    if (removedChoices.includes(n - 1)) {
      return { ok: false, problem: 'that choice was removed by a hint; ask the player again' };
    }
    return { ok: true, answer: { kind: 'choice', index: n - 1 } };
  }
  if (view.kind === 'true-false') {
    const v = args.true_or_false;
    if (typeof v === 'boolean') return { ok: true, answer: { kind: 'boolean', value: v } };
    if (v === 'true' || v === 'false') {
      return { ok: true, answer: { kind: 'boolean', value: v === 'true' } };
    }
    return { ok: false, problem: 'true_or_false must be true or false' };
  }
  if (view.kind === 'typed') {
    const text = typeof args.text === 'string' ? args.text.trim() : '';
    if (!text) return { ok: false, problem: 'text is empty' };
    return { ok: true, answer: { kind: 'text', value: text.slice(0, 200) } };
  }
  return { ok: false, problem: 'this question needs the buttons on screen' };
}

/** An answer in words, for the model ("2. The heart", "true", "photosynthesis"). */
export function answerText(answer: Answer, view: ChallengeView): string {
  switch (answer.kind) {
    case 'choice':
      return view.kind === 'multiple-choice'
        ? `${answer.index + 1}. ${view.choices[answer.index] ?? ''}`
        : String(answer.index + 1);
    case 'boolean':
      return answer.value ? 'true' : 'false';
    case 'text':
      return answer.value;
    case 'order':
      return answer.items.join(' → ');
    case 'pairs':
      return answer.right.join(', ');
  }
}
