import type { GameEvent } from '@game-learning/protocol';

/**
 * A mechanic (game mode) decides WHEN to challenge the player, based on game events.
 * New modes ("boss prep", "study raid", …) implement this interface; the engine does the rest.
 */
export interface Mechanic {
  readonly id: string;
  onEvent(event: GameEvent, ctx: MechanicContext): void;
  /** Called every few seconds (see Engine.tick), for time-based modes. */
  onTick?(ctx: MechanicContext): void;
}

export interface MechanicContext {
  now: Date;
  /** True while a question is on screen; most mechanics should not stack questions. */
  challengeActive: boolean;
  /** Effects the connected game can apply (from its "hello"). */
  gameEffects: ReadonlySet<string>;
  /** A game is connected and in actual play (not at a menu). Clock-based questions wait for it. */
  gameConnected: boolean;
  /**
   * The player can take a question now: not fighting, in control (games that report
   * "player.calm"/"player.busy"; always true for other games, or with waitForCalm off).
   */
  calm: boolean;
  /**
   * How much longer cooldowns are right now: 1 normally, 2 while the player keeps pressing
   * "Later" (back-off). Mechanics multiply their waits by it.
   */
  cooldownScale: number;
  /**
   * Ask the next question. `reason` is shown to the player (usually the event name).
   * `interrupts`: the moment comes from the clock or the map, not from a pause in play, so the
   * question waits for a calm moment in games that report it (see pacing.ts).
   */
  ask(reason: string, options?: AskOptions): void;
  /** Show a short lesson section first, then ask a question about it (falls back to ask). */
  teach(reason: string, options?: AskOptions): void;
  /** Show one fact without stopping play (e.g. while loading). */
  showFact(reason: string): void;
}

export interface AskOptions {
  /** Wait for a calm moment before asking (games that report it). */
  interrupts?: boolean;
}

export interface DeathRecoveryOptions {
  /** Minimum time between two questions, so frequent deaths do not flood the player. */
  cooldownMs: number;
}

/** After the player dies, offer a question; a right answer earns a reward. */
export class DeathRecovery implements Mechanic {
  readonly id = 'death-recovery';
  readonly #options: DeathRecoveryOptions;
  #lastAsked = Number.NEGATIVE_INFINITY;

  constructor(options: Partial<DeathRecoveryOptions> = {}) {
    this.#options = { cooldownMs: options.cooldownMs ?? 30_000 };
  }

  onEvent(event: GameEvent, ctx: MechanicContext): void {
    if (event.name !== 'player.died' || ctx.challengeActive) return;
    if (ctx.now.getTime() - this.#lastAsked < this.#options.cooldownMs * ctx.cooldownScale) return;
    this.#lastAsked = ctx.now.getTime();
    ctx.ask(event.name);
  }
}

export interface EventQuestionsOptions {
  /** Mechanic id, e.g. "bench-review". */
  id: string;
  /** Events that trigger a question, e.g. ["player.rested"]. */
  events: string[];
  /** Minimum time between two questions from this trigger. */
  cooldownMs: number;
  /**
   * The moment can come in the middle of action (a new area): wait for a calm moment. Moments
   * that are calm already (a bench) or must be immediate (a boss arena door) leave it off.
   */
  interrupts?: boolean;
}

/** Ask a question when one of the given events happens (a bench rest, a new area, a boss). */
export class EventQuestions implements Mechanic {
  readonly id: string;
  readonly #options: EventQuestionsOptions;
  #lastAsked = Number.NEGATIVE_INFINITY;

  constructor(options: EventQuestionsOptions) {
    this.id = options.id;
    this.#options = options;
  }

  onEvent(event: GameEvent, ctx: MechanicContext): void {
    if (!this.#options.events.includes(event.name) || ctx.challengeActive) return;
    if (ctx.now.getTime() - this.#lastAsked < this.#options.cooldownMs * ctx.cooldownScale) return;
    this.#lastAsked = ctx.now.getTime();
    ctx.ask(event.name, this.#options.interrupts ? { interrupts: true } : undefined);
  }
}

/** Ask a question every few minutes while a game is connected (good players rarely die). */
export class TimedQuestions implements Mechanic {
  readonly id = 'timed';
  readonly #everyMs: number;
  #lastAsked: number | undefined;

  constructor(options: { everyMs: number }) {
    this.#everyMs = options.everyMs;
  }

  onEvent(_event: GameEvent, ctx: MechanicContext): void {
    // The timer starts with the game's first event (or the first tick with a game).
    this.#lastAsked ??= ctx.now.getTime();
  }

  onTick(ctx: MechanicContext): void {
    if (!ctx.gameConnected) {
      this.#lastAsked = undefined; // start counting again when the game comes back
      return;
    }
    const now = ctx.now.getTime();
    this.#lastAsked ??= now;
    if (ctx.challengeActive || now - this.#lastAsked < this.#everyMs * ctx.cooldownScale) return;
    this.#lastAsked = now;
    // The clock does not know what the player is doing: wait for a calm moment.
    ctx.ask('timer', { interrupts: true });
  }
}

/**
 * Warm-up: a few review questions in a row when the game starts (spaced repetition asks
 * the overdue ones first). Waits a few seconds after each answer so the feedback can be read.
 */
export class WarmUp implements Mechanic {
  readonly id = 'warm-up';
  readonly #count: number;
  readonly #gapMs: number;
  #asked = 0;
  #lastBusy = Number.NEGATIVE_INFINITY;

  constructor(options: { questions: number; gapMs?: number }) {
    this.#count = options.questions;
    this.#gapMs = options.gapMs ?? 5_000;
  }

  onEvent(): void {}

  onTick(ctx: MechanicContext): void {
    const now = ctx.now.getTime();
    if (ctx.challengeActive) {
      this.#lastBusy = now;
      return;
    }
    // In games that report it, the warm-up waits until the player is not fighting.
    if (this.#asked >= this.#count || !ctx.gameConnected || !ctx.calm) return;
    if (now - this.#lastBusy < this.#gapMs) return;
    this.#asked++;
    this.#lastBusy = now;
    ctx.ask('warm-up');
  }
}

/** At a bench: a short lesson section, then a question about it (setting lessonAtBench). */
export class BenchLesson implements Mechanic {
  readonly id = 'bench-lesson';
  readonly #cooldownMs: number;
  #lastAsked = Number.NEGATIVE_INFINITY;

  constructor(options: { cooldownMs?: number } = {}) {
    this.#cooldownMs = options.cooldownMs ?? 60_000;
  }

  onEvent(event: GameEvent, ctx: MechanicContext): void {
    if (event.name !== 'player.rested' || ctx.challengeActive) return;
    if (ctx.now.getTime() - this.#lastAsked < this.#cooldownMs * ctx.cooldownScale) return;
    this.#lastAsked = ctx.now.getTime();
    ctx.teach(event.name);
  }
}

/** While the game loads, show a fact from the material (setting factsOnLoading). */
export class LoadingFacts implements Mechanic {
  readonly id = 'loading-facts';
  readonly #cooldownMs: number;
  #lastShown = Number.NEGATIVE_INFINITY;

  constructor(options: { cooldownMs?: number } = {}) {
    this.#cooldownMs = options.cooldownMs ?? 20_000;
  }

  onEvent(event: GameEvent, ctx: MechanicContext): void {
    if (event.name !== 'loading.started' || ctx.challengeActive) return;
    if (ctx.now.getTime() - this.#lastShown < this.#cooldownMs) return;
    this.#lastShown = ctx.now.getTime();
    ctx.showFact(event.name);
  }
}

/**
 * Talking to an NPC sometimes brings a fact from the material (setting npcFacts). The fact is
 * shown next to the conversation; the NPC's own words stay.
 */
export class NpcFacts implements Mechanic {
  readonly id = 'npc-facts';
  readonly #chance: number;
  readonly #cooldownMs: number;
  readonly #random: () => number;
  #lastShown = Number.NEGATIVE_INFINITY;

  constructor(options: { chance: number; cooldownMs?: number; random?: () => number }) {
    this.#chance = options.chance;
    this.#cooldownMs = options.cooldownMs ?? 30_000;
    this.#random = options.random ?? Math.random;
  }

  onEvent(event: GameEvent, ctx: MechanicContext): void {
    if (event.name !== 'npc.talked' || ctx.challengeActive) return;
    if (ctx.now.getTime() - this.#lastShown < this.#cooldownMs) return;
    if (this.#random() >= this.#chance) return;
    this.#lastShown = ctx.now.getTime();
    ctx.showFact(event.name);
  }
}
