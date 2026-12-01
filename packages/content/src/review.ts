import { z } from 'zod';
import {
  type CoverageReport,
  type Fact,
  type PackManifest,
  Question,
  type QuestionIssue,
} from './schema.ts';

/**
 * Teacher review: a person checks every question of a pack and keeps, edits or removes it.
 * The pack's own files are never changed. The decisions live in a small review file
 * (review.json next to the pack, or in the app's folder for built-in packs) that is applied
 * as an overlay when the pack loads: removed questions are never asked, edited ones are used.
 *
 * Everything here is pure (no IO), so it runs anywhere and is easy to test.
 */
export const REVIEW_FORMAT_VERSION = 1;

/** What the teacher decided for one question. */
export const ReviewEntry = z.object({
  decision: z.enum(['keep', 'edited', 'removed']),
  /**
   * Fingerprint of the pack's question when the teacher decided. If the pack's question
   * changes later, the decision no longer applies and the question shows as not reviewed.
   */
  fingerprint: z.string(),
  /** The teacher's version (only for "edited"). */
  question: Question.optional(),
  /** ISO date and time of the decision. */
  at: z.string(),
});
export type ReviewEntry = z.infer<typeof ReviewEntry>;

export const PackReview = z.object({
  formatVersion: z.literal(REVIEW_FORMAT_VERSION),
  packId: z.string(),
  /** The teacher's name, typed once. */
  reviewer: z.string().max(80).default(''),
  /** By question id. */
  questions: z.record(z.string(), ReviewEntry).default({}),
  /** Set the first time every question was reviewed (kept when new questions arrive later). */
  completedAt: z.string().optional(),
});
export type PackReview = z.infer<typeof PackReview>;

export function emptyReview(packId: string): PackReview {
  return { formatVersion: REVIEW_FORMAT_VERSION, packId, reviewer: '', questions: {} };
}

/** A key in sorted order, so the same question always gives the same text. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** A short fingerprint of a question's content (FNV-1a, 8 hex digits). Not for security. */
export function questionFingerprint(question: Question): string {
  const text = stableJson(question);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** The decision for a question, if it still applies (the pack's question did not change). */
export function decisionFor(review: PackReview | undefined, question: Question) {
  const entry = review?.questions[question.id];
  if (!entry || entry.fingerprint !== questionFingerprint(question)) return undefined;
  return entry;
}

/** The questions to ask: removed ones left out, edited ones replaced by the teacher's version. */
export function applyReview(questions: Question[], review: PackReview | undefined): Question[] {
  if (!review) return questions;
  const result: Question[] = [];
  for (const question of questions) {
    const entry = decisionFor(review, question);
    if (entry?.decision === 'removed') continue;
    if (entry?.decision === 'edited' && entry.question) result.push(entry.question);
    else result.push(question);
  }
  return result;
}

/** Why an edit cannot be saved. The app shows each code as a sentence in its language. */
export type EditProblem =
  | 'changed-id'
  | 'changed-type'
  | 'empty-prompt'
  | 'empty-explanation'
  | 'empty-choice'
  | 'same-choices'
  | 'answer-out-of-range'
  | 'too-few'
  | 'too-many'
  | 'invalid';

/**
 * Checks a teacher's edit with the pack's own schema, plus what the schema cannot say: the
 * same question (id and type), no empty text, the right answer among the choices.
 */
export function validateEdit(
  original: Question,
  edited: unknown,
): { ok: true; question: Question } | { ok: false; problems: EditProblem[] } {
  const problems: EditProblem[] = [];
  const raw = edited as Partial<Record<string, unknown>> | null;
  if (!raw || typeof raw !== 'object') return { ok: false, problems: ['invalid'] };
  if (raw.id !== original.id) problems.push('changed-id');
  if (raw.type !== original.type) problems.push('changed-type');
  const blank = (v: unknown) => typeof v !== 'string' || v.trim() === '';
  if (blank(raw.prompt)) problems.push('empty-prompt');
  if (blank(raw.explanation)) problems.push('empty-explanation');
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const texts: unknown[] =
    original.type === 'multiple-choice'
      ? list(raw.choices)
      : original.type === 'typed'
        ? list(raw.answers)
        : original.type === 'ordering'
          ? list(raw.items)
          : original.type === 'matching'
            ? list(raw.pairs).flatMap((p) => {
                const pair = p as { left?: unknown; right?: unknown } | null;
                return [pair?.left, pair?.right];
              })
            : [];
  if (texts.some(blank)) problems.push('empty-choice');
  const norm = (v: unknown) =>
    String(v ?? '')
      .trim()
      .toLowerCase();
  const sameIn = (items: unknown[]) => new Set(items.map(norm)).size !== items.length;
  if (original.type === 'multiple-choice' || original.type === 'ordering') {
    if (sameIn(texts)) problems.push('same-choices');
  }
  if (original.type === 'matching') {
    const pairs = list(raw.pairs) as { left?: unknown; right?: unknown }[];
    if (sameIn(pairs.map((p) => p?.left)) || sameIn(pairs.map((p) => p?.right))) {
      problems.push('same-choices');
    }
  }
  const sizes: Partial<Record<Question['type'], [number, number]>> = {
    'multiple-choice': [3, 4],
    typed: [1, 20],
    ordering: [3, 6],
    matching: [3, 5],
  };
  const size = sizes[original.type];
  const count = original.type === 'matching' ? list(raw.pairs).length : texts.length;
  if (size && count < size[0]) problems.push('too-few');
  if (size && count > size[1]) problems.push('too-many');
  if (original.type === 'multiple-choice') {
    const index = raw.answerIndex;
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= count) {
      problems.push('answer-out-of-range');
    }
  }
  if (problems.length) return { ok: false, problems: [...new Set(problems)] };
  // Trimmed text; the facts it tests stay the pack's.
  const trimmed = trimStrings({ ...raw, factIds: original.factIds }) as unknown;
  const parsed = Question.safeParse(trimmed);
  if (!parsed.success) return { ok: false, problems: ['invalid'] };
  return { ok: true, question: parsed.data };
}

function trimStrings(value: unknown): unknown {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map(trimStrings);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, trimStrings(v)]));
  }
  return value;
}

export type Decision = 'keep' | 'edit' | 'remove' | 'clear';

/**
 * Records a decision and returns the new review (the old one is not changed). "edit" needs a
 * valid edited question (see validateEdit); "clear" forgets the decision.
 */
export function recordDecision(
  review: PackReview,
  questions: Question[],
  questionId: string,
  decision: Decision,
  now: Date,
  edited?: Question,
): PackReview {
  const original = questions.find((q) => q.id === questionId);
  if (!original) return review;
  const entries = { ...review.questions };
  if (decision === 'clear') {
    delete entries[questionId];
  } else {
    const entry: ReviewEntry = {
      decision: decision === 'keep' ? 'keep' : decision === 'remove' ? 'removed' : 'edited',
      fingerprint: questionFingerprint(original),
      at: now.toISOString(),
    };
    if (decision === 'edit') {
      if (!edited) return review;
      // An edit that changes nothing is a "keep".
      if (questionFingerprint(edited) === entry.fingerprint) entry.decision = 'keep';
      else entry.question = edited;
    }
    entries[questionId] = entry;
  }
  const next: PackReview = { ...review, questions: entries };
  if (!next.completedAt && reviewProgress(questions, next).notReviewed === 0) {
    next.completedAt = now.toISOString();
  }
  return next;
}

export interface ReviewProgress {
  total: number;
  reviewed: number;
  kept: number;
  edited: number;
  removed: number;
  notReviewed: number;
}

/** How far the review is: decisions that still apply, per kind. */
export function reviewProgress(
  questions: Question[],
  review: PackReview | undefined,
  manifest?: Pick<PackManifest, 'review'>,
): ReviewProgress {
  const checked = new Set(manifest?.review?.fingerprints ?? []);
  const progress: ReviewProgress = {
    total: questions.length,
    reviewed: 0,
    kept: 0,
    edited: 0,
    removed: 0,
    notReviewed: 0,
  };
  for (const question of questions) {
    const entry = decisionFor(review, question);
    if (entry?.decision === 'keep') progress.kept++;
    else if (entry?.decision === 'edited') progress.edited++;
    else if (entry?.decision === 'removed') progress.removed++;
    else if (checked.has(questionFingerprint(question))) progress.kept++;
    else {
      progress.notReviewed++;
      continue;
    }
    progress.reviewed++;
  }
  return progress;
}

/**
 * The "Checked by a teacher" badge:
 * - checked: every question was reviewed (by whom, and when);
 * - outdated: it was all checked once, but the pack has questions nobody reviewed since;
 * - partial: a review is under way;
 * - none: nobody reviewed it.
 */
export type ReviewBadge =
  | { state: 'checked'; reviewer: string; date: string; total: number }
  | { state: 'outdated'; reviewer: string; date: string; notReviewed: number; total: number }
  | { state: 'partial'; reviewed: number; total: number }
  | { state: 'none'; total: number };

export function reviewBadge(
  questions: Question[],
  review: PackReview | undefined,
  manifest?: Pick<PackManifest, 'review'>,
): ReviewBadge {
  const progress = reviewProgress(questions, review, manifest);
  const total = progress.total;
  const localDone = review?.completedAt;
  const reviewer = (review?.reviewer || manifest?.review?.reviewer || '').trim();
  const date = lastDecision(review) ?? localDone ?? manifest?.review?.date ?? '';
  const everChecked = Boolean(localDone || manifest?.review);
  if (total > 0 && progress.notReviewed === 0 && everChecked) {
    return { state: 'checked', reviewer, date, total };
  }
  if (everChecked && progress.notReviewed > 0) {
    return { state: 'outdated', reviewer, date, notReviewed: progress.notReviewed, total };
  }
  if (progress.reviewed > 0) return { state: 'partial', reviewed: progress.reviewed, total };
  return { state: 'none', total };
}

function lastDecision(review: PackReview | undefined): string | undefined {
  const dates = Object.values(review?.questions ?? {}).map((e) => e.at);
  return dates.length ? dates.sort().at(-1) : undefined;
}

/** A problem worth a second look, from the pipeline's AI review or from a quick check here. */
export interface QuestionFlag {
  source: 'pipeline' | 'check';
  kind: QuestionIssue['kind'] | 'unknown-fact' | 'answer-out-of-range' | 'same-choices' | 'long';
  severity: 'high' | 'low';
  /** The pipeline's words (in the pack's language or English). */
  problem?: string;
}

/** Words above which a question is hard to read between two game moments. */
export const LONG_QUESTION_WORDS = 25;

/** Flags for every question that has one, by question id. */
export function questionFlags(
  questions: Question[],
  facts: Fact[],
  coverage?: Pick<CoverageReport, 'questionIssues'>,
): Record<string, QuestionFlag[]> {
  const known = new Set(facts.map((f) => f.id));
  const flags: Record<string, QuestionFlag[]> = {};
  const add = (id: string, flag: QuestionFlag) => {
    flags[id] ??= [];
    flags[id].push(flag);
  };
  for (const issue of coverage?.questionIssues ?? []) {
    add(issue.questionId, {
      source: 'pipeline',
      kind: issue.kind,
      severity: issue.severity,
      problem: issue.problem,
    });
  }
  for (const q of questions) {
    if (facts.length && q.factIds.some((id) => !known.has(id))) {
      add(q.id, { source: 'check', kind: 'unknown-fact', severity: 'high' });
    }
    if (q.type === 'multiple-choice') {
      if (q.answerIndex >= q.choices.length) {
        add(q.id, { source: 'check', kind: 'answer-out-of-range', severity: 'high' });
      }
      const norm = q.choices.map((c) => c.trim().toLowerCase());
      if (new Set(norm).size !== norm.length) {
        add(q.id, { source: 'check', kind: 'same-choices', severity: 'high' });
      }
    }
    if (q.prompt.split(/\s+/).filter(Boolean).length > LONG_QUESTION_WORDS) {
      add(q.id, { source: 'check', kind: 'long', severity: 'low' });
    }
  }
  return flags;
}

/** Questions grouped by lesson, in the pack's lesson order (unknown lessons last). */
export function questionsByLesson(
  questions: Question[],
  facts: Fact[],
  manifest: Pick<PackManifest, 'units'>,
): { lessonId: string; title: string; unitTitle: string; questions: Question[] }[] {
  const lessonOfFact = new Map(facts.map((f) => [f.id, f.lessonId]));
  const lessons = manifest.units.flatMap((u) =>
    u.lessons.map((l) => ({ lessonId: l.id, title: l.title, unitTitle: u.title })),
  );
  const lessonOf = (q: Question): string => {
    for (const id of q.factIds) {
      const lesson = lessonOfFact.get(id);
      if (lesson) return lesson;
    }
    // Ids like "u1-l2-q03" carry their lesson.
    return lessons.find((l) => q.id.startsWith(`${l.lessonId}-`))?.lessonId ?? '';
  };
  const groups = new Map<string, Question[]>();
  for (const q of questions) {
    const id = lessonOf(q);
    groups.set(id, [...(groups.get(id) ?? []), q]);
  }
  const ordered = lessons
    .filter((l) => groups.has(l.lessonId))
    .map((l) => ({ ...l, questions: groups.get(l.lessonId) ?? [] }));
  const rest = [...groups.keys()].filter((id) => !lessons.some((l) => l.lessonId === id));
  for (const id of rest) {
    ordered.push({ lessonId: id, title: id, unitTitle: '', questions: groups.get(id) ?? [] });
  }
  return ordered;
}

/**
 * A reviewed copy of a pack to share: the teacher's version of the questions. When every
 * question is reviewed, pack.json also gets the badge (reviewer, date, the fingerprint of each
 * question), so questions added later show as not reviewed. Otherwise there is no badge.
 */
export function reviewedCopy(
  manifest: PackManifest,
  questions: Question[],
  review: PackReview,
  now: Date,
): { manifest: PackManifest; questions: Question[] } {
  const final = applyReview(questions, review);
  const { review: _old, ...rest } = manifest;
  if (reviewProgress(questions, review, manifest).notReviewed > 0) {
    return { manifest: rest, questions: final };
  }
  return {
    manifest: {
      ...rest,
      review: {
        reviewer: review.reviewer.trim() || manifest.review?.reviewer || '',
        date: (lastDecision(review) ?? now.toISOString()).slice(0, 10),
        fingerprints: final.map(questionFingerprint),
      },
    },
    questions: final,
  };
}
