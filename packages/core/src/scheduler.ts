import type { Question } from '@game-learning/content';
import { type Card, type CardInput, createEmptyCard, fsrs, Rating } from 'ts-fsrs';

/**
 * Spaced repetition with FSRS (the algorithm Anki uses).
 * Each question has a card; a right answer pushes it further into the future, a wrong one brings it back soon.
 */
export interface CardStore {
  getCard(questionId: string): CardInput | undefined;
  setCard(questionId: string, card: Card): void;
}

/** How the scheduler varies its picks (tests pass a fixed one). */
export interface SchedulerOptions {
  random?: () => number;
}

/** A question answered wrong comes back after this many other questions (same play session). */
export const RETRY_AFTER = 3;
/** New questions are picked at random among the next few in pack order (keeps lesson order loosely). */
const NEW_WINDOW = 5;

export class QuestionScheduler {
  // No short-term "learning steps": a right answer moves a question days away instead of
  // bringing it back after ten minutes (that felt like the same questions over and over).
  readonly #fsrs = fsrs({ enable_fuzz: true, enable_short_term: false });
  readonly #questions: Question[];
  readonly #store: CardStore;
  readonly #random: () => number;
  /** Questions asked this session, most recent last. */
  readonly #recent: string[] = [];
  /** Answered wrong this session: question id → questions asked since then. */
  readonly #toRetry = new Map<string, number>();

  constructor(questions: Question[], store: CardStore, options: SchedulerOptions = {}) {
    if (questions.length === 0) throw new Error('QuestionScheduler needs at least one question');
    this.#questions = questions;
    this.#store = store;
    this.#random = options.random ?? Math.random;
  }

  /**
   * Picks the next question, so that nothing repeats too soon:
   * 1. a question answered wrong this session, once a few others were asked in between;
   * 2. a question due for review (you are likely to forget it), one of the most overdue;
   * 3. a new question, at random among the next few in pack order;
   * 4. otherwise the one seen longest ago.
   * Questions asked recently this session are skipped while there are others to ask.
   * `exclude` is never picked when anything else is possible.
   * `prefer` (e.g. "practise this area"): after step 1, only those questions are picked while
   * any of them can be.
   * `cover`: exam countdown. Instead of waiting for reviews to fall due, every question gets its
   * turn: never-asked ones first, then the ones reviewed longest ago.
   */
  next(
    now: Date,
    exclude?: string,
    allowed: (q: Question) => boolean = () => true,
    cover = false,
    prefer?: (q: Question) => boolean,
  ): Question {
    const showable = this.#questions.filter(allowed);
    const usable = showable.length > 0 ? showable : this.#questions;
    const notLast = usable.filter((q) => q.id !== exclude);
    const all = notLast.length > 0 ? notLast : usable;

    // 1. Wrong answers come back after RETRY_AFTER other questions.
    const retry = all.find((q) => (this.#toRetry.get(q.id) ?? -1) >= RETRY_AFTER);
    if (retry) return retry;

    const preferred = prefer ? all.filter(prefer) : [];
    const pool = preferred.length > 0 ? preferred : all;

    // Not recently asked (the last half of the pool, at most 20), when possible.
    const memory = Math.min(20, Math.floor(pool.length / 2));
    const recent = new Set(this.#recent.slice(-memory));
    const fresh = pool.filter((q) => !recent.has(q.id) && !this.#toRetry.has(q.id));
    const choices = fresh.length > 0 ? fresh : pool;

    // Exam countdown: never asked first, then the oldest reviews (one of the three oldest).
    if (cover) {
      const last = (q: Question) => {
        const card = this.#store.getCard(q.id);
        return card?.last_review ? new Date(card.last_review).getTime() : card ? 0 : -1;
      };
      const oldest = [...choices].sort((a, b) => last(a) - last(b));
      const unseen = oldest.filter((q) => !this.#store.getCard(q.id));
      return this.#pick(unseen.length > 0 ? unseen.slice(0, NEW_WINDOW) : oldest.slice(0, 3));
    }

    // 2. Due for review: one of the three most overdue.
    const due = choices
      .map((q) => ({ q, card: this.#store.getCard(q.id) }))
      .filter((x) => x.card && new Date(x.card.due).getTime() <= now.getTime())
      .sort((a, b) => new Date(a.card?.due ?? 0).getTime() - new Date(b.card?.due ?? 0).getTime());
    if (due.length > 0) return this.#pick(due.slice(0, 3).map((x) => x.q));

    // 3. New questions, a little shuffled.
    const unseen = choices.filter((q) => !this.#store.getCard(q.id));
    if (unseen.length > 0) return this.#pick(unseen.slice(0, NEW_WINDOW));

    // 4. Everything seen and nothing due: the one asked longest ago (never this session first).
    const order = (q: Question) => {
      const i = this.#recent.lastIndexOf(q.id);
      if (i >= 0) return i;
      return -1e12 + new Date(this.#store.getCard(q.id)?.due ?? 0).getTime() / 1000;
    };
    return [...choices].sort((a, b) => order(a) - order(b))[0] as Question;
  }

  /** `hinted`: right, but only with a hint (rated "hard", so it comes back sooner). */
  record(questionId: string, correct: boolean, now: Date, hinted = false): void {
    for (const [id, since] of this.#toRetry) this.#toRetry.set(id, since + 1);
    if (correct) this.#toRetry.delete(questionId);
    else this.#toRetry.set(questionId, 0);
    this.#recent.push(questionId);
    if (this.#recent.length > 200) this.#recent.shift();

    const card = this.#store.getCard(questionId) ?? createEmptyCard(now);
    const result = this.#fsrs.next(
      card,
      now,
      correct ? (hinted ? Rating.Hard : Rating.Good) : Rating.Again,
    );
    this.#store.setCard(questionId, result.card);
  }

  /**
   * Grades the same review again as "easy" (the player also knew why). `before` is the card as it
   * was before `record`, so the review is not counted twice.
   */
  regradeEasy(questionId: string, before: CardInput | undefined, at: Date): void {
    const result = this.#fsrs.next(before ?? createEmptyCard(at), at, Rating.Easy);
    this.#store.setCard(questionId, result.card);
  }

  #pick(list: Question[]): Question {
    return list[Math.floor(this.#random() * list.length)] ?? (list[0] as Question);
  }
}
