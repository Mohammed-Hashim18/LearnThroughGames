import { type GameEvent, StandardEvents } from '@game-learning/protocol';

/**
 * A mechanic (game mode) decides WHEN to challenge the player, based on game events.
 * New modes ("boss prep", "study raid", …) implement this interface; the engine does the rest.
 */
export interface Mechanic {
  readonly id: string;
  onEvent(event: GameEvent, ctx: MechanicContext): void;
  /** Called every few seconds (see Engine.tick), for time-based modes. */
  onTick?(ctx: MechanicContext): void;
  /** Called after the player answers a question (any mechanic's), with the question's reason. */
  onAnswer?(reason: string, correct: boolean, ctx: MechanicContext): void;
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
  /**
   * Ask again the question missed (or put off) at the last death, if there is one. False when
   * there is none or a question is already on screen.
   */
  askMissed?(reason: string): boolean;
  /**
   * Ask the game to apply an effect outside a question (e.g. a shield earned earlier). Returns
   * false when the game cannot apply it; screens hear the result like any reward.
   */
  grant(name: string, amount: number): boolean;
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

/**
 * A second chance: when the player gets back what they lost at a death ("player.recovered",
 * e.g. by beating their Shade in Hollow Knight), the question they missed at that death comes
 * back. Answering it right now earns the usual reward, so a mistake is something to go back for.
 */
export class SecondChance implements Mechanic {
  readonly id = 'second-chance';

  onEvent(event: GameEvent, ctx: MechanicContext): void {
    if (event.name !== StandardEvents.playerRecovered) return;
    ctx.askMissed?.(event.name);
  }
}

/**
 * Homework first: in the first minutes of play, a question every couple of minutes, then
 * nothing more from this mode (the other moments go on as usual). Only time in actual play
 * counts: menus, pauses with the game closed, and time away do not use up the homework time.
 */
export class HomeworkFirst implements Mechanic {
  readonly id = 'homework-first';
  readonly #playMs: number;
  readonly #everyMs: number;
  #played = 0;
  #lastTick: number | undefined;
  #lastAsked: number | undefined;

  constructor(options: { minutes: number; everyMs?: number }) {
    this.#playMs = options.minutes * 60_000;
    this.#everyMs = options.everyMs ?? 2 * 60_000;
  }

  onEvent(): void {}

  onTick(ctx: MechanicContext): void {
    const now = ctx.now.getTime();
    if (!ctx.gameConnected) {
      this.#lastTick = undefined;
      return;
    }
    // A long gap between ticks (the PC slept) is not play.
    if (this.#lastTick !== undefined) this.#played += Math.min(now - this.#lastTick, 30_000);
    this.#lastTick = now;
    this.#lastAsked ??= now;
    if (this.#played >= this.#playMs || ctx.challengeActive) return;
    if (now - this.#lastAsked < this.#everyMs) return;
    this.#lastAsked = now;
    ctx.ask('homework');
  }
}

export interface BossBreatherOptions {
  /** Deaths to the same boss that bring the breather (default 3). */
  deaths?: number;
  /** Quick questions in the breather (default 3). */
  questions?: number;
  /** Shield seconds at the start of the next try, if most breather answers were right (0 = none). */
  shieldSeconds?: number;
  /** The game effect for that shield (default Hollow Knight's). */
  shieldEffect?: string;
  /** A death this long after the boss appeared still counts as a death to that boss (default 5 min). */
  windowMs?: number;
  /** Pause between breather questions, so the answer can be read (default 4 s). */
  gapMs?: number;
}

/**
 * Boss breather: dying again and again to the same boss is when players get frustrated. After
 * `deaths` deaths to one boss, the companion offers a short break: a few quick questions in a row.
 * If most of them are right, the next try at that boss starts with a shield. Beating the boss
 * (boss.ended) clears its count.
 */
export class BossBreather implements Mechanic {
  readonly id = 'boss-breather';
  static readonly reason = 'boss-breather';
  readonly #deaths: number;
  readonly #questions: number;
  readonly #shieldSeconds: number;
  readonly #shieldEffect: string;
  readonly #windowMs: number;
  readonly #gapMs: number;
  /** The boss on screen now (or most recently), and when it appeared. */
  #boss: { name: string; at: number } | undefined;
  readonly #deathCount = new Map<string, number>();
  /** The breather under way: questions still to ask, answers to wait for, right answers so far. */
  #breather: { boss: string; toAsk: number; toAnswer: number; right: number } | undefined;
  #lastBusy = Number.NEGATIVE_INFINITY;
  /** Bosses whose next try starts with a shield. */
  readonly #shieldReady = new Set<string>();

  constructor(options: BossBreatherOptions = {}) {
    this.#deaths = Math.max(1, options.deaths ?? 3);
    this.#questions = Math.max(1, options.questions ?? 3);
    this.#shieldSeconds = Math.max(0, options.shieldSeconds ?? 10);
    this.#shieldEffect = options.shieldEffect ?? 'hollow-knight:shield';
    this.#windowMs = options.windowMs ?? 5 * 60_000;
    this.#gapMs = options.gapMs ?? 4_000;
  }

  /** For screens and tests: deaths counted against a boss. */
  deathsTo(boss: string): number {
    return this.#deathCount.get(boss) ?? 0;
  }

  /** For screens and tests: the next try at this boss starts with a shield. */
  shieldReadyFor(boss: string): boolean {
    return this.#shieldReady.has(boss);
  }

  onEvent(event: GameEvent, ctx: MechanicContext): void {
    const now = ctx.now.getTime();
    if (event.name === 'boss.started') {
      const name = bossName(event);
      this.#boss = { name, at: now };
      if (this.#shieldReady.delete(name) && this.#shieldSeconds > 0) {
        ctx.grant(this.#shieldEffect, this.#shieldSeconds);
      }
      return;
    }
    if (event.name === 'boss.ended') {
      const name =
        event.data && typeof event.data.enemy === 'string' ? event.data.enemy : this.#boss?.name;
      if (name) {
        this.#deathCount.delete(name);
        this.#shieldReady.delete(name);
      }
      this.#boss = undefined;
      return;
    }
    if (event.name !== 'player.died' || !this.#boss) return;
    if (now - this.#boss.at > this.#windowMs) return;
    const name = this.#boss.name;
    // One fall at a time: the boss has to appear again before the next death counts.
    this.#boss = undefined;
    const count = (this.#deathCount.get(name) ?? 0) + 1;
    if (count < this.#deaths || this.#breather) {
      this.#deathCount.set(name, count);
      return;
    }
    this.#deathCount.set(name, 0);
    this.#breather = { boss: name, toAsk: this.#questions, toAnswer: this.#questions, right: 0 };
    // Let the death's own question (if any) and its feedback go first.
    this.#lastBusy = now;
  }

  onTick(ctx: MechanicContext): void {
    const breather = this.#breather;
    if (!breather) return;
    const now = ctx.now.getTime();
    if (ctx.challengeActive) {
      this.#lastBusy = now;
      return;
    }
    if (now - this.#lastBusy < this.#gapMs) return;
    if (breather.toAsk <= 0) {
      // A question was put off ("Later") or dropped: end the breather with what was answered.
      this.#finish(breather);
      return;
    }
    breather.toAsk--;
    this.#lastBusy = now;
    ctx.ask(BossBreather.reason);
  }

  onAnswer(reason: string, correct: boolean, ctx: MechanicContext): void {
    const breather = this.#breather;
    if (reason !== BossBreather.reason || !breather) return;
    this.#lastBusy = ctx.now.getTime();
    breather.toAnswer--;
    if (correct) breather.right++;
    if (breather.toAnswer > 0) return;
    this.#finish(breather);
  }

  #finish(breather: { boss: string; right: number }): void {
    this.#breather = undefined;
    if (breather.right * 2 > this.#questions) this.#shieldReady.add(breather.boss);
  }
}

function bossName(event: GameEvent): string {
  const enemy = event.data?.enemy;
  return typeof enemy === 'string' && enemy.length > 0 ? enemy : 'boss';
}
