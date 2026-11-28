/**
 * Question of the day and the review that keeps a streak (the streak shield). Pure functions,
 * no IO: the engine and the hub call them with the saved cards and days.
 *
 * Days are the player's local calendar days ("2026-11-28", see dayKey). Day arithmetic works
 * on these keys, never on clock times, so it is the same in every time zone and on the days
 * clocks change (DST).
 */
import { type CardInput, fsrs } from 'ts-fsrs';
import type { DayStats } from './report.ts';

const KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The day `n` days after (or before, when negative) a day key. */
export function addDays(day: string, n: number): string {
  const m = KEY.exec(day);
  if (!m) throw new Error(`Not a day: ${day}`);
  // UTC has no DST: one calendar day is always 24 hours there.
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n));
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${d.getUTCFullYear()}-${mm}-${dd}`;
}

/** Noon of a day key in local time (noon exists on every day, also when clocks change). */
export function dayNoon(day: string): Date {
  const m = KEY.exec(day);
  if (!m) throw new Error(`Not a day: ${day}`);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
}

/** The player's offset from UTC in minutes at a moment (east positive), for the day record. */
export function utcOffset(at: Date): number {
  return -at.getTimezoneOffset();
}

/** A small stable hash (FNV-1a), so picks are the same every time for the same day. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const curve = fsrs({ enable_fuzz: false, enable_short_term: false });
/** New questions are picked among the first few in pack order (like the scheduler). */
const NEW_WINDOW = 5;

export interface DailyPickInput {
  /** The pack's questions, in pack order. */
  questions: { id: string; type: string }[];
  getCard(questionId: string): CardInput | undefined;
  /** The day to pick for ("2026-11-28"). */
  day: string;
  /** Mixed into the tie-break, e.g. the pack id. */
  seed?: string;
  /** Questions not to pick (already answered in today's review). */
  exclude?: ReadonlySet<string>;
  /** Kinds the screens can show; others are used only when nothing else is left. */
  kinds?: ReadonlySet<string>;
}

/**
 * Questions ranked for a review on this day, most at risk of being forgotten first: seen
 * questions by FSRS retrievability at noon of the day (lowest first), then new questions (the
 * next few in pack order). Ties are broken by a hash of the day, so the order is the same every
 * time for the same day and cards.
 */
export function rankForReview(input: DailyPickInput): string[] {
  const at = dayNoon(input.day);
  const salt = `${input.seed ?? ''}|${input.day}|`;
  const kinds = input.kinds;
  const allowed = input.questions.filter((q) => !input.exclude?.has(q.id));
  const shown = kinds ? allowed.filter((q) => kinds.has(q.type)) : allowed;
  const pool = shown.length > 0 ? shown : allowed;

  const seen: { id: string; r: number; h: number }[] = [];
  const unseen: string[] = [];
  for (const q of pool) {
    const card = input.getCard(q.id);
    if (card && Number(card.state) !== 0 && card.last_review) {
      const r = Number(curve.retrievability(card, at));
      seen.push({ id: q.id, r: Number.isFinite(r) ? r : 1, h: hash(salt + q.id) });
    } else unseen.push(q.id);
  }
  seen.sort((a, b) => a.r - b.r || a.h - b.h);
  // New ones: the next few in pack order, in a stable shuffled order for the day.
  const next = unseen.slice(0, NEW_WINDOW).sort((a, b) => hash(salt + a) - hash(salt + b));
  return [...seen.map((s) => s.id), ...next, ...unseen.slice(NEW_WINDOW)];
}

/** The question of the day: the one most at risk of being forgotten (undefined: no questions). */
export function pickDailyQuestion(input: DailyPickInput): string | undefined {
  return rankForReview(input)[0];
}

// ── Streak with shields ─────────────────────────────────────────────────────────

export interface StreakRules {
  /** Questions to answer per day for the daily goal (0 = no goal, no streak). */
  goal: number;
  /**
   * The streak shield: a day without the goal still keeps the streak when the player did the
   * short review (question of the day + follow-ups) that day. Off when absent or 0.
   */
  reviewSize?: number;
}

export type DayMark = 'met' | 'shield' | 'some' | 'none';

/** How a day counts: goal met, kept by a shield (review done), some answers, or nothing. */
export function dayMark(stats: DayStats | undefined, rules: StreakRules): DayMark {
  if (!stats) return 'none';
  if (rules.goal > 0 && stats.asked >= rules.goal) return 'met';
  const size = rules.reviewSize ?? 0;
  if (rules.goal > 0 && size > 0 && (stats.review?.length ?? 0) >= size) return 'shield';
  return stats.asked > 0 ? 'some' : 'none';
}

/**
 * A day that may never have happened on the player's calendar: flying east over the date line
 * skips a date. It is forgiven (not counted) when the days around it were recorded with UTC
 * offsets at least 12 hours apart.
 */
function skippedByTravel(days: Record<string, DayStats>, day: string): boolean {
  if (days[day]) return false;
  const before = days[addDays(day, -1)]?.tz;
  const after = days[addDays(day, 1)]?.tz;
  return before !== undefined && after !== undefined && Math.abs(after - before) >= 12 * 60;
}

/**
 * Days in a row that kept the streak (goal met, or a shield), ending today, or yesterday when
 * today is not done yet (the streak is not lost before the day is over). `today` is a day key.
 */
export function streakDays(
  days: Record<string, DayStats>,
  rules: StreakRules,
  today: string,
): number {
  if (rules.goal <= 0) return 0;
  const kept = (day: string) => {
    const mark = dayMark(days[day], rules);
    return mark === 'met' || mark === 'shield';
  };
  let day = kept(today) ? today : addDays(today, -1);
  let streak = 0;
  // A streak cannot be longer than the days on record (guards the loop on odd data).
  const limit = Object.keys(days).length + 1;
  while (streak <= limit) {
    if (kept(day)) streak++;
    else if (!(streak > 0 && skippedByTravel(days, day) && kept(addDays(day, -1)))) break;
    day = addDays(day, -1);
  }
  return streak;
}

// ── Today's review ──────────────────────────────────────────────────────────────

export interface DailyProgress {
  /** The question of the day was answered today. */
  answered: boolean;
  /** Right or wrong (only once answered). */
  correct?: boolean;
  /** Review questions answered today (the question of the day counts as the first). */
  done: number;
  /** How many make a review day. */
  needed: number;
}

export function dailyProgress(stats: DayStats | undefined, reviewSize: number): DailyProgress {
  const answered = stats?.qotdCorrect !== undefined;
  return {
    answered,
    ...(answered ? { correct: stats?.qotdCorrect } : {}),
    done: stats?.review?.length ?? 0,
    needed: Math.max(1, reviewSize),
  };
}
