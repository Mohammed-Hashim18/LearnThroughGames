/**
 * Progress report: what a player has learned, fact by fact. Pure functions, no IO, so the same
 * report can be printed by the CLI today and shown in a parent view or on a phone later.
 */

import type { Question } from '@game-learning/content';
import { addDays, type DayMark, dayMark, streakDays, utcOffset } from './daily.ts';

/** Answer counts for one question. Stored next to the spaced-repetition card. */
export interface AnswerStats {
  asked: number;
  right: number;
  /** ISO time of the last answer. */
  lastAt: string;
  lastCorrect: boolean;
}

export function addAnswer(
  previous: AnswerStats | undefined,
  correct: boolean,
  at: Date,
): AnswerStats {
  return {
    asked: (previous?.asked ?? 0) + 1,
    right: (previous?.right ?? 0) + (correct ? 1 : 0),
    lastAt: at.toISOString(),
    lastCorrect: correct,
  };
}

/**
 * - `strong`: answered right recently and often, and the scheduler moved it to long-term review
 * - `learning`: seen, mostly right, not yet long-term
 * - `weak`: the last answer was wrong, under 60% right, or forgotten after being learned
 * - `not-seen`: no question about it was asked yet
 */
export type FactStatus = 'strong' | 'learning' | 'weak' | 'not-seen';

export interface ReportInput {
  lessons: { id: string; title: string; unitTitle?: string }[];
  facts: { id: string; lessonId: string; statement: string }[];
  questions: { id: string; factIds: string[] }[];
  /** Spaced-repetition cards by question id, as saved (state: 0 new, 1 learning, 2 review, 3 relearning). */
  cards: Record<string, { state?: number | string; reps?: number; lapses?: number } | undefined>;
  /** Answer counts by question id. Older progress files have none; cards are used instead. */
  answers?: Record<string, AnswerStats | undefined>;
  xp?: number;
}

export interface FactReport {
  id: string;
  statement: string;
  status: FactStatus;
  asked: number;
  right: number;
}

export interface LessonReport {
  id: string;
  title: string;
  unitTitle?: string;
  counts: Record<FactStatus, number>;
  facts: FactReport[];
}

export interface ProgressReport {
  xp: number;
  totals: Record<FactStatus, number> & { facts: number; asked: number; right: number };
  lessons: LessonReport[];
}

const REVIEW = 2;
const RELEARNING = 3;

const emptyCounts = (): Record<FactStatus, number> => ({
  strong: 0,
  learning: 0,
  weak: 0,
  'not-seen': 0,
});

export function buildReport(input: ReportInput): ProgressReport {
  const questionsByFact = new Map<string, string[]>();
  for (const q of input.questions) {
    for (const factId of q.factIds) {
      questionsByFact.set(factId, [...(questionsByFact.get(factId) ?? []), q.id]);
    }
  }

  const totals = { ...emptyCounts(), facts: 0, asked: 0, right: 0 };
  const lessons = input.lessons.map((lesson): LessonReport => {
    const counts = emptyCounts();
    const facts = input.facts
      .filter((f) => f.lessonId === lesson.id)
      .map((fact): FactReport => {
        const result = factStatus(questionsByFact.get(fact.id) ?? [], input);
        counts[result.status]++;
        totals[result.status]++;
        totals.facts++;
        totals.asked += result.asked;
        totals.right += result.right;
        return { id: fact.id, statement: fact.statement, ...result };
      });
    return {
      id: lesson.id,
      title: lesson.title,
      ...(lesson.unitTitle ? { unitTitle: lesson.unitTitle } : {}),
      counts,
      facts,
    };
  });
  return { xp: input.xp ?? 0, totals, lessons };
}

/** The status of one fact from the answers to its questions (also used by the knowledge map). */
export function factStatus(
  questionIds: readonly string[],
  input: Pick<ReportInput, 'cards' | 'answers'>,
): { status: FactStatus; asked: number; right: number } {
  let asked = 0;
  let right = 0;
  let last: AnswerStats | undefined;
  let allReview = true;
  let relearning = false;
  for (const id of questionIds) {
    const card = input.cards[id];
    const stats = input.answers?.[id] ?? fromCard(card);
    if (!stats || stats.asked === 0) continue;
    asked += stats.asked;
    right += stats.right;
    if (!last || stats.lastAt > last.lastAt) last = stats;
    const state = Number(card?.state ?? 0);
    if (state !== REVIEW) allReview = false;
    if (state === RELEARNING) relearning = true;
  }
  if (asked === 0) return { status: 'not-seen', asked, right };
  const accuracy = right / asked;
  const lastCorrect = last?.lastCorrect ?? true;
  if (!lastCorrect || accuracy < 0.6 || relearning) return { status: 'weak', asked, right };
  if (allReview && accuracy >= 0.8) return { status: 'strong', asked, right };
  return { status: 'learning', asked, right };
}

/** Older progress files only have cards: reps ≈ answers, lapses ≈ forgotten answers. */
function fromCard(card: ReportInput['cards'][string]): AnswerStats | undefined {
  if (!card?.reps) return undefined;
  const lapses = card.lapses ?? 0;
  return {
    asked: card.reps,
    right: Math.max(0, card.reps - lapses),
    lastAt: '',
    lastCorrect: Number(card.state) !== RELEARNING,
  };
}

// ── Days: daily goal and streak calendar ──────────────────────────────────────

/** Answers on one day. */
export interface DayStats {
  asked: number;
  right: number;
  /** Time a game was connected that day, in ms. */
  playMs?: number;
  /** The player's UTC offset in minutes when the day was first recorded (for travel). */
  tz?: number;
  /** The question of the day picked for this day (kept, so reopening shows the same one). */
  qotd?: string;
  /** Set once the question of the day was answered: right or wrong. */
  qotdCorrect?: boolean;
  /** Questions answered in the day's short review, the question of the day first. */
  review?: string[];
}

/** The player's local calendar day, e.g. "2026-11-23" (a day ends at the player's midnight). */
export function dayKey(at: Date): string {
  const y = at.getFullYear();
  const m = String(at.getMonth() + 1).padStart(2, '0');
  const d = String(at.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDay(
  days: Record<string, DayStats> | undefined,
  correct: boolean,
  at: Date,
): Record<string, DayStats> {
  const key = dayKey(at);
  const today = days?.[key] ?? { asked: 0, right: 0, tz: utcOffset(at) };
  return {
    ...days,
    [key]: { ...today, asked: today.asked + 1, right: today.right + (correct ? 1 : 0) },
  };
}

export function addPlayTime(
  days: Record<string, DayStats> | undefined,
  ms: number,
  at: Date,
): Record<string, DayStats> {
  const key = dayKey(at);
  const today = days?.[key] ?? { asked: 0, right: 0, tz: utcOffset(at) };
  return { ...days, [key]: { ...today, playMs: (today.playMs ?? 0) + ms } };
}

/** Changes the record of the day `at` falls on (question of the day, review). */
export function updateDay(
  days: Record<string, DayStats> | undefined,
  at: Date,
  change: (today: DayStats) => DayStats,
): Record<string, DayStats> {
  const key = dayKey(at);
  return { ...days, [key]: change(days?.[key] ?? { asked: 0, right: 0, tz: utcOffset(at) }) };
}

/**
 * Days in a row with the goal met, ending today, or yesterday when today is not done yet
 * (the streak is not lost before the day is over). With `reviewSize` (the streak shield), a
 * day with the short review done also keeps the streak. See streakDays in daily.ts.
 */
export function dayStreak(
  days: Record<string, DayStats>,
  goal: number,
  today: Date,
  reviewSize = 0,
): number {
  return streakDays(days, { goal, reviewSize }, dayKey(today));
}

/** The last `count` days, oldest first, for a calendar (`shield`: kept by a review). */
export function lastDays(
  days: Record<string, DayStats>,
  goal: number,
  today: Date,
  count = 28,
  reviewSize = 0,
): { day: string; asked: number; met: boolean; shield: boolean; mark: DayMark }[] {
  const end = dayKey(today);
  return Array.from({ length: count }, (_, i) => {
    const day = addDays(end, -(count - 1 - i));
    const mark = dayMark(days[day], { goal, reviewSize });
    return {
      day,
      asked: days[day]?.asked ?? 0,
      met: mark === 'met',
      shield: mark === 'shield',
      mark,
    };
  });
}

/** Share of a lesson's facts that must be strong for its certificate. */
export const CERTIFICATE_SHARE = 0.8;

/** Lessons the player has mastered (at least 80% of their facts strong): one certificate each. */
export function earnedCertificates(report: ProgressReport): LessonReport[] {
  return report.lessons.filter(
    (l) => l.facts.length > 0 && l.counts.strong / l.facts.length >= CERTIFICATE_SHARE,
  );
}

/** A question the player got wrong the last time, for the mistake notebook. */
export interface Mistake {
  questionId: string;
  prompt: string;
  /** The right answer as text (true/false come as "true" / "false", for the page to translate). */
  answer: string;
  explanation: string;
  lastAt: string;
}

/** The right answer of a question as plain text. */
export function answerText(question: Question): string {
  switch (question.type) {
    case 'multiple-choice':
      return question.choices[question.answerIndex] ?? '';
    case 'true-false':
      return String(question.answer);
    case 'typed':
      return question.answers[0] ?? '';
    case 'ordering':
      return question.items.join(' ← ');
    case 'matching':
      return question.pairs.map((p) => `${p.left}: ${p.right}`).join(' · ');
  }
}

/** Questions answered wrong the last time they were asked, most recent first. */
export function mistakes(
  questions: readonly Question[],
  answers: Record<string, AnswerStats> | undefined,
  limit = 20,
): Mistake[] {
  if (!answers) return [];
  return questions
    .flatMap((q) => {
      const stats = answers[q.id];
      return stats && !stats.lastCorrect
        ? [
            {
              questionId: q.id,
              prompt: q.prompt,
              answer: answerText(q),
              explanation: q.explanation,
              lastAt: stats.lastAt,
            },
          ]
        : [];
    })
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt))
    .slice(0, limit);
}
