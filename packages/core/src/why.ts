import type { Question } from '@game-learning/content';
import { format, messages } from '@game-learning/locales';

/**
 * "Why?" after a right answer (elaborative interrogation): a quick second step that asks for the
 * reason. It uses the question's own `why` when the pack has one; otherwise it is built from
 * explanations: the real reason is the question's explanation, the wrong ones are explanations of
 * other questions in the same lesson that are clearly different. Not enough material: no "why".
 */
export interface WhyStep {
  prompt: string;
  /** The reasons, shuffled. */
  choices: string[];
  answerIndex: number;
  /** The real reason (shown as the explanation afterwards). */
  reason: string;
}

/** When to ask "why", and what a right "why" earns. */
export interface WhyOptions {
  /** Chance (0–1) to ask after a right answer; 0 = never. */
  chance: number;
  /** Extra reward for a right "why", in percent of the question's reward (e.g. 50). */
  bonusPercent: number;
}

/** Defaults: one right answer in four, +50%. */
export const WHY_DEFAULTS: WhyOptions = { chance: 0.25, bonusPercent: 50 };

/** Wait this long after the right answer, so its feedback can be read first. */
export const WHY_DELAY_MS = 2_500;

export interface WhyMoment {
  correct: boolean;
  /** Right only with a hint: not the moment to ask for more. */
  hinted: boolean;
  timedOut: boolean;
  /** The last right answer already had a "why" (never twice in a row). */
  lastHadWhy: boolean;
  /** A study break is running (the player wants to get back to play: no extra steps). */
  inBreak: boolean;
}

/** Whether to ask "why" now. `random` is drawn only when everything else allows it. */
export function shouldAskWhy(
  moment: WhyMoment,
  chance: number,
  random: () => number = Math.random,
): boolean {
  if (!moment.correct || moment.hinted || moment.timedOut) return false;
  if (moment.lastHadWhy || moment.inBreak || chance <= 0) return false;
  return random() < chance;
}

/** The extra reward for a right "why": a share of each offer (at least 1 when the share is > 0). */
export function whyBonus<T extends { amount: number }>(offers: T[], bonusPercent: number): T[] {
  if (bonusPercent <= 0) return [];
  return offers.map((o) => ({
    ...o,
    amount: Math.max(1, Math.round((o.amount * bonusPercent) / 100)),
  }));
}

/** Short reasons are not reasons ("Yes!"); very long ones do not fit a choice button. */
const MIN_WORDS = 3;
const MAX_CHARS = 160;

/**
 * Builds the "why" step for a question, or undefined when there is not enough safe material.
 * `lessonOf` says which lesson a question belongs to (for the wrong reasons).
 */
export function buildWhy(
  question: Question,
  questions: Question[],
  lessonOf: (q: Question) => string,
  language: string,
  random: () => number = Math.random,
): WhyStep | undefined {
  const prompt = question.why?.prompt ?? whyPrompt(question, language);

  let reason: string;
  let wrong: string[];
  if (question.why) {
    reason = question.why.reason.trim();
    wrong = unique(question.why.wrong.map((w) => w.trim())).filter((w) => !same(w, reason));
    if (wrong.length < 2) return undefined;
    wrong = wrong.slice(0, 2);
  } else {
    reason = asReason(question.explanation);
    if (!usable(reason) || !addsToAnswer(reason, question, language)) return undefined;
    const lesson = lessonOf(question);
    const facts = new Set(question.factIds);
    const candidates = questions
      .filter((q) => q.id !== question.id && lessonOf(q) === lesson)
      // Another question about the same fact may give the same reason in other words.
      .filter((q) => !q.factIds.some((f) => facts.has(f)))
      .map((q) => asReason(q.explanation))
      .filter((r) => usable(r) && clearlyDifferent(r, reason));
    const pool = unique(candidates).filter((r, i, all) =>
      all.slice(0, i).every((other) => clearlyDifferent(r, other)),
    );
    if (pool.length < 2) return undefined;
    wrong = shuffle(pool, random).slice(0, 2);
  }

  const choices = shuffle([reason, ...wrong], random);
  return { prompt, choices, answerIndex: choices.indexOf(reason), reason };
}

/** "How many planets…? Eight. Why?" (the answer is left out for ordering and matching). */
function whyPrompt(question: Question, language: string): string {
  const t = messages(language).why;
  const answer = answerText(question, language);
  const vars = { question: question.prompt.trim(), answer };
  return format(answer ? t.prompt : t.promptNoAnswer, vars);
}

/** The right answer as short text for the prompt ("" when it would be too long). */
function answerText(question: Question, language: string): string {
  const t = messages(language).overlay;
  switch (question.type) {
    case 'multiple-choice':
      return question.choices[question.answerIndex] ?? '';
    case 'true-false':
      return question.answer ? t.true : t.false;
    case 'typed':
      return question.answers[0] ?? '';
    default:
      return '';
  }
}

/** Drops a short cheer at the start ("Yes! ", "Right! ", "أحسنت! "), so all reasons look alike. */
export function asReason(explanation: string): string {
  return explanation
    .trim()
    .replace(/^[^.!?؟،,]{1,14}!\s+/u, '')
    .trim();
}

const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);

function usable(reason: string): boolean {
  return words(reason).length >= MIN_WORDS && reason.length <= MAX_CHARS;
}

/**
 * The explanation says more than the question and its answer (at least 2 new words). "Jupiter is
 * the largest planet." after "Which is the largest planet? Jupiter" is no reason.
 */
function addsToAnswer(reason: string, question: Question, language: string): boolean {
  const known = new Set(words(`${question.prompt} ${answerText(question, language)}`));
  return words(reason).filter((w) => !known.has(w)).length >= 2;
}

const same = (a: string, b: string) => words(a).join(' ') === words(b).join(' ');

/** Few shared words (Jaccard below 0.5): a different reason, not the same one reworded. */
export function clearlyDifferent(a: string, b: string): boolean {
  const x = new Set(words(a));
  const y = new Set(words(b));
  if (x.size === 0 || y.size === 0) return false;
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / (x.size + y.size - shared) < 0.5;
}

function unique(items: string[]): string[] {
  return items.filter((item, i) => items.findIndex((other) => same(other, item)) === i);
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy;
}

/** The lesson of a question: from its facts when known, else its id ("u1-l1-q02" → "u1-l1"). */
export function lessonKey(facts: { id: string; lessonId: string }[] = []) {
  const byFact = new Map(facts.map((f) => [f.id, f.lessonId]));
  return (q: Question): string => {
    for (const f of q.factIds) {
      const lesson = byFact.get(f);
      if (lesson) return lesson;
    }
    return q.id.replace(/-q\d+$/, '');
  };
}
