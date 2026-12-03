import type { Question } from '@game-learning/content';
import type { Answer, ChallengeView } from '@game-learning/protocol';

/**
 * What the player sees: the question without its answer. Ordering and matching items are
 * shuffled (never left in the right order), using `random` so tests can fix it.
 */
export function toView(question: Question, random: () => number = Math.random): ChallengeView {
  switch (question.type) {
    case 'multiple-choice':
      return { kind: 'multiple-choice', prompt: question.prompt, choices: question.choices };
    case 'true-false':
      return { kind: 'true-false', prompt: question.prompt };
    case 'typed':
      return { kind: 'typed', prompt: question.prompt };
    case 'ordering':
      return { kind: 'ordering', prompt: question.prompt, items: shuffled(question.items, random) };
    case 'matching': {
      const right = question.pairs.map((p) => p.right);
      return {
        kind: 'matching',
        prompt: question.prompt,
        left: question.pairs.map((p) => p.left),
        right: shuffled(right, random),
      };
    }
  }
}

export function correctAnswer(question: Question): Answer {
  switch (question.type) {
    case 'multiple-choice':
      return { kind: 'choice', index: question.answerIndex };
    case 'true-false':
      return { kind: 'boolean', value: question.answer };
    case 'typed':
      return { kind: 'text', value: question.answers[0] ?? '' };
    case 'ordering':
      return { kind: 'order', items: question.items };
    case 'matching':
      return { kind: 'pairs', right: question.pairs.map((p) => p.right) };
  }
}

export function isCorrect(question: Question, answer: Answer): boolean {
  switch (question.type) {
    case 'multiple-choice':
      return answer.kind === 'choice' && answer.index === question.answerIndex;
    case 'true-false':
      return answer.kind === 'boolean' && answer.value === question.answer;
    case 'typed':
      return answer.kind === 'text' && question.answers.some((a) => textMatches(answer.value, a));
    case 'ordering':
      return answer.kind === 'order' && sameList(answer.items, question.items);
    case 'matching':
      return (
        answer.kind === 'pairs' &&
        sameList(
          answer.right,
          question.pairs.map((p) => p.right),
        )
      );
  }
}

/**
 * Typed answers: ignore case, punctuation, Arabic vowel marks and common spelling variants
 * (أ إ آ → ا, ى → ي, ة → ه), the article (ال / the / a), and allow a small typo.
 */
export function textMatches(given: string, expected: string): boolean {
  const a = normalizeText(given);
  const b = normalizeText(expected);
  if (a.length === 0) return false;
  if (a === b) return true;
  // A number is right or wrong: 1946 is not a typo of 1945.
  if (/^[\d ]+$/.test(b)) return false;
  const allowed = b.length >= 8 ? 2 : b.length >= 4 ? 1 : 0;
  return levenshtein(a, b) <= allowed;
}

export function normalizeText(text: string): string {
  return (
    text
      .normalize('NFKC')
      .toLowerCase()
      // Arabic-Indic digits (٠-٩, and the Persian ۰-۹) are the same numbers as 0-9.
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
      .replace(/[ً-ٰٟـ]/g, '') // vowel marks, tatweel
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 0 && !['the', 'a', 'an'].includes(w))
      .map((w) => (w.startsWith('ال') && w.length > 3 ? w.slice(2) : w))
      .join(' ')
  );
}

function levenshtein(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost,
      );
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

const sameList = (a: string[], b: string[]) =>
  a.length === b.length && a.every((item, i) => item === b[i]);

/** A shuffled copy that is never in the original order (when there are 2+ items). */
function shuffled(items: string[], random: () => number): string[] {
  const copy = [...items];
  for (let attempt = 0; attempt < 10; attempt++) {
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [copy[i], copy[j]] = [copy[j] as string, copy[i] as string];
    }
    if (!sameList(copy, items)) return copy;
  }
  // Unlucky (or a fixed random in tests): rotate by one.
  return [...items.slice(1), ...items.slice(0, 1)];
}
