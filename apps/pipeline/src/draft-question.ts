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
  whyReason: z
    .string()
    .optional()
    .describe(
      'Why the right answer is right, in one short sentence; empty when there is no reason',
    ),
  whyWrong: z
    .array(z.string())
    .optional()
    .describe('2 believable but wrong reasons; empty when whyReason is empty'),
});
export type DraftQuestion = z.infer<typeof DraftQuestion>;

/**
 * The optional "why" of a question: the real reason and 2–3 different wrong ones. Anything less
 * is dropped (the app then builds a "why" itself when it safely can).
 */
export function whyField(
  reason: string | undefined,
  wrong: string[] | undefined,
): { why: NonNullable<Question['why']> } | Record<string, never> {
  const real = reason?.trim() ?? '';
  const key = (s: string) => s.trim().toLowerCase();
  const others = (wrong ?? [])
    .map((w) => w.trim())
    .filter((w, i, all) => w.length > 0 && all.findIndex((o) => key(o) === key(w)) === i)
    .filter((w) => key(w) !== key(real))
    .slice(0, 3);
  return real.length > 0 && others.length >= 2 ? { why: { reason: real, wrong: others } } : {};
}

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
    ...whyField(q.whyReason, q.whyWrong),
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
