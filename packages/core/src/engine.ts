import type { Lesson, Question } from '@game-learning/content';
import type {
  AnswerMessage,
  ChallengeMessage,
  Effect,
  EffectResult,
  GameEvent,
  GameHello,
  HubToClient,
  StateMessage,
} from '@game-learning/protocol';
import {
  clearDebt,
  type Debt,
  findDebt,
  type HeldReward,
  holdDebt,
  type RedemptionRules,
  redeemAmount,
  returnToDebt,
} from './debts.ts';
import { correctAnswer, isCorrect, toView } from './grading.ts';
import { type HintStep, hintSteps } from './hints.ts';
import type { Mechanic, MechanicContext } from './mechanics.ts';
import { type AnswerStats, addAnswer, addDay, type DayStats, dayKey } from './report.ts';
import { type CardStore, QuestionScheduler } from './scheduler.ts';

/** Player progress. The hub provides a persistent implementation; tests use the in-memory one. */
export interface ProgressStore extends CardStore {
  readonly xp: number;
  readonly streak: number;
  addXp(amount: number): void;
  setStreak(streak: number): void;
  /** Counts each answer for progress reports. Optional: stores without it still work. */
  recordAnswer?(questionId: string, correct: boolean, at: Date): void;
  /** Questions answered on the given day (for the daily goal). */
  answeredOn?(at: Date): number;
  /** Adds play time (a game connected) to the given day, for the weekly summary. */
  addPlayTime?(ms: number, at: Date): void;
  /** Open debts: missed questions whose reward is held (see debts.ts). Optional. */
  debts?(): readonly Debt[];
  setDebts?(debts: Debt[]): void;
}

export interface RewardRules {
  xpForCorrect: number;
  /**
   * In-game rewards, offered only when the connected game supports the effect. `hold: false`:
   * not held after a wrong answer (a power for the moment, like a short shield, not a prize).
   */
  effects: { name: string; amount: number; hold?: boolean }[];
  /**
   * Knowledge bonus: in-game rewards grow with the answer streak (+10% per right answer in a
   * row, up to +100%) and with mastery (+ the share of questions in long-term review, up to
   * +100%). Off when absent.
   */
  knowledgeBonus?: boolean;
}

/** The knowledge bonus multiplier (1 = no bonus, at most 3). */
export function knowledgeMultiplier(streak: number, masteredShare: number): number {
  const streakBonus = Math.min(Math.max(streak, 0), 10) * 0.1;
  const masteryBonus = Math.min(Math.max(masteredShare, 0), 1);
  return 1 + streakBonus + masteryBonus;
}

export interface EngineOptions {
  pack: { id: string; title: string; language: string };
  questions: Question[];
  /** Address of the pre-made audio for a question, or undefined if there is none. */
  audioUrl?: (questionId: string) => string | undefined;
  /** The pack's lessons, used for "learn more" after a wrong answer. */
  lessons?: Lesson[];
  store: ProgressStore;
  mechanics: Mechanic[];
  rewards: RewardRules;
  clock?: () => Date;
  /** A question left unanswered this long is dropped when the next event comes (default 60 s). */
  staleChallengeMs?: number;
  /**
   * Let games that can draw questions in their own UI show them (default true). When false,
   * questions stay on the other screens (the overlay) even if the game could show them.
   */
  inGameQuestions?: boolean;
  newId?: () => string;
  /** Randomness for shuffling ordering and matching items (tests pass a fixed one). */
  random?: () => number;
  /** Seconds to answer a question; 0 = no limit. Running out counts as a wrong answer. */
  answerSeconds?: number;
  /** Questions to answer per day (0 = no daily goal). */
  dailyGoal?: number;
  /** Study breaks: play pauses every `everyMs` of play until the unlock is reached. */
  studyBreak?: StudyBreakOptions | undefined;
  /** Hints the player may ask for per question (0 = none). A hinted right answer earns half. */
  hints?: number;
  /** The pack's facts, for facts shown while loading. */
  facts?: { id: string; statement: string; lessonId: string }[];
  /**
   * Redemption, not loss (see debts.ts): a wrong answer holds the reward it would have paid; a
   * right answer to that question later pays it back × the multiplier. Off when absent. Needs a
   * store that keeps debts.
   */
  redemption?: RedemptionRules | undefined;
}

/** What a surface can show when it does not say (the first two kinds, from protocol v1.0). */
const BASIC_KINDS: ReadonlySet<string> = new Set(['multiple-choice', 'true-false']);

export interface StudyBreakOptions {
  everyMs: number;
  unlock: 'right-answers' | 'questions' | 'minutes';
  /** How many right answers / questions / minutes. */
  amount: number;
  skippable: boolean;
}

/** What the engine wants the hub to send. The engine itself does no IO. */
export type Outbound =
  | { to: 'clients'; message: HubToClient }
  | { to: 'game'; integrationId: string; message: Effect };

interface ConnectedGame {
  hello: GameHello;
  effects: Set<string>;
  /** In actual play, not at a menu (always true for games that do not report it). */
  playing: boolean;
}

interface ActiveChallenge {
  message: ChallengeMessage;
  question: Question;
  integrationId: string | undefined;
  askedAt: number;
  /** Hints this question can still give, and the ones already given. */
  hints: HintStep[];
  hintsUsed: number;
  /** The question's open debt when it was asked: its offer pays the held reward back. */
  debt?: Debt;
}

/** The options that can change while the engine runs (settings applied without a restart). */
export type LiveEngineOptions = Pick<
  EngineOptions,
  | 'mechanics'
  | 'rewards'
  | 'answerSeconds'
  | 'dailyGoal'
  | 'studyBreak'
  | 'hints'
  | 'audioUrl'
  | 'redemption'
>;

export class Engine {
  #options: EngineOptions;
  readonly #scheduler: QuestionScheduler;
  readonly #clock: () => Date;
  readonly #newId: () => string;
  readonly #games = new Map<string, ConnectedGame>();
  readonly #seenEvents: string[] = [];
  readonly #pendingEffects = new Map<
    string,
    {
      challengeId: string;
      name: string;
      amount: number;
      /** Paying back a held reward: if the game does not apply it, it is held again. */
      redeem?: { debt: Debt; held: HeldReward };
    }
  >();
  #active: ActiveChallenge | undefined;
  /** Play time since the last study break (counted on ticks while a game is connected). */
  #playMs = 0;
  #lastTick: number | undefined;
  #break:
    | { id: string; done: number; startedAt: number; lastBusy: number; integrationId?: string }
    | undefined;
  /** A lesson on screen; its question comes when the player continues. */
  #pendingLesson:
    | {
        id: string;
        question: Question;
        reason: string;
        integrationId: string | undefined;
        at: number;
      }
    | undefined;
  #lastQuestionId: string | undefined;

  constructor(options: EngineOptions) {
    this.#options = options;
    this.#scheduler = new QuestionScheduler(options.questions, options.store, {
      ...(options.random ? { random: options.random } : {}),
      debt: (questionId, now) => {
        const rules = this.#options.redemption;
        const debt = rules ? this.#debt(questionId) : undefined;
        if (!rules || !debt) return undefined;
        const since = new Date(debt.missedAt).getTime();
        return { since, ready: now.getTime() - since >= rules.minGapMs };
      },
    });
    this.#clock = options.clock ?? (() => new Date());
    this.#newId = options.newId ?? (() => crypto.randomUUID());
  }

  /**
   * Applies new settings while running: moments, rewards, hints, time limit, daily goal, study
   * breaks, voice. A question already on screen keeps the rules it was asked with. A study break
   * in progress ends if breaks were turned off.
   */
  reconfigure(changes: Partial<LiveEngineOptions>): Outbound[] {
    // Ends a running study break (with the old rules) when breaks are turned off.
    const out =
      this.#break && 'studyBreak' in changes && !changes.studyBreak ? this.#endBreak() : [];
    this.#options = { ...this.#options, ...changes };
    out.push({ to: 'clients', message: this.state() });
    return out;
  }

  /** Whether this game should get questions to show in its own UI. */
  showsChallenges(hello: GameHello): boolean {
    return (this.#options.inGameQuestions ?? true) && hello.capabilities.surface !== undefined;
  }

  /** The content pack's language (BCP 47), e.g. "ar". */
  get language(): string {
    return this.#options.pack.language;
  }

  get activeChallenge(): ChallengeMessage | undefined {
    return this.#active?.message;
  }

  state(): StateMessage {
    return {
      type: 'state',
      games: [...this.#games.values()].map((g) => ({
        integrationId: g.hello.integration.id,
        gameName: g.hello.game.name,
        effects: [...g.effects],
        showsChallenges: this.showsChallenges(g.hello),
        playing: g.playing,
        // It draws the companion only when it also gets the questions and facts to react to.
        ...(g.hello.capabilities.companion && this.showsChallenges(g.hello)
          ? { drawsCompanion: true }
          : {}),
      })),
      xp: this.#options.store.xp,
      streak: this.#options.store.streak,
      ...this.#today(),
      ...(this.#ledgerOn() ? { debts: this.#ledger().length } : {}),
      pack: {
        id: this.#options.pack.id,
        title: this.#options.pack.title,
        questions: this.#options.questions.length,
      },
    };
  }

  /** Redemption is on and the store keeps debts. */
  #ledgerOn(): boolean {
    const store = this.#options.store;
    return this.#options.redemption !== undefined && !!store.debts && !!store.setDebts;
  }

  #ledger(): readonly Debt[] {
    return this.#options.store.debts?.() ?? [];
  }

  #setLedger(debts: Debt[]) {
    this.#options.store.setDebts?.(debts);
  }

  /** The question's open debt, when redemption is on. */
  #debt(questionId: string): Debt | undefined {
    return this.#ledgerOn() ? findDebt(this.#ledger(), questionId) : undefined;
  }

  #today(): { today: { answered: number; goal: number } } | Record<string, never> {
    const goal = this.#options.dailyGoal ?? 0;
    const answered = this.#options.store.answeredOn?.(this.#clock());
    return goal > 0 && answered !== undefined ? { today: { answered, goal } } : {};
  }

  /** Messages a newly connected client needs to catch up. */
  clientConnected(): HubToClient[] {
    return this.#active ? [this.state(), this.#active.message] : [this.state()];
  }

  gameConnected(hello: GameHello): Outbound[] {
    this.#games.set(hello.integration.id, {
      hello,
      effects: new Set(hello.capabilities.effects),
      playing: !hello.capabilities.events.includes('play.started'),
    });
    return [{ to: 'clients', message: this.state() }];
  }

  gameDisconnected(integrationId: string): Outbound[] {
    this.#games.delete(integrationId);
    return [{ to: 'clients', message: this.state() }];
  }

  handleGameEvent(integrationId: string, event: GameEvent): Outbound[] {
    if (this.#seenEvents.includes(event.id)) return [];
    this.#seenEvents.push(event.id);
    if (this.#seenEvents.length > 200) this.#seenEvents.shift();

    const game = this.#games.get(integrationId);
    const out: Outbound[] = [];
    if (game && (event.name === 'play.started' || event.name === 'play.stopped')) {
      game.playing = event.name === 'play.started';
      // Screens learn it at once (the companion greets the player when a save loads).
      out.push({ to: 'clients', message: this.state() });
    }
    const now = this.#clock();
    this.#dropStale(now);
    for (const mechanic of this.#options.mechanics) {
      mechanic.onEvent(event, this.#context(now, integrationId, game, out));
    }
    return out;
  }

  #context(
    now: Date,
    integrationId: string | undefined,
    game: ConnectedGame | undefined,
    out: Outbound[],
  ): MechanicContext {
    const busy = () =>
      this.#active !== undefined || this.#pendingLesson !== undefined || this.#break !== undefined;
    return {
      now,
      challengeActive: busy(),
      gameEffects: game?.effects ?? new Set(),
      gameConnected: this.#playing(),
      ask: (reason) => {
        if (!busy()) out.push(...this.#ask(reason, integrationId, now));
      },
      teach: (reason) => {
        if (!busy()) out.push(...this.#teach(reason, integrationId, now));
      },
      showFact: (reason) => {
        if (!busy()) out.push(...this.#fact(reason));
      },
    };
  }

  /** A game is connected and in actual play (not at its title screen or a menu). */
  #playing(): boolean {
    return [...this.#games.values()].some((g) => g.playing);
  }

  /** The player ends a study break early (when allowed). */
  handleBreakSkip(breakId: string): Outbound[] {
    const options = this.#options.studyBreak;
    if (!this.#break || this.#break.id !== breakId || !options?.skippable) return [];
    return this.#endBreak();
  }

  #studyBreakTick(now: Date, integrationId: string | undefined): Outbound[] {
    const options = this.#options.studyBreak;
    const time = now.getTime();
    const delta = this.#lastTick === undefined ? 0 : Math.min(time - this.#lastTick, 30_000);
    this.#lastTick = time;
    if (delta > 0 && this.#playing()) this.#options.store.addPlayTime?.(delta, now);
    if (!options || options.everyMs <= 0) return [];

    const current = this.#break;
    if (!current) {
      if (!this.#playing()) return [];
      this.#playMs += delta;
      const busy = this.#active !== undefined || this.#pendingLesson !== undefined;
      if (this.#playMs < options.everyMs || busy) return [];
      this.#playMs = 0;
      this.#break = {
        id: this.#newId(),
        done: 0,
        startedAt: time,
        lastBusy: Number.NEGATIVE_INFINITY,
        ...(integrationId ? { integrationId } : {}),
      };
      return [this.#breakMessage('started'), ...this.#ask('study-break', integrationId, now)];
    }

    if (options.unlock === 'minutes') {
      const minutes = Math.floor((time - current.startedAt) / 60_000);
      if (minutes >= options.amount) return this.#endBreak();
      if (minutes !== current.done) {
        current.done = minutes;
        return [this.#breakMessage('progress')];
      }
    }
    // Next question a few seconds after the last one, so its feedback can be read.
    if (this.#active || this.#pendingLesson) {
      current.lastBusy = time;
      return [];
    }
    if (time - current.lastBusy < 4_000) return [];
    current.lastBusy = time;
    return this.#ask('study-break', current.integrationId, now);
  }

  /** Counts an answer toward the break's unlock; ends the break when it is reached. */
  #studyBreakAnswer(correct: boolean): Outbound[] {
    const options = this.#options.studyBreak;
    const current = this.#break;
    if (!options || !current || options.unlock === 'minutes') return [];
    if (options.unlock === 'questions' || correct) current.done++;
    current.lastBusy = this.#clock().getTime();
    return current.done >= options.amount ? this.#endBreak() : [this.#breakMessage('progress')];
  }

  #endBreak(): Outbound[] {
    const message = this.#breakMessage('ended');
    this.#break = undefined;
    this.#playMs = 0;
    return [message];
  }

  #breakMessage(state: 'started' | 'progress' | 'ended'): Outbound {
    const options = this.#options.studyBreak as StudyBreakOptions;
    return {
      to: 'clients',
      message: {
        type: 'break',
        id: this.#break?.id ?? 'break',
        state,
        language: this.#options.pack.language,
        unlock: options.unlock,
        needed: options.amount,
        done: Math.min(this.#break?.done ?? 0, options.amount),
        skippable: options.skippable,
      },
    };
  }

  /** The player finished reading a lesson: ask its question. */
  handleLessonDone(lessonId: string): Outbound[] {
    const pending = this.#pendingLesson;
    if (!pending || pending.id !== lessonId) return [];
    this.#pendingLesson = undefined;
    return this.#ask(pending.reason, pending.integrationId, this.#clock(), pending.question);
  }

  #teach(reason: string, integrationId: string | undefined, now: Date): Outbound[] {
    const question = this.#nextQuestion(now);
    const section = learnMoreFor(question, this.#options.lessons ?? []);
    if (!('learnMore' in section)) return this.#ask(reason, integrationId, now, question);
    const id = this.#newId();
    this.#pendingLesson = { id, question, reason, integrationId, at: now.getTime() };
    return [
      {
        to: 'clients',
        message: {
          type: 'lesson',
          id,
          reason,
          language: this.#options.pack.language,
          title: section.learnMore.title,
          body: section.learnMore.body,
        },
      },
    ];
  }

  /**
   * A fact for a loading screen: one the player is learning (seen, due soonest) when there are
   * some, so the waiting time works as review; otherwise any fact.
   */
  #fact(reason: string): Outbound[] {
    const facts = this.#options.facts ?? [];
    if (facts.length === 0) return [];
    const due = new Map<string, number>();
    for (const q of this.#options.questions) {
      const card = this.#options.store.getCard(q.id);
      if (!card) continue;
      const time = new Date(card.due).getTime();
      for (const f of q.factIds) due.set(f, Math.min(due.get(f) ?? time, time));
    }
    const seen = facts
      .filter((f) => due.has(f.id))
      .sort((a, b) => (due.get(a.id) ?? 0) - (due.get(b.id) ?? 0));
    const pool = seen.length > 0 ? seen.slice(0, 10) : facts;
    const random = this.#options.random ?? Math.random;
    const fact = pool[Math.floor(random() * pool.length)] ?? pool[0];
    if (!fact) return [];
    const lesson = this.#options.lessons?.find((l) => l.sourceLessonId === fact.lessonId);
    return [
      {
        to: 'clients',
        message: {
          type: 'fact',
          id: this.#newId(),
          language: this.#options.pack.language,
          text: fact.statement,
          reason,
          ...(lesson ? { source: lesson.title } : {}),
        },
      },
    ];
  }

  /** Time passes: lets time-based mechanics ask questions. The hub calls this every few seconds. */
  tick(): Outbound[] {
    const now = this.#clock();
    const out: Outbound[] = this.#timeOut(now);
    this.#dropStale(now);
    // Questions from the clock go to the first connected game, so its rewards still apply.
    const integrationId = this.#games.keys().next().value;
    const game = integrationId ? this.#games.get(integrationId) : undefined;
    for (const mechanic of this.#options.mechanics) {
      mechanic.onTick?.(this.#context(now, integrationId, game, out));
    }
    out.push(...this.#studyBreakTick(now, integrationId));
    return out;
  }

  /**
   * When a game shows the questions itself, only ask kinds it can draw (a controller cannot type).
   * Undefined = any kind (the overlay shows them all).
   */
  #questionKinds(): ReadonlySet<string> | undefined {
    const surfaces = [...this.#games.values()]
      .filter((g) => this.showsChallenges(g.hello))
      .map((g) => g.hello.capabilities.surface?.questionKinds);
    if (surfaces.length === 0) return undefined;
    return new Set(surfaces.flatMap((kinds) => kinds ?? [...BASIC_KINDS]));
  }

  /** A question nobody answered (window hidden, player away) must not block new ones forever. */
  #dropStale(now: Date) {
    // Never before a time limit runs out (that counts as a wrong answer instead).
    const staleMs = Math.max(
      this.#options.staleChallengeMs ?? 60_000,
      ((this.#options.answerSeconds ?? 0) + 5) * 1000,
    );
    if (this.#active && now.getTime() - this.#active.askedAt >= staleMs) {
      this.#active = undefined;
    }
    // A lesson nobody continued from (window hidden, player away) is dropped too.
    if (this.#pendingLesson && now.getTime() - this.#pendingLesson.at >= 2 * staleMs) {
      this.#pendingLesson = undefined;
    }
  }

  /** The player asks for a hint on the question on screen. */
  handleHintRequest(challengeId: string): Outbound[] {
    const active = this.#active;
    if (!active || active.message.id !== challengeId) return [];
    const allowed = active.message.hints ?? 0;
    const step = active.hints[active.hintsUsed];
    if (!step || active.hintsUsed >= allowed) return [];
    active.hintsUsed++;
    const given = active.hints.slice(0, active.hintsUsed);
    const removeChoices = given.flatMap((h) => ('removeChoice' in h ? [h.removeChoice] : []));
    return [
      {
        to: 'clients',
        message: {
          type: 'hint',
          challengeId,
          removeChoices,
          ...('text' in step ? { text: step.text } : {}),
          ...('text' in step && step.title ? { title: step.title } : {}),
          remaining: Math.min(allowed, active.hints.length) - active.hintsUsed,
        },
      },
    ];
  }

  handleAnswer(message: AnswerMessage): Outbound[] {
    const active = this.#active;
    if (!active || active.message.id !== message.challengeId) return [];
    return this.#resolve(active, isCorrect(active.question, message.answer), false);
  }

  /** Time ran out: counts as a wrong answer (only with a time limit). */
  #timeOut(now: Date): Outbound[] {
    const active = this.#active;
    const limit = this.#options.answerSeconds ?? 0;
    if (!active || limit <= 0) return [];
    // One second of grace for the network and the screen's own countdown.
    if (now.getTime() - active.askedAt < (limit + 1) * 1000) return [];
    return this.#resolve(active, false, true);
  }

  #resolve(active: ActiveChallenge, correct: boolean, timedOut: boolean): Outbound[] {
    this.#active = undefined;
    const { question } = active;
    const now = this.#clock();
    const hinted = active.hintsUsed > 0;
    // Right with a hint: the scheduler hears "hard" (sooner review) and the reward is halved.
    this.#scheduler.record(question.id, correct, now, hinted);
    const store = this.#options.store;
    store.recordAnswer?.(question.id, correct, now);
    store.setStreak(correct ? store.streak + 1 : 0);

    const out: Outbound[] = [];
    const rewards: { kind: 'xp' | 'effect'; name: string; amount: number }[] = [];
    const debt = active.debt;
    /** Held rewards paid back now (XP at once, effects once sent to the game). */
    const paid = new Set<string>();
    if (correct) {
      const offers = active.message.offer.map((o) =>
        hinted ? { ...o, amount: Math.max(1, Math.round(o.amount / 2)) } : o,
      );
      for (const offer of offers) {
        const held = debt?.heldReward.find((h) => h.name === offer.name);
        if (offer.kind === 'xp') {
          store.addXp(offer.amount);
          rewards.push(offer);
          if (held) paid.add(held.name);
        } else if (
          active.integrationId &&
          this.#games.get(active.integrationId)?.effects.has(offer.name)
        ) {
          const effectId = this.#newId();
          this.#pendingEffects.set(effectId, {
            challengeId: active.message.id,
            name: offer.name,
            amount: offer.amount,
            ...(debt && held ? { redeem: { debt, held } } : {}),
          });
          if (held) paid.add(held.name);
          out.push({
            to: 'game',
            integrationId: active.integrationId,
            message: {
              type: 'effect',
              id: effectId,
              name: offer.name,
              params: { amount: offer.amount },
            },
          });
        }
      }
    }
    const redemption = this.#settleDebt(active, correct, paid);

    out.unshift({
      to: 'clients',
      message: {
        type: 'feedback',
        challengeId: active.message.id,
        correct,
        correctAnswer: correctAnswer(question),
        explanation: question.explanation,
        rewards,
        ...(timedOut ? { timedOut: true } : {}),
        ...(correct ? {} : learnMoreFor(question, this.#options.lessons ?? [])),
        ...redemption,
      },
    });
    out.push({ to: 'clients', message: this.state() });
    out.push(...this.#studyBreakAnswer(correct));
    return out;
  }

  /**
   * Updates the debt ledger after an answer. Right with a debt: what was paid back is cleared
   * (anything the game could not take now stays held). Wrong: the reward this question offered
   * is held, once (a wrong answer again keeps the debt as it is). Returns the feedback fields.
   */
  #settleDebt(
    active: ActiveChallenge,
    correct: boolean,
    paid: ReadonlySet<string>,
  ):
    | { redeemed: { multiplier: number } }
    | { held: { rewards: HeldReward[]; multiplier: number } }
    | Record<string, never> {
    const { debt, question } = active;
    const rules = this.#options.redemption;
    const store = this.#options.store;
    if (!store.debts || !store.setDebts) return {};
    if (correct) {
      if (!debt || paid.size === 0) return {};
      const left = debt.heldReward.filter((h) => !paid.has(h.name));
      let ledger = clearDebt(this.#ledger(), question.id);
      if (left.length > 0) {
        ledger = returnToDebt(ledger, debt, left, rules?.maxDebts ?? Number.POSITIVE_INFINITY);
      }
      this.#setLedger(ledger);
      return { redeemed: { multiplier: active.message.redeem?.multiplier ?? 1 } };
    }
    if (!rules) return {};
    const holdable = (o: HeldReward) =>
      o.kind === 'xp' ||
      this.#options.rewards.effects.some((e) => e.name === o.name && e.hold !== false);
    const ledger = holdDebt(
      this.#ledger(),
      debt ?? {
        questionId: question.id,
        missedAt: this.#clock().toISOString(),
        heldReward: active.message.offer.filter(holdable).map((o) => ({ ...o })),
        reason: active.message.reason,
      },
      rules.maxDebts,
    );
    this.#setLedger(ledger);
    const open = findDebt(ledger, question.id);
    return open ? { held: { rewards: open.heldReward, multiplier: rules.multiplier } } : {};
  }

  handleDismiss(challengeId: string): Outbound[] {
    if (this.#active?.message.id !== challengeId) return [];
    this.#active = undefined;
    return [{ to: 'clients', message: this.state() }];
  }

  handleEffectResult(result: EffectResult): Outbound[] {
    const pending = this.#pendingEffects.get(result.effectId);
    if (!pending) return [];
    this.#pendingEffects.delete(result.effectId);
    // A paid-back reward the game did not apply: the Shade keeps holding it.
    const store = this.#options.store;
    const back = result.status !== 'applied' && pending.redeem !== undefined && !!store.setDebts;
    if (back && pending.redeem) {
      store.setDebts?.(
        returnToDebt(
          this.#ledger(),
          pending.redeem.debt,
          [pending.redeem.held],
          this.#options.redemption?.maxDebts ?? Number.POSITIVE_INFINITY,
        ),
      );
    }
    const out: Outbound[] = [
      {
        to: 'clients',
        message: {
          type: 'reward',
          challengeId: pending.challengeId,
          name: pending.name,
          amount: pending.amount,
          status: result.status,
          ...(pending.redeem ? { redeemed: true } : {}),
        },
      },
    ];
    if (back) out.push({ to: 'clients', message: this.state() });
    return out;
  }

  /** Share of questions the player knows long-term (scheduler state "review"). */
  #bonus(): number {
    const questions = this.#options.questions;
    const mastered = questions.filter((q) => {
      const card = this.#options.store.getCard(q.id);
      return card !== undefined && Number(card.state) === 2;
    }).length;
    return knowledgeMultiplier(
      this.#options.store.streak,
      questions.length ? mastered / questions.length : 0,
    );
  }

  #nextQuestion(now: Date): Question {
    const kinds = this.#questionKinds();
    return this.#scheduler.next(now, this.#lastQuestionId, (q) =>
      kinds ? kinds.has(q.type) : true,
    );
  }

  #ask(
    reason: string,
    integrationId: string | undefined,
    now: Date,
    chosen?: Question,
  ): Outbound[] {
    const question = chosen ?? this.#nextQuestion(now);
    this.#lastQuestionId = question.id;
    const game = integrationId ? this.#games.get(integrationId) : undefined;
    const { rewards } = this.#options;
    const hints =
      (this.#options.hints ?? 0) > 0
        ? hintSteps(
            question,
            this.#options.lessons ?? [],
            this.#options.pack.language,
            this.#options.random,
          )
        : [];
    const hintCount = Math.min(this.#options.hints ?? 0, hints.length);
    const offer: ChallengeMessage['offer'] = [
      { kind: 'xp', name: 'xp', amount: rewards.xpForCorrect },
      ...rewards.effects
        .filter((e) => game?.effects.has(e.name))
        .map((e) => ({
          kind: 'effect' as const,
          name: e.name,
          amount: rewards.knowledgeBonus ? Math.round(e.amount * this.#bonus()) : e.amount,
        })),
    ];
    // A question with a held reward offers it back, multiplied (what the game can take now).
    const debt = this.#debt(question.id);
    const multiplier = this.#options.redemption?.multiplier ?? 1;
    const message: ChallengeMessage = {
      type: 'challenge',
      id: this.#newId(),
      reason,
      language: this.#options.pack.language,
      view: toView(question, this.#options.random),
      ...audioField(this.#options.audioUrl?.(question.id)),
      ...((this.#options.answerSeconds ?? 0) > 0
        ? { timeLimitSeconds: this.#options.answerSeconds }
        : {}),
      ...(hintCount > 0 ? { hints: hintCount } : {}),
      offer: debt
        ? offer.map((o) => {
            const held = debt.heldReward.find((h) => h.name === o.name);
            return held ? { ...o, amount: redeemAmount(held.amount, multiplier) } : o;
          })
        : offer,
      ...(debt ? { redeem: { multiplier } } : {}),
    };
    this.#active = {
      message,
      question,
      integrationId,
      askedAt: now.getTime(),
      hints,
      hintsUsed: 0,
      ...(debt ? { debt } : {}),
    };
    return [{ to: 'clients', message }];
  }
}

export class MemoryProgressStore implements ProgressStore {
  xp = 0;
  streak = 0;
  readonly cards = new Map<string, import('ts-fsrs').CardInput>();
  readonly answers = new Map<string, AnswerStats>();
  getCard(id: string) {
    return this.cards.get(id);
  }
  setCard(id: string, card: import('ts-fsrs').Card) {
    this.cards.set(id, card);
  }
  addXp(amount: number) {
    this.xp += amount;
  }
  setStreak(streak: number) {
    this.streak = streak;
  }
  ledger: Debt[] = [];
  debts() {
    return this.ledger;
  }
  setDebts(debts: Debt[]) {
    this.ledger = debts;
  }
  recordAnswer(id: string, correct: boolean, at: Date) {
    this.answers.set(id, addAnswer(this.answers.get(id), correct, at));
    this.days = addDay(this.days, correct, at);
  }
  days: Record<string, DayStats> = {};
  answeredOn(at: Date) {
    return this.days[dayKey(at)]?.asked ?? 0;
  }
}

/** Sections that teach; hooks, activities and summaries are not good "learn more" text. */
const TEACHING_SECTIONS = new Set([
  'explain',
  'example',
  'remember',
  'picture-this',
  'did-you-know',
]);

/** Finds the lesson section that teaches one of the question's facts. */
export function learnMoreFor(
  question: Question,
  lessons: Lesson[],
): { learnMore: { title: string; body: string } } | Record<string, never> {
  const facts = new Set(question.factIds);
  const candidates = lessons.flatMap((lesson) =>
    lesson.sections
      .filter((section) => section.factIds.some((id) => facts.has(id)))
      .map((section) => ({ lesson, section })),
  );
  const best = candidates.find((c) => TEACHING_SECTIONS.has(c.section.kind)) ?? candidates[0];
  if (!best) return {};
  return {
    learnMore: {
      title: best.section.title ?? best.lesson.title,
      body: best.section.body,
    },
  };
}

function audioField(url: string | undefined): { audioUrl: string } | Record<string, never> {
  return url ? { audioUrl: url } : {};
}
