import {
  type AnswerStats,
  addAnswer,
  addDay,
  type DayStats,
  dayKey,
  type ProgressStore,
} from '@game-learning/core';
import type { Card, CardInput } from 'ts-fsrs';

/** The part of the Web Storage API the store needs (tests pass a Map-backed fake). */
export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Same shape as the desktop app's progress file (packages/hub/src/progress-store.ts). */
export interface ProgressData {
  version: 1;
  xp: number;
  streak: number;
  cards: Record<string, CardInput>;
  answers: Record<string, AnswerStats>;
  days: Record<string, DayStats>;
}

const empty = (): ProgressData => ({
  version: 1,
  xp: 0,
  streak: 0,
  cards: {},
  answers: {},
  days: {},
});

/** The browser's localStorage, or undefined when the page may not use it (private mode). */
export function browserStorage(): KeyValueStorage | undefined {
  try {
    const storage = globalThis.localStorage;
    const probe = '__game-learning-probe__';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return storage;
  } catch {
    return undefined;
  }
}

/** A storage that forgets everything when the page closes (used when localStorage fails). */
export function memoryStorage(): KeyValueStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

/**
 * Spaced-repetition progress for one pack, kept in the browser (localStorage). It implements the
 * engine's ProgressStore, like the desktop app's file store, so the real scheduler (FSRS) decides
 * what to review next time the page is opened. Nothing leaves the browser.
 */
export class LocalStorageProgressStore implements ProgressStore {
  readonly #key: string;
  readonly #storage: KeyValueStorage;
  #data: ProgressData;

  constructor(packId: string, storage: KeyValueStorage = browserStorage() ?? memoryStorage()) {
    this.#key = `game-learning:progress:${packId}`;
    this.#storage = storage;
    this.#data = this.#read();
  }

  get xp() {
    return this.#data.xp;
  }
  get streak() {
    return this.#data.streak;
  }
  /** Questions answered at least once. */
  get seen() {
    return Object.keys(this.#data.cards).length;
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
  recordAnswer(questionId: string, correct: boolean, at: Date) {
    this.#data.answers[questionId] = addAnswer(this.#data.answers[questionId], correct, at);
    this.#data.days = addDay(this.#data.days, correct, at);
    this.#save();
  }
  answeredOn(at: Date) {
    return this.#data.days[dayKey(at)]?.asked ?? 0;
  }
  /** Right and total answers over all time. */
  totals(): { right: number; asked: number } {
    let right = 0;
    let asked = 0;
    for (const day of Object.values(this.#data.days)) {
      right += day.right;
      asked += day.asked;
    }
    return { right, asked };
  }
  /** Forgets this pack's progress. */
  reset() {
    this.#data = empty();
    this.#storage.removeItem(this.#key);
  }

  #read(): ProgressData {
    try {
      const raw = this.#storage.getItem(this.#key);
      if (!raw) return empty();
      const parsed = JSON.parse(raw) as Partial<ProgressData>;
      if (parsed.version !== 1 || typeof parsed.cards !== 'object' || !parsed.cards) {
        return empty();
      }
      return {
        ...empty(),
        ...parsed,
        xp: Number(parsed.xp) || 0,
        streak: Number(parsed.streak) || 0,
      };
    } catch {
      // Unreadable data (edited by hand, an old format): start fresh rather than break the page.
      return empty();
    }
  }

  #save() {
    try {
      this.#storage.setItem(this.#key, JSON.stringify(this.#data));
    } catch {
      // Storage full or blocked: progress lives on in memory for this visit.
    }
  }
}
