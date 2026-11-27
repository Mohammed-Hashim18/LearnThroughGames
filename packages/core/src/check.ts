import type { Question } from '@game-learning/content';

/**
 * The learning check: the same few questions before playing and again later, so a learner (or
 * a parent, a teacher, a study) can see what was learned: "2/5 before, 4/5 now". Pure
 * functions; the hub keeps the chosen questions and the results in a small file per player.
 *
 * Only questions with one clear answer are used (multiple choice and true/false), spread over
 * the pack's lessons, and the set stays the same for a player so the scores can be compared.
 */
export const CHECK_SIZE = 5;

const CHECK_TYPES: readonly Question['type'][] = ['multiple-choice', 'true-false'];

export interface CheckResult {
  /** ISO time. */
  at: string;
  right: number;
  total: number;
}

export interface CheckFile {
  /** The questions of this player's check, in order (kept so every check is the same). */
  questionIds: string[];
  results: CheckResult[];
}

/**
 * Picks the check's questions: one from each lesson in turn (so every lesson counts), taking
 * questions of the kinds above, in a random order within each lesson.
 */
export function pickCheckQuestions(
  questions: readonly Question[],
  facts: readonly { id: string; lessonId: string }[] = [],
  size = CHECK_SIZE,
  random: () => number = Math.random,
): string[] {
  // A question's lesson is the lesson of its first fact.
  const lessonOf = new Map(facts.map((f) => [f.id, f.lessonId]));
  const byLesson = new Map<string, Question[]>();
  for (const q of questions) {
    if (!CHECK_TYPES.includes(q.type)) continue;
    const lesson = lessonOf.get(q.factIds[0] ?? '') ?? '';
    const list = byLesson.get(lesson) ?? [];
    list.push(q);
    byLesson.set(lesson, list);
  }
  const lessons = [...byLesson.values()].map((list) => shuffled(list, random));
  const picked: string[] = [];
  for (let round = 0; picked.length < size; round++) {
    let tookAny = false;
    for (const list of lessons) {
      const q = list[round];
      if (!q || picked.length >= size) continue;
      picked.push(q.id);
      tookAny = true;
    }
    if (!tookAny) break;
  }
  return picked;
}

/** What the main window shows: the first score, the latest, and the change. */
export interface CheckSummary {
  first?: CheckResult;
  latest?: CheckResult;
  /** Latest right answers minus the first (only with two checks or more). */
  gain?: number;
  checks: number;
}

export function summarizeChecks(results: readonly CheckResult[]): CheckSummary {
  const first = results[0];
  const latest = results.at(-1);
  return {
    checks: results.length,
    ...(first ? { first } : {}),
    ...(latest ? { latest } : {}),
    ...(first && latest && results.length > 1 ? { gain: latest.right - first.right } : {}),
  };
}

/** Plain, anonymous text for a report or a message: no names, only the scores and dates. */
export function checkReport(results: readonly CheckResult[], packTitle: string): string {
  const lines = results.map((r, i) => `${i + 1}. ${r.at.slice(0, 10)}: ${r.right}/${r.total}`);
  const summary = summarizeChecks(results);
  const gain =
    summary.gain === undefined ? '' : `\nChange: ${summary.gain >= 0 ? '+' : ''}${summary.gain}`;
  return `Learning check: ${packTitle}\n${lines.join('\n')}${gain}`;
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}
