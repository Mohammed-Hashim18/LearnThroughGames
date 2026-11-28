/**
 * Pacing: WHEN a question may appear, on top of the mechanics' own moments (issue: calm-moment
 * timing). Three small pure parts the engine combines:
 *   - CalmQueue: an interrupting question waits for the next calm moment (games that report
 *     "player.calm" / "player.busy"), at most `maxWaitMs`; then it is dropped (or asked anyway).
 *   - QuestionBudget: at most N questions per rolling hour, across all moments.
 *   - SkipBackOff: after several "Later" presses in a short time, the moments wait twice as long
 *     for a while.
 * No clocks or IO here: every method takes the time (ms).
 */

export interface PacingOptions {
  /** Interrupting questions wait for a calm moment in games that report it (default true). */
  waitForCalm: boolean;
  /** The longest a question waits for a calm moment (ms). */
  calmMaxWaitMs: number;
  /** After the longest wait: "drop" the question (default) or "ask" it anyway. */
  calmFallback: 'drop' | 'ask';
  /** Questions per rolling hour across all moments; 0 = no cap. Warm-up and study breaks are not counted. */
  maxQuestionsPerHour: number;
  /** Several "Later" presses in a row make the moments wait twice as long for a while. */
  backOffOnSkip: boolean;
}

export const DEFAULT_PACING: PacingOptions = {
  waitForCalm: true,
  calmMaxWaitMs: 60_000,
  calmFallback: 'drop',
  maxQuestionsPerHour: 0,
  backOffOnSkip: false,
};

/** Reasons that never count toward the hourly budget: the player chose them (warm-up, study break). */
export const BUDGET_EXEMPT: ReadonlySet<string> = new Set(['warm-up', 'study-break']);

const HOUR_MS = 60 * 60 * 1000;

/** Times of things that happened, forgotten after `windowMs`. */
export class RollingWindow {
  readonly #windowMs: number;
  #times: number[] = [];

  constructor(windowMs: number) {
    this.#windowMs = windowMs;
  }

  add(now: number): void {
    this.#times.push(now);
  }

  count(now: number): number {
    this.#times = this.#times.filter((t) => now - t < this.#windowMs);
    return this.#times.length;
  }

  clear(): void {
    this.#times = [];
  }
}

/** At most `perHour` questions in any 60 minutes (0 = no cap). */
export class QuestionBudget {
  readonly #asked = new RollingWindow(HOUR_MS);

  /** May a question for this reason be asked now? */
  allows(reason: string, now: number, perHour: number): boolean {
    if (perHour <= 0 || BUDGET_EXEMPT.has(reason)) return true;
    return this.#asked.count(now) < perHour;
  }

  /** A question for this reason was asked. */
  record(reason: string, now: number): void {
    if (!BUDGET_EXEMPT.has(reason)) this.#asked.add(now);
  }
}

export interface BackOffOptions {
  /** This many skips… */
  skips: number;
  /** …within this long (ms)… */
  windowMs: number;
  /** …make cooldowns `factor` times longer for this long (ms). */
  durationMs: number;
  factor: number;
}

export const DEFAULT_BACK_OFF: BackOffOptions = {
  skips: 3,
  windowMs: 10 * 60_000,
  durationMs: 15 * 60_000,
  factor: 2,
};

/** "Later" pressed again and again: give the player some space for a while. */
export class SkipBackOff {
  readonly #options: BackOffOptions;
  readonly #skips: RollingWindow;
  #until = Number.NEGATIVE_INFINITY;

  constructor(options: Partial<BackOffOptions> = {}) {
    this.#options = { ...DEFAULT_BACK_OFF, ...options };
    this.#skips = new RollingWindow(this.#options.windowMs);
  }

  /** The player put a question off. True when this starts a back-off (say so once). */
  skip(now: number): boolean {
    if (this.active(now)) return false;
    this.#skips.add(now);
    if (this.#skips.count(now) < this.#options.skips) return false;
    this.#skips.clear();
    this.#until = now + this.#options.durationMs;
    return true;
  }

  active(now: number): boolean {
    return now < this.#until;
  }

  /** How much longer the moments wait now (1 = normal). */
  scale(now: number): number {
    return this.active(now) ? this.#options.factor : 1;
  }

  /** Ends a back-off (the setting was turned off). */
  reset(): void {
    this.#until = Number.NEGATIVE_INFINITY;
    this.#skips.clear();
  }
}

/** What CalmQueue.poll decided. */
export type CalmDecision<T> =
  | { kind: 'wait' }
  | { kind: 'ask'; item: T; late: boolean }
  | { kind: 'drop'; item: T };

/**
 * One question waiting for a calm moment. A second request while one waits is ignored: after a
 * fight the player gets one question, not a pile of them.
 */
export class CalmQueue<T> {
  #waiting: { item: T; since: number } | undefined;

  get waiting(): T | undefined {
    return this.#waiting?.item;
  }

  /** Keeps the request unless one already waits. */
  request(item: T, now: number): void {
    this.#waiting ??= { item, since: now };
  }

  clear(): void {
    this.#waiting = undefined;
  }

  /**
   * Called with the current situation. `calm`: the player can take a question; `free`: no
   * question, lesson or break is on screen.
   */
  poll(
    now: number,
    calm: boolean,
    free: boolean,
    options: Pick<PacingOptions, 'calmMaxWaitMs' | 'calmFallback'>,
  ): CalmDecision<T> {
    const waiting = this.#waiting;
    if (!waiting) return { kind: 'wait' };
    if (calm && free) {
      this.#waiting = undefined;
      return { kind: 'ask', item: waiting.item, late: false };
    }
    if (now - waiting.since < options.calmMaxWaitMs) return { kind: 'wait' };
    this.#waiting = undefined;
    // Asking anyway only makes sense when nothing else is on screen.
    return options.calmFallback === 'ask' && free
      ? { kind: 'ask', item: waiting.item, late: true }
      : { kind: 'drop', item: waiting.item };
  }
}
