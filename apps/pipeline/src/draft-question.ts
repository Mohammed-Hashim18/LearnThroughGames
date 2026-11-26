import { Question } from '@game-learning/content';
import { z } from 'zod';

/**
 * The question shape asked from the AI. Gemini's structured output handles flat objects best,
 * so it asks for one shape and `toQuestion` converts it. Pure (no Node APIs): the web demo's
 * "own notes" feature uses it in the browser too.
 */
export const DraftQuestion = z.object({
  type: z.enum(['multiple-choice', 'true-false', 'typed', 'ordering', 'matching']),
  factIds: z.array(z.string()).min(1),
  prompt: z.string(),
  choices: z.array(z.string()).describe('3-4 choices for multiple-choice, otherwise empty'),
  answerIndex: z.number().int().describe('Index of the correct choice; -1 if not multiple-choice'),
  trueFalseAnswer: z.boolean().describe('The answer for true-false; otherwise false'),
  accepted: z
    .array(z.string())
    .describe('typed: every accepted answer, best first; otherwise empty'),
  items: z.array(z.string()).describe('ordering: the items in the RIGHT order; otherwise empty'),
  pairs: z
    .array(z.object({ left: z.string(), right: z.string() }))
    .describe('matching: the right pairs; otherwise empty'),
  explanation: z.string(),
  difficulty: z.number().int().min(1).max(3),
});
export type DraftQuestion = z.infer<typeof DraftQuestion>;

/**
 * Turns a draft into a pack question, or undefined when it is not valid (wrong shape, an answer
 * index out of range, no known fact). Unknown fact ids are dropped.
 */
export function toQuestion(
  q: DraftQuestion,
  id: string,
  knownFacts: Set<string>,
): Question | undefined {
  const base = {
    id,
    factIds: q.factIds.filter((f) => knownFacts.has(f)),
    prompt: q.prompt,
    explanation: q.explanation,
    difficulty: q.difficulty,
  };
  const candidate = {
    'true-false': { ...base, type: q.type, answer: q.trueFalseAnswer },
    'multiple-choice': { ...base, type: q.type, choices: q.choices, answerIndex: q.answerIndex },
    typed: { ...base, type: q.type, answers: q.accepted },
    ordering: { ...base, type: q.type, items: q.items },
    matching: { ...base, type: q.type, pairs: q.pairs },
  }[q.type];
  const parsed = Question.safeParse(candidate);
  if (!parsed.success) return undefined;
  const question = parsed.data;
  if (question.type === 'multiple-choice' && question.answerIndex >= question.choices.length) {
    return undefined;
  }
  return question;
}
