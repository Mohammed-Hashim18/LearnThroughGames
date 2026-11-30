import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  type AnswerStats,
  addAnswer,
  addDay,
  addPlayTime,
  type DayStats,
  dayKey,
  type ProgressStore,
  updateDay,
} from '@game-learning/core';
import type { Card, CardInput } from 'ts-fsrs';
import { profileDir } from './profiles.ts';

export interface ProgressFile {
  version: 1;
  xp: number;
  streak: number;
  cards: Record<string, CardInput>;
  /** Answer counts per question, for progress reports (missing in files from before v0.2). */
  answers?: Record<string, AnswerStats>;
  /** Answers per local day ("2026-11-23"), for the daily goal and the calendar. */
  days?: Record<string, DayStats>;
  /** Answers given with "I'm sure" and how many of them were right. */
  sure?: { asked: number; right: number };
  /** "Practise this area" (knowledge map): facts still waiting; missing = not practising. */
  practice?: string[];
}

/** Where a pack's progress is saved: <config>/progress/<packId>.json. */
/** The active profile's progress for a pack (see profiles.ts). */
export function progressFile(packId: string): string {
  return join(profileDir(), 'progress', `${packId}.json`);
}

/** Reads a progress file; a missing file means nothing was played yet. */
export function readProgressFile(file: string): ProgressFile {
  return existsSync(file)
    ? (JSON.parse(readFileSync(file, 'utf8')) as ProgressFile)
    : { version: 1, xp: 0, streak: 0, cards: {} };
}

/**
 * Progress saved as one JSON file per content pack. Small and easy to inspect;
 * the ProgressStore interface lets us move to SQLite later without touching the engine.
 */
export class FileProgressStore implements ProgressStore {
  readonly #file: string;
  #data: ProgressFile;
  #timer: NodeJS.Timeout | undefined;

  constructor(file: string) {
    this.#file = file;
    this.#data = readProgressFile(file);
  }

  get xp() {
    return this.#data.xp;
  }
  get streak() {
    return this.#data.streak;
  }
  getCard(questionId: string) {
    return this.#data.cards[questionId];
  }
  setCard(questionId: string, card: Card) {
    this.#data.cards[questionId] = card;
    this.#save();
  }
  addXp(amount: number) {
    this.#data.xp += amount;
    this.#save();
  }
  setStreak(streak: number) {
    this.#data.streak = streak;
    this.#save();
  }
  #playSavedAt = 0;
  /** Play time comes every second; it is written at most once a minute (and on exit). */
  addPlayTime(ms: number, at: Date) {
    this.#data.days = addPlayTime(this.#data.days, ms, at);
    if (at.getTime() - this.#playSavedAt >= 60_000) {
      this.#playSavedAt = at.getTime();
      this.#save();
    }
  }
  /** When the player last answered any question in this pack (undefined = never). */
  lastAnsweredAt(): Date | undefined {
    let last = 0;
    for (const card of Object.values(this.#data.cards)) {
      const at = card.last_review ? new Date(card.last_review).getTime() : 0;
      if (at > last) last = at;
    }
    return last > 0 ? new Date(last) : undefined;
  }
  days() {
    return this.#data.days ?? {};
  }
  updateDay(at: Date, change: (today: DayStats) => DayStats) {
    this.#data.days = updateDay(this.#data.days, at, change);
    this.#save();
  }
  answeredOn(at: Date) {
    return this.#data.days?.[dayKey(at)]?.asked ?? 0;
  }
  missedLastTime(questionId: string): boolean {
    return this.#data.answers?.[questionId]?.lastCorrect === false;
  }

  recordAnswer(questionId: string, correct: boolean, at: Date) {
    this.#data.answers ??= {};
    this.#data.answers[questionId] = addAnswer(this.#data.answers[questionId], correct, at);
    this.#data.days = addDay(this.#data.days, correct, at);
    this.#save();
  }

  recordSure(correct: boolean) {
    const sure = this.#data.sure ?? { asked: 0, right: 0 };
    this.#data.sure = { asked: sure.asked + 1, right: sure.right + (correct ? 1 : 0) };
    this.#save();
  }
  get practice(): readonly string[] {
    return this.#data.practice ?? [];
  }
  setPractice(factIds: readonly string[]) {
    const now = this.#data.practice ?? [];
    if (now.length === factIds.length && now.every((id, i) => id === factIds[i])) return;
    if (factIds.length > 0) this.#data.practice = [...factIds];
    else delete this.#data.practice;
    this.#save();
  }

  /** Writes pending changes now (call on shutdown). */
  flush() {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = undefined;
    mkdirSync(dirname(this.#file), { recursive: true });
    const tmp = `${this.#file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.#data, null, 2));
    renameSync(tmp, this.#file);
  }

  #save() {
    if (this.#timer) return;
    this.#timer = setTimeout(() => this.flush(), 500);
  }
}
