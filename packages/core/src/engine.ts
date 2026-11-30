import type { Lesson, Question } from '@game-learning/content';
import type {
  AnswerMessage,
  ChallengeMessage,
  DailyAnswerMessage,
  Effect,
  EffectResult,
  GameEvent,
  GameHello,
  HubToClient,
  StateMessage,
} from '@game-learning/protocol';
import { StandardEvents } from '@game-learning/protocol';
import type { CardInput } from 'ts-fsrs';
import { dailyProgress, pickDailyQuestion, rankForReview } from './daily.ts';
import { correctAnswer, isCorrect, toView } from './grading.ts';
import { type HintStep, hintSteps } from './hints.ts';
import type { AskOptions, Mechanic, MechanicContext } from './mechanics.ts';
import {
  CalmQueue,
  DEFAULT_PACING,
  type PacingOptions,
  QuestionBudget,
  SkipBackOff,
} from './pacing.ts';
import {
  type AnswerStats,
  addAnswer,
  addDay,
  type DayStats,
  dayKey,
  dayStreak,
  updateDay,
} from './report.ts';
import { type RewardItem, rewardsFor } from './rewards.ts';
import { type CardStore, QuestionScheduler } from './scheduler.ts';
import {
  buildWhy,
  lessonKey,
  shouldAskWhy,
  WHY_DELAY_MS,
  type WhyOptions,
  type WhyStep,
  whyBonus,
} from './why.ts';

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
  /** Counts answers given with "I'm sure", for "when you are sure, you are right N%". */
  recordSure?(correct: boolean): void;
  /** Adds play time (a game connected) to the given day, for the weekly summary. */
  addPlayTime?(ms: number, at: Date): void;
  /** The last answer to this question was wrong (any session). Used for the bench review. */
  missedLastTime?(questionId: string): boolean;
  /** "Practise this area" facts still waiting, kept across restarts (optional). */
  readonly practice?: readonly string[];
  /** Saves the facts still waiting in "practise this area" (empty = not practising). */
  setPractice?(factIds: readonly string[]): void;
  /** Every recorded day (question of the day and streak). Stores without it: no daily review. */
  days?(): Record<string, DayStats>;
  /** Changes the record of the day `at` falls on. */
  updateDay?(at: Date, change: (today: DayStats) => DayStats): void;
}

/** The question of the day and the short review that keeps a streak (the streak shield). */
export interface DailyOptions {
  /** XP for a right question of the day (follow-up questions earn the usual XP). */
  xp: number;
  /** Questions in a review day: the question of the day + follow-ups (at least 1). */
  reviewSize: number;
  /** A review day keeps the streak on a day without play. */
  shields: boolean;
}

export interface RewardRules {
  xpForCorrect: number;
  /** In-game rewards, offered only when the connected game supports the effect. */
  effects: RewardItem[];
  /**
   * Rewards that fit the moment, by the question's reason (e.g. "player.died"): each list
   * replaces `effects` for that reason. See momentRewardTable() in rewards.ts.
   */
  moments?: Record<string, RewardItem[]>;
  /** Added to the reward every `every` right answers in a row (e.g. Lifeblood for a streak). */
  streak?: { every: number; effects: RewardItem[] };
  /**
   * Knowledge bonus: in-game rewards grow with the answer streak (+10% per right answer in a
   * row, up to +100%) and with mastery (+ the share of questions in long-term review, up to
   * +100%). Off when absent.
   */
  knowledgeBonus?: boolean;
  /**
   * Streak bonus (issue #18): when a right answer makes the streak a multiple of this (3: the 3rd,
   * 6th, 9th… right answer in a row), its in-game rewards are multiplied by `streakMultiplier`.
   * The offer already shows the bigger amount. Off when absent or 0.
   */
  streakBonusEvery?: number;
  /** How much the streak bonus multiplies (default 2). */
  streakMultiplier?: number;
}

/** The streak bonus multiplier for an answer that would make the streak `streakAfter`. */
export function streakMultiplier(streakAfter: number, rules: RewardRules): number {
  const every = rules.streakBonusEvery ?? 0;
  if (every <= 0 || streakAfter <= 0 || streakAfter % every !== 0) return 1;
  return rules.streakMultiplier ?? 2;
}

/** The knowledge bonus multiplier (1 = no bonus, at most 3). */
export function knowledgeMultiplier(streak: number, masteredShare: number): number {
  const streakBonus = Math.min(Math.max(streak, 0), 10) * 0.1;
  const masteryBonus = Math.min(Math.max(masteredShare, 0), 1);
  return 1 + streakBonus + masteryBonus;
}

/** Bonuses the companion may give (live voice): at most `max` in `perMinutes` minutes. */
export interface CompanionBonusLimit {
  max: number;
  perMinutes: number;
}

export interface EngineOptions {
  pack: { id: string; title: string; language: string };
  /** The companion may give bonuses (live voice, give_bonus); absent: never. */
  companionBonus?: CompanionBonusLimit;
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
  /**
   * Quiet hours (local time, whole hours 0-24): no questions, lessons, facts or study breaks
   * from `from` until `to`. May wrap past midnight (21 → 7). Equal hours: no quiet time.
   */
  quietHours?: { from: number; to: number } | undefined;
  /**
   * "Tomorrow's test": only questions of this lesson (by their facts' lesson), until it is
   * cleared. Unknown or empty lesson: every question.
   */
  focusLesson?: string | undefined;
  /**
   * Exam countdown: the exam's day ("2026-12-10", local). In the last EXAM_DAYS days before it
   * every question gets its turn (see QuestionScheduler.next's `cover`). Empty: off.
   */
  examDate?: string | undefined;
  /** Study breaks: play pauses every `everyMs` of play until the unlock is reached. */
  studyBreak?: StudyBreakOptions | undefined;
  /** Hints the player may ask for per question (0 = none). A hinted right answer earns half. */
  hints?: number;
  /** "Why?" after a right answer: how often, and the bonus. Off when absent. */
  why?: WhyOptions | undefined;
  /** The pack's facts, for facts shown while loading. */
  facts?: { id: string; statement: string; lessonId: string }[];
  /** After a wrong answer, send the question's memory tip when it has one (default true). */
  memoryTips?: boolean;
  /** Question of the day and streak shields (off when absent). */
  daily?: DailyOptions | undefined;
  /**
   * When questions may appear: calm moments, an hourly budget, backing off after "Later"
   * (pacing.ts). Missing fields keep the old behaviour (no budget, no back-off).
   */
  pacing?: Partial<PacingOptions>;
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
  /** Only to the screen whose message this answers (the daily review). */
  | { to: 'reply'; message: HubToClient }
  | { to: 'game'; integrationId: string; message: Effect };

interface ConnectedGame {
  hello: GameHello;
  effects: Set<string>;
  /** In actual play, not at a menu (always true for games that do not report it). */
  playing: boolean;
  /** It reports calm moments ("player.calm" in its hello). */
  reportsCalm: boolean;
  /** The player can take a question (last "player.calm"/"player.busy"; true until told). */
  calm: boolean;
}

/** A question that waits for a calm moment. */
interface WaitingAsk {
  reason: string;
  integrationId: string | undefined;
  teach: boolean;
}

interface ActiveChallenge {
  message: ChallengeMessage;
  question: Question;
  integrationId: string | undefined;
  askedAt: number;
  /** Hints this question can still give, and the ones already given. */
  hints: HintStep[];
  hintsUsed: number;
  /** The in-game rewards offered (what `message.offer` shows, with each effect's details). */
  rewards: RewardItem[];
  /** Set on a "why" step: the question it follows, and its card before that answer. */
  followUp?: WhyFollowUp;
  /** This question's own time limit (e.g. a race defend question), over answerSeconds. */
  timeLimitSeconds?: number;
}

/** A "why" step after a right answer. */
interface WhyFollowUp {
  question: Question;
  step: WhyStep;
  integrationId: string | undefined;
  /** The card before the right answer (to grade that review again as "easy"). */
  cardBefore: CardInput | undefined;
  answeredAt: Date;
  /** The bonus for a right "why". */
  offer: ChallengeMessage['offer'];
  /** When to ask it (after the answer's feedback had time to be read). */
  readyAt: number;
}

/** A question asked on request (not by a game moment), e.g. a Study race defend question. */
export interface AskNowOptions {
  /** Seconds to answer this question (over the answerSeconds setting). */
  timeLimitSeconds?: number;
  /** Question kinds to pick from (default: any the screens can show). */
  kinds?: string[];
  /** Offer only XP, no in-game reward. */
  xpOnly?: boolean;
  /** Replace a question or lesson already on screen (default: ask nothing while busy). */
  force?: boolean;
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
  | 'quietHours'
  | 'memoryTips'
  | 'focusLesson'
  | 'examDate'
  | 'why'
  | 'daily'
  | 'pacing'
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
    { challengeId: string; name: string; amount: number; line?: string }
  >();
  #active: ActiveChallenge | undefined;
  /**
   * The question missed (or put off) at the last death, for a second chance when the player
   * gets back what they lost ("player.recovered": Hollow Knight's Shade).
   */
  #missedAtDeath: Question | undefined;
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
  /** "Practise this area": facts still to ask about first (each leaves once asked). */
  #practice: Set<string> | undefined;
  /** A "why" step waiting for the answer's feedback to be read. */
  #pendingWhy: WhyFollowUp | undefined;
  /** The last right answer had a "why" (never twice in a row). */
  #lastHadWhy = false;
  readonly #lessonOf: (q: Question) => string;
  /** Daily review questions sent and not answered yet, by id (a few at most). */
  readonly #dailyAsked = new Map<string, { question: Question; step: number; day: string }>();
  readonly #calmQueue = new CalmQueue<WaitingAsk>();
  readonly #budget = new QuestionBudget();
  readonly #backOff = new SkipBackOff();

  constructor(options: EngineOptions) {
    this.#options = options;
    this.#scheduler = new QuestionScheduler(options.questions, options.store, {
      ...(options.random ? { random: options.random } : {}),
    });
    this.#clock = options.clock ?? (() => new Date());
    this.#newId = options.newId ?? (() => crypto.randomUUID());
    // "Practise this area" continues after a restart (facts the pack no longer has are dropped).
    const saved = options.store.practice ?? [];
    if (saved.length > 0) this.#setPractice(saved);
    this.#lessonOf = lessonKey(options.facts);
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
    if (!this.#pacing().backOffOnSkip) this.#backOff.reset();
    out.push({ to: 'clients', message: this.state() });
    return out;
  }

  /** Whether this game should get questions to show in its own UI. */
  showsChallenges(hello: GameHello): boolean {
    const surface = hello.capabilities.surface;
    if (!(this.#options.inGameQuestions ?? true) || surface === undefined) return false;
    // A game whose font cannot draw the pack's language (Terraria and Arabic) leaves questions
    // to the app's screens.
    const language = this.#options.pack.language.toLowerCase().split('-')[0] ?? '';
    return !surface.languages || surface.languages.some((l) => l.toLowerCase() === language);
  }

  /**
   * Whether this game draws the companion: it says it can, and it gets the questions to react
   * to. A game whose font cannot draw the pack's language (Terraria and Arabic) still draws it:
   * it gets the questions only for the companion's moods, and the card stays on the app's screen.
   */
  drawsCompanion(hello: GameHello): boolean {
    if (!hello.capabilities.companion) return false;
    if (this.showsChallenges(hello)) return true;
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
        ...(this.drawsCompanion(g.hello) ? { drawsCompanion: true } : {}),
      })),
      xp: this.#options.store.xp,
      streak: this.#options.store.streak,
      ...this.#today(),
      ...this.#dailyState(),
      pack: {
        id: this.#options.pack.id,
        title: this.#options.pack.title,
        questions: this.#options.questions.length,
      },
    };
  }

  #today(): { today: { answered: number; goal: number } } | Record<string, never> {
    const goal = this.#options.dailyGoal ?? 0;
    const answered = this.#options.store.answeredOn?.(this.#clock());
    return goal > 0 && answered !== undefined ? { today: { answered, goal } } : {};
  }

  /** The daily review is on and the store can keep it. */
  #dailyOn(): DailyOptions | undefined {
    const store = this.#options.store;
    return this.#options.daily && store.days && store.updateDay ? this.#options.daily : undefined;
  }

  #dailyState(): { daily: NonNullable<StateMessage['daily']> } | Record<string, never> {
    const options = this.#dailyOn();
    if (!options) return {};
    const now = this.#clock();
    const day = dayKey(now);
    const days = this.#options.store.days?.() ?? {};
    const goal = this.#options.dailyGoal ?? 0;
    const reviewSize = Math.max(1, options.reviewSize);
    return {
      daily: {
        day,
        ...dailyProgress(days[day], reviewSize),
        xp: options.xp,
        shields: options.shields,
        dayStreak: dayStreak(days, goal, now, options.shields ? reviewSize : 0),
      },
    };
  }

  /**
   * A screen asks for the question of the day, then for the next review questions. The
   * question of the day is picked once per day (most at risk of being forgotten) and kept, so
   * every screen and every restart shows the same one.
   */
  handleDailyAsk(): Outbound[] {
    const options = this.#dailyOn();
    const store = this.#options.store;
    if (!options || !store.days || !store.updateDay) {
      return [{ to: 'reply', message: this.state() }];
    }
    const now = this.#clock();
    const day = dayKey(now);
    const today = store.days()[day];
    const reviewSize = Math.max(1, options.reviewSize);
    const done = today?.review ?? [];
    let questionId: string | undefined;
    let step = 0;
    if (today?.qotdCorrect === undefined) {
      const kept = today?.qotd;
      questionId =
        kept && this.#options.questions.some((q) => q.id === kept)
          ? kept
          : pickDailyQuestion(this.#dailyInput(day, done));
      if (questionId && questionId !== kept) {
        const picked = questionId;
        store.updateDay(now, (d) => ({ ...d, qotd: picked }));
      }
    } else if (done.length < reviewSize) {
      step = done.length;
      questionId = rankForReview(this.#dailyInput(day, [...done, today.qotd ?? '']))[0];
    }
    const question = this.#options.questions.find((q) => q.id === questionId);
    if (!question) return [{ to: 'reply', message: this.state() }];
    // Asked again (another screen, a reload): the older copy can no longer be answered.
    for (const [id, asked] of this.#dailyAsked) {
      if (asked.question.id === question.id) this.#dailyAsked.delete(id);
    }
    const id = this.#newId();
    this.#dailyAsked.set(id, { question, step, day });
    if (this.#dailyAsked.size > 20) {
      const oldest = this.#dailyAsked.keys().next().value;
      if (oldest) this.#dailyAsked.delete(oldest);
    }
    return [
      {
        to: 'reply',
        message: {
          type: 'daily.question',
          id,
          step,
          steps: reviewSize,
          language: this.#options.pack.language,
          view: toView(question, this.#options.random),
          ...audioField(this.#options.audioUrl?.(question.id)),
          xp: step === 0 ? options.xp : this.#options.rewards.xpForCorrect,
        },
      },
    ];
  }

  #dailyInput(day: string, exclude: string[]) {
    return {
      questions: this.#options.questions,
      getCard: (id: string) => this.#options.store.getCard(id),
      day,
      seed: this.#options.pack.id,
      exclude: new Set(exclude),
    };
  }

  /**
   * An answer to a daily review question. It counts like any answer (spaced repetition, the
   * daily goal) and toward today's review. Rewards are XP only: no game needs to be running,
   * and the screens never show a game reward that did not happen.
   */
  handleDailyAnswer(message: DailyAnswerMessage): Outbound[] {
    const asked = this.#dailyAsked.get(message.id);
    const options = this.#dailyOn();
    const store = this.#options.store;
    if (!asked || !options || !store.updateDay || !store.days) return [];
    this.#dailyAsked.delete(message.id);
    const now = this.#clock();
    const day = dayKey(now);
    const today = store.days()[day];
    // Already counted today (answered on another screen): nothing more to give.
    if (today?.review?.includes(asked.question.id)) {
      return [{ to: 'reply', message: this.state() }];
    }
    const correct = isCorrect(asked.question, message.answer);
    this.#scheduler.record(asked.question.id, correct, now);
    store.recordAnswer?.(asked.question.id, correct, now);
    // After midnight, an open question of yesterday counts as a review question of today.
    const isQotd = day === asked.day && asked.step === 0 && today?.qotdCorrect === undefined;
    store.updateDay(now, (d) => ({
      ...d,
      ...(isQotd ? { qotd: asked.question.id, qotdCorrect: correct } : {}),
      review: [...(d.review ?? []), asked.question.id],
    }));
    const xp = correct ? (isQotd ? options.xp : this.#options.rewards.xpForCorrect) : 0;
    if (xp > 0) store.addXp(xp);
    const after = dailyProgress(store.days()[day], Math.max(1, options.reviewSize));
    return [
      {
        to: 'reply',
        message: {
          type: 'daily.feedback',
          id: message.id,
          step: asked.step,
          correct,
          correctAnswer: correctAnswer(asked.question),
          explanation: asked.question.explanation,
          rewards: xp > 0 ? [{ kind: 'xp', name: 'xp', amount: xp }] : [],
          done: after.done,
          needed: after.needed,
          ...(correct ? {} : learnMoreFor(asked.question, this.#options.lessons ?? [])),
        },
      },
      { to: 'clients', message: this.state() },
    ];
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
      reportsCalm: hello.capabilities.events.includes('player.calm'),
      calm: true,
    });
    return [{ to: 'clients', message: this.state() }];
  }

  gameDisconnected(integrationId: string): Outbound[] {
    this.#games.delete(integrationId);
    if (this.#calmQueue.waiting?.integrationId === integrationId) this.#calmQueue.clear();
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
    if (game && (event.name === 'player.calm' || event.name === 'player.busy')) {
      game.calm = event.name === 'player.calm';
    }
    const now = this.#clock();
    this.#dropStale(now);
    for (const mechanic of this.#options.mechanics) {
      mechanic.onEvent(event, this.#context(now, integrationId, game, out));
    }
    out.push(...this.#releaseWaiting(now));
    return out;
  }

  #pacing(): PacingOptions {
    return { ...DEFAULT_PACING, ...this.#options.pacing };
  }

  /** The player can take an interrupting question in this game now. */
  #calm(integrationId: string | undefined): boolean {
    const game = integrationId ? this.#games.get(integrationId) : undefined;
    if (!game?.reportsCalm || !this.#pacing().waitForCalm) return true;
    return game.calm;
  }

  /** A question, lesson or break is on screen. */
  /** Something is open or waiting, or it is quiet time: no new question, lesson or fact. */
  #busy(): boolean {
    return (
      this.#active !== undefined ||
      this.#pendingLesson !== undefined ||
      this.#pendingWhy !== undefined ||
      this.#break !== undefined ||
      this.quiet(this.#clock())
    );
  }

  /** Asks or teaches now, when the hourly budget allows it. */
  #askNow(wait: WaitingAsk, now: Date): Outbound[] {
    const perHour = this.#pacing().maxQuestionsPerHour;
    if (!this.#budget.allows(wait.reason, now.getTime(), perHour)) return [];
    this.#budget.record(wait.reason, now.getTime());
    return wait.teach
      ? this.#teach(wait.reason, wait.integrationId, now)
      : this.#ask(wait.reason, wait.integrationId, now);
  }

  /** A mechanic wants a question: now, or at the next calm moment when it interrupts. */
  #request(wait: WaitingAsk, options: AskOptions | undefined, now: Date): Outbound[] {
    if (this.#busy()) return [];
    if (options?.interrupts && !this.#calm(wait.integrationId)) {
      this.#calmQueue.request(wait, now.getTime());
      return [];
    }
    return this.#askNow(wait, now);
  }

  /** The waiting question comes when the player is calm, or is dropped after the longest wait. */
  #releaseWaiting(now: Date): Outbound[] {
    const waiting = this.#calmQueue.waiting;
    if (!waiting) return [];
    // Back at a menu: the moment has passed.
    if (!this.#playing()) {
      this.#calmQueue.clear();
      return [];
    }
    const decision = this.#calmQueue.poll(
      now.getTime(),
      this.#calm(waiting.integrationId),
      !this.#busy(),
      this.#pacing(),
    );
    return decision.kind === 'ask' ? this.#askNow(decision.item, now) : [];
  }

  #context(
    now: Date,
    integrationId: string | undefined,
    game: ConnectedGame | undefined,
    out: Outbound[],
  ): MechanicContext {
    return {
      now,
      challengeActive: this.#busy(),
      gameEffects: game?.effects ?? new Set(),
      gameConnected: this.#playing(),
      calm: this.#calm(integrationId),
      cooldownScale: this.#pacing().backOffOnSkip ? this.#backOff.scale(now.getTime()) : 1,
      ask: (reason, options) => {
        out.push(...this.#request({ reason, integrationId, teach: false }, options, now));
      },
      teach: (reason, options) => {
        out.push(...this.#request({ reason, integrationId, teach: true }, options, now));
      },
      showFact: (reason) => {
        if (!this.#busy()) out.push(...this.#fact(reason));
      },
      askMissed: (reason) => {
        const missed = this.#missedAtDeath;
        if (this.#busy() || !missed) return false;
        this.#missedAtDeath = undefined;
        out.push(...this.#ask(reason, integrationId, now, missed));
        return true;
      },
      grant: (name, amount) => {
        if (!integrationId || !game?.effects.has(name)) return false;
        const effectId = this.#newId();
        this.#pendingEffects.set(effectId, { challengeId: `grant-${effectId}`, name, amount });
        out.push({
          to: 'game',
          integrationId,
          message: { type: 'effect', id: effectId, name, params: { amount } },
        });
        return true;
      },
    };
  }

  /** A game is connected and in actual play (not at its title screen or a menu). */
  #playing(): boolean {
    return [...this.#games.values()].some((g) => g.playing);
  }

  /**
   * The player asked for a question or a lesson now (by voice: "quiz me", "teach me
   * something"). Nothing happens while something is already open. `prompt` asks that question
   * again (found by its words), e.g. one the player got wrong before.
   */
  /** When the companion gave its last bonuses (ms), for the limit. */
  #bonusTimes: number[] = [];

  /**
   * Live voice: the companion gives a bonus for effort. The engine decides what: the usual
   * in-game rewards the game in play supports, half of them (small) or all (big). Not while a
   * question is open (no bonus for an answer before it is graded), and only a few per window.
   */
  handleCompanionBonus(size: 'small' | 'big'): Outbound[] {
    const limit = this.#options.companionBonus;
    if (!limit || limit.max <= 0 || this.#active) return [];
    const now = this.#clock().getTime();
    this.#bonusTimes = this.#bonusTimes.filter((t) => now - t < limit.perMinutes * 60_000);
    if (this.#bonusTimes.length >= limit.max) return [];
    const [integrationId, game] =
      [...this.#games.entries()].find(([, g]) => g.playing) ?? [...this.#games.entries()][0] ?? [];
    if (!integrationId || !game) return [];
    const effects = this.#options.rewards.effects.filter((e) => game.effects.has(e.name));
    if (effects.length === 0) return [];
    this.#bonusTimes.push(now);
    const bonusId = this.#newId();
    const factor = size === 'big' ? 1 : 0.5;
    return effects.map((e) => {
      const amount = Math.max(1, Math.round(e.amount * factor));
      const effectId = this.#newId();
      this.#pendingEffects.set(effectId, { challengeId: bonusId, name: e.name, amount });
      return {
        to: 'game' as const,
        integrationId,
        message: { type: 'effect' as const, id: effectId, name: e.name, params: { amount } },
      };
    });
  }

  handleRequest(what: 'question' | 'lesson', prompt?: string): Outbound[] {
    const now = this.#clock();
    this.#dropStale(now);
    // The game in play shows it (if it draws questions); otherwise the screens do.
    const [integrationId, game] =
      [...this.#games.entries()].find(([, g]) => g.playing) ?? [...this.#games.entries()][0] ?? [];
    const out: Outbound[] = [];
    const ctx = this.#context(now, integrationId, game, out);
    const again = prompt ? this.#questionByPrompt(prompt) : undefined;
    if (what === 'question' && again) {
      if (!ctx.challengeActive) out.push(...this.#ask('player.retry', integrationId, now, again));
    } else if (what === 'lesson') ctx.teach('player.asked');
    else ctx.ask('player.asked');
    return out;
  }

  #questionByPrompt(prompt: string): Question | undefined {
    const words = (text: string) =>
      text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
    const wanted = words(prompt);
    return this.#options.questions.find((q) => words(q.prompt) === wanted);
  }

  /** The player ends a study break early (when allowed). */
  handleBreakSkip(breakId: string): Outbound[] {
    const options = this.#options.studyBreak;
    if (!this.#break || this.#break.id !== breakId || !options?.skippable) return [];
    return this.#endBreak();
  }

  /** Inside the quiet hours (see EngineOptions.quietHours). */
  quiet(now: Date = this.#clock()): boolean {
    return inQuietHours(now, this.#options.quietHours);
  }

  #studyBreakTick(now: Date, integrationId: string | undefined): Outbound[] {
    if (this.quiet(now) && !this.#break) return [];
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
      const busy =
        this.#active !== undefined ||
        this.#pendingLesson !== undefined ||
        this.#pendingWhy !== undefined;
      // A break does not start in the middle of a fight (games that report calm moments).
      if (this.#playMs < options.everyMs || busy || !this.#calm(integrationId)) return [];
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
    const all = this.#options.facts ?? [];
    // Focus on one lesson (tomorrow's test): loading screens show that lesson's facts too.
    const focus = this.#options.focusLesson;
    const inFocus = focus ? all.filter((f) => f.lessonId === focus) : [];
    const facts = inFocus.length > 0 ? inFocus : all;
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
    out.push(...this.#askWhy(now));
    // Questions from the clock go to the first connected game, so its rewards still apply.
    const integrationId = this.#games.keys().next().value;
    const game = integrationId ? this.#games.get(integrationId) : undefined;
    for (const mechanic of this.#options.mechanics) {
      mechanic.onTick?.(this.#context(now, integrationId, game, out));
    }
    out.push(...this.#studyBreakTick(now, integrationId));
    out.push(...this.#releaseWaiting(now));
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
    // A "why" nobody got to (the player left) is dropped too.
    if (this.#pendingWhy && now.getTime() - this.#pendingWhy.readyAt >= staleMs) {
      this.#pendingWhy = undefined;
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

  /** A question, a lesson or a study break is on screen. */
  get busy(): boolean {
    return (
      this.#active !== undefined || this.#pendingLesson !== undefined || this.#break !== undefined
    );
  }

  /**
   * Asks a question now, through the normal flow (FSRS, feedback, time-out, rewards). Used by
   * the Study race (defend questions, race questions). Returns nothing while busy, unless `force`.
   */
  askNow(reason: string, options: AskNowOptions = {}): Outbound[] {
    if (this.busy && !options.force) return [];
    if (options.force) {
      this.#pendingLesson = undefined;
      this.#active = undefined;
    }
    const now = this.#clock();
    const integrationId = this.#games.keys().next().value;
    const kinds = options.kinds ? new Set(options.kinds) : undefined;
    const screens = this.#questionKinds();
    const fits = (q: Question) =>
      (!kinds || kinds.has(q.type)) && (!screens || screens.has(q.type));
    // The pack may have none of the wanted kinds: then any question the screens can show.
    const anyFits = this.#options.questions.some(fits);
    const question = this.#scheduler.next(now, this.#lastQuestionId, (q) =>
      anyFits ? fits(q) : !screens || screens.has(q.type),
    );
    const out = this.#ask(reason, integrationId, now, question, options.xpOnly);
    if (this.#active && options.timeLimitSeconds) {
      this.#active.timeLimitSeconds = options.timeLimitSeconds;
      this.#active.message.timeLimitSeconds = options.timeLimitSeconds;
    }
    return out;
  }

  /** Adds XP outside a question (e.g. a race boost the game cannot apply). */
  addXp(amount: number): Outbound[] {
    this.#options.store.addXp(amount);
    return [{ to: 'clients', message: this.state() }];
  }

  handleAnswer(message: AnswerMessage): Outbound[] {
    const active = this.#active;
    if (!active || active.message.id !== message.challengeId) return [];
    const correct = isCorrect(active.question, message.answer);
    return active.followUp
      ? this.#resolveWhy(active, active.followUp, correct, false)
      : this.#resolve(active, correct, false, message.sure === true);
  }

  /** The "why" step, once the answer's feedback had time to be read. */
  #askWhy(now: Date): Outbound[] {
    const why = this.#pendingWhy;
    if (!why || now.getTime() < why.readyAt || this.#active || this.#pendingLesson) return [];
    this.#pendingWhy = undefined;
    const { step, question } = why;
    const message: ChallengeMessage = {
      type: 'challenge',
      id: this.#newId(),
      reason: 'why',
      followUp: 'why',
      language: this.#options.pack.language,
      view: { kind: 'multiple-choice', prompt: step.prompt, choices: step.choices },
      ...((this.#options.answerSeconds ?? 0) > 0
        ? { timeLimitSeconds: this.#options.answerSeconds }
        : {}),
      offer: why.offer,
    };
    this.#active = {
      message,
      // Graded like a multiple-choice question whose explanation is the real reason.
      question: {
        id: question.id,
        type: 'multiple-choice',
        factIds: question.factIds,
        prompt: step.prompt,
        choices: step.choices,
        answerIndex: step.answerIndex,
        explanation: step.reason,
        difficulty: question.difficulty,
      },
      integrationId: why.integrationId,
      askedAt: now.getTime(),
      hints: [],
      hintsUsed: 0,
      // The bonus for a right "why": the offer's effects, each with the default parameter.
      rewards: why.offer
        .filter((o) => o.kind === 'effect')
        .map((o) => ({ name: o.name, amount: o.amount })),
      followUp: why,
    };
    return [{ to: 'clients', message }];
  }

  /**
   * The answer to a "why" step. Right: the bonus, and the question's review counts as "easy".
   * Wrong: nothing is taken away (the question itself was answered right); the reason is shown.
   * It does not count as another answer for the streak, the daily goal or reports.
   */
  #resolveWhy(
    active: ActiveChallenge,
    why: WhyFollowUp,
    correct: boolean,
    timedOut: boolean,
  ): Outbound[] {
    this.#active = undefined;
    if (correct) this.#scheduler.regradeEasy(why.question.id, why.cardBefore, why.answeredAt);
    const out: Outbound[] = [];
    const rewards = correct ? this.#grant(active, 1, out) : [];
    out.unshift({
      to: 'clients',
      message: {
        type: 'feedback',
        challengeId: active.message.id,
        correct,
        correctAnswer: correctAnswer(active.question),
        explanation: why.step.reason,
        rewards,
        ...(timedOut ? { timedOut: true } : {}),
        ...(correct ? {} : learnMoreFor(why.question, this.#options.lessons ?? [])),
      },
    });
    out.push({ to: 'clients', message: this.state() });
    return out;
  }

  /**
   * Gives XP now and asks the game for the effects it supports (confirmed later). `factor`: a hint
   * halves the rewards, "I'm sure" doubles them (counts that must stay small do not double).
   */
  #grant(
    active: ActiveChallenge,
    factor: number,
    out: Outbound[],
  ): { kind: 'xp' | 'effect'; name: string; amount: number }[] {
    const scale = (amount: number) =>
      factor === 1 ? amount : Math.max(1, Math.round(amount * factor));
    const rewards: { kind: 'xp' | 'effect'; name: string; amount: number }[] = [];
    const xp = active.message.offer.find((o) => o.kind === 'xp');
    if (xp) {
      const reward = { ...xp, amount: scale(xp.amount) };
      this.#options.store.addXp(reward.amount);
      rewards.push(reward);
    }
    const game = active.integrationId ? this.#games.get(active.integrationId) : undefined;
    for (const item of active.rewards) {
      if (!active.integrationId || !game?.effects.has(item.name)) continue;
      const amount = item.fixed && factor > 1 ? item.amount : scale(item.amount);
      const effectId = this.#newId();
      this.#pendingEffects.set(effectId, {
        challengeId: active.message.id,
        name: item.name,
        amount,
        ...(item.line ? { line: item.line } : {}),
      });
      out.push({
        to: 'game',
        integrationId: active.integrationId,
        message: {
          type: 'effect',
          id: effectId,
          name: item.name,
          params: { [item.param ?? 'amount']: amount },
        },
      });
    }
    return rewards;
  }

  /** Time ran out: counts as a wrong answer (only with a time limit). */
  #timeOut(now: Date): Outbound[] {
    const active = this.#active;
    const limit = active?.timeLimitSeconds ?? this.#options.answerSeconds ?? 0;
    if (!active || limit <= 0) return [];
    // One second of grace for the network and the screen's own countdown.
    if (now.getTime() - active.askedAt < (limit + 1) * 1000) return [];
    return active.followUp
      ? this.#resolveWhy(active, active.followUp, false, true)
      : this.#resolve(active, false, true);
  }

  #resolve(active: ActiveChallenge, correct: boolean, timedOut: boolean, sure = false): Outbound[] {
    this.#active = undefined;
    const { question } = active;
    if (active.message.reason === StandardEvents.playerDied) {
      this.#missedAtDeath = correct ? undefined : question;
    }
    const now = this.#clock();
    const hinted = active.hintsUsed > 0;
    const cardBefore = this.#options.store.getCard(question.id);
    // Right with a hint: the scheduler hears "hard" (sooner review) and the reward is halved.
    this.#scheduler.record(question.id, correct, now, hinted);
    if (this.#practice && question.factIds.some((id) => this.#practice?.has(id))) {
      const left = [...this.#practice].filter((id) => !question.factIds.includes(id));
      this.#setPractice(left);
    }
    const store = this.#options.store;
    store.recordAnswer?.(question.id, correct, now);
    store.setStreak(correct ? store.streak + 1 : 0);
    if (sure) store.recordSure?.(correct);

    const out: Outbound[] = [];
    // A hint halves the reward; "I'm sure" (without a hint) doubles it.
    const factor = hinted ? 0.5 : sure ? 2 : 1;
    const rewards = correct ? this.#grant(active, factor, out) : [];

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
        ...(sure ? { sure: true } : {}),
        ...(correct ? {} : learnMoreFor(question, this.#options.lessons ?? [])),
        ...(!correct && question.tip && this.#options.memoryTips !== false
          ? { tip: question.tip }
          : {}),
      },
    });
    out.push({ to: 'clients', message: this.state() });
    out.push(...this.#studyBreakAnswer(correct));
    this.#planWhy(active, { correct, hinted, timedOut, cardBefore, at: now });
    const game = active.integrationId ? this.#games.get(active.integrationId) : undefined;
    const ctx = this.#context(now, active.integrationId, game, out);
    for (const mechanic of this.#options.mechanics) {
      mechanic.onAnswer?.(active.message.reason, correct, ctx);
    }
    return out;
  }

  /** After a right answer, sometimes a "why" step (asked on a later tick). */
  #planWhy(
    active: ActiveChallenge,
    answer: {
      correct: boolean;
      hinted: boolean;
      timedOut: boolean;
      cardBefore: CardInput | undefined;
      at: Date;
    },
  ) {
    const options = this.#options.why;
    if (!answer.correct || !options) return;
    const kinds = this.#questionKinds();
    const random = this.#options.random ?? Math.random;
    const ask =
      (!kinds || kinds.has('multiple-choice')) &&
      shouldAskWhy(
        { ...answer, lastHadWhy: this.#lastHadWhy, inBreak: this.#break !== undefined },
        options.chance,
        random,
      );
    const step = ask
      ? buildWhy(
          active.question,
          this.#options.questions,
          this.#lessonOf,
          this.#options.pack.language,
          random,
        )
      : undefined;
    this.#lastHadWhy = step !== undefined;
    if (!step) return;
    this.#pendingWhy = {
      question: active.question,
      step,
      integrationId: active.integrationId,
      cardBefore: answer.cardBefore,
      answeredAt: answer.at,
      offer: whyBonus(active.message.offer, options.bonusPercent),
      readyAt: answer.at.getTime() + WHY_DELAY_MS,
    };
  }

  /** The player put the question off ("Later"). Several in a row: the moments wait longer. */
  handleDismiss(challengeId: string): Outbound[] {
    if (this.#active?.message.id !== challengeId) return [];
    const reason = this.#active.message.reason;
    // A death question put off ("later") also waits for its second chance.
    if (reason === StandardEvents.playerDied) {
      this.#missedAtDeath = this.#active.question;
    }
    this.#active = undefined;
    const out: Outbound[] = [{ to: 'clients', message: this.state() }];
    // Study breaks and the warm-up were chosen by the player; putting them off is no sign.
    const counts = reason !== 'study-break' && reason !== 'warm-up';
    if (counts && this.#pacing().backOffOnSkip && this.#backOff.skip(this.#clock().getTime())) {
      // Said once, when the back-off starts.
      out.push({
        to: 'clients',
        message: {
          type: 'notice',
          id: this.#newId(),
          kind: 'back-off',
          language: this.#options.pack.language,
        },
      });
    }
    return out;
  }

  handleEffectResult(result: EffectResult): Outbound[] {
    const pending = this.#pendingEffects.get(result.effectId);
    if (!pending) return [];
    this.#pendingEffects.delete(result.effectId);
    return [
      {
        to: 'clients',
        message: {
          type: 'reward',
          challengeId: pending.challengeId,
          name: pending.name,
          amount: pending.amount,
          status: result.status,
          ...(pending.line ? { line: pending.line } : {}),
        },
      },
    ];
  }

  /**
   * "Practise this area" (knowledge map): the next questions are about these facts, until each
   * one was asked once. Answers that came back wrong still come first. An empty list stops.
   * Facts without a question are skipped. Returns the facts that will be practised.
   */
  practise(factIds: readonly string[]): string[] {
    this.#setPractice(factIds);
    return [...(this.#practice ?? [])];
  }

  /** Sets the practice facts (only ones a question asks about) and saves them in the store. */
  #setPractice(factIds: readonly string[]) {
    const asked = new Set(this.#options.questions.flatMap((q) => q.factIds));
    const facts = factIds.filter((id) => asked.has(id));
    this.#practice = facts.length > 0 ? new Set(facts) : undefined;
    this.#options.store.setPractice?.(facts);
  }

  /** Facts still waiting in "practise this area" (empty when not practising). */
  practising(): string[] {
    return [...(this.#practice ?? [])];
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

  /**
   * Mistakes at the bench: resting is a calm moment, so the bench question is one the player got
   * wrong the last time it was asked (in this or an earlier session), when there is one. The
   * one missed longest ago comes first; the question just asked never comes twice in a row.
   */
  #benchMistake(reason: string): Question | undefined {
    const store = this.#options.store;
    if (reason !== 'player.rested' || !store.missedLastTime) return undefined;
    const kinds = this.#questionKinds();
    const missed = this.#options.questions.filter(
      (q) =>
        q.id !== this.#lastQuestionId &&
        (!kinds || kinds.has(q.type)) &&
        store.missedLastTime?.(q.id) === true,
    );
    const due = (q: Question) => new Date(store.getCard(q.id)?.due ?? 0).getTime();
    return missed.sort((a, b) => due(a) - due(b))[0];
  }

  #nextQuestion(now: Date): Question {
    const kinds = this.#questionKinds();
    const inFocus = this.#focusFilter();
    const allowed = (q: Question) => (kinds ? kinds.has(q.type) : true) && inFocus(q);
    const practice = this.#practice;
    const inPractice = (q: Question) => q.factIds.some((id) => practice?.has(id));
    // Nothing left that this screen can show: practice is over.
    if (practice && !this.#options.questions.some((q) => allowed(q) && inPractice(q))) {
      this.#setPractice([]);
    }
    return this.#scheduler.next(
      now,
      this.#lastQuestionId,
      allowed,
      examSoon(now, this.#options.examDate),
      this.#practice ? inPractice : undefined,
    );
  }

  /** Questions of the focus lesson only (see EngineOptions.focusLesson). */
  #focusFilter(): (q: Question) => boolean {
    const focus = this.#options.focusLesson;
    if (!focus) return () => true;
    const lessonOf = new Map((this.#options.facts ?? []).map((f) => [f.id, f.lessonId]));
    const inLesson = (q: Question) => q.factIds.some((id) => lessonOf.get(id) === focus);
    // A lesson with no questions (or a pack without facts): no focus.
    return this.#options.questions.some(inLesson) ? inLesson : () => true;
  }

  #ask(
    reason: string,
    integrationId: string | undefined,
    now: Date,
    chosen?: Question,
    xpOnly = false,
  ): Outbound[] {
    const question = chosen ?? this.#benchMistake(reason) ?? this.#nextQuestion(now);
    this.#lastQuestionId = question.id;
    // Any question stands in for one that waited for a calm moment (never two in a row).
    this.#calmQueue.clear();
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
    const multiplier = streakMultiplier(this.#options.store.streak + 1, rewards);
    // The reward fits the moment (why it was asked), plus a streak bonus if this answer makes one.
    const offered = rewardsFor(rewards, reason, this.#options.store.streak + 1)
      .filter((e) => !xpOnly && game?.effects.has(e.name))
      .map((e) => ({
        ...e,
        amount: e.fixed
          ? e.amount
          : Math.round((rewards.knowledgeBonus ? e.amount * this.#bonus() : e.amount) * multiplier),
      }));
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
      offer: [
        { kind: 'xp', name: 'xp', amount: rewards.xpForCorrect },
        ...offered.map((e) => ({
          kind: 'effect' as const,
          name: e.name,
          amount: e.amount,
          ...(e.line ? { line: e.line } : {}),
        })),
      ],
      ...(multiplier > 1 && offered.some((e) => !e.fixed) ? { streakBonus: multiplier } : {}),
    };
    this.#active = {
      message,
      question,
      integrationId,
      askedAt: now.getTime(),
      hints,
      hintsUsed: 0,
      rewards: offered,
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
  recordAnswer(id: string, correct: boolean, at: Date) {
    this.answers.set(id, addAnswer(this.answers.get(id), correct, at));
    this.dayRecords = addDay(this.dayRecords, correct, at);
  }
  dayRecords: Record<string, DayStats> = {};
  answeredOn(at: Date) {
    return this.dayRecords[dayKey(at)]?.asked ?? 0;
  }
  days() {
    return this.dayRecords;
  }
  updateDay(at: Date, change: (today: DayStats) => DayStats) {
    this.dayRecords = updateDay(this.dayRecords, at, change);
  }
  missedLastTime(id: string) {
    return this.answers.get(id)?.lastCorrect === false;
  }
  practice: readonly string[] = [];
  setPractice(factIds: readonly string[]) {
    this.practice = [...factIds];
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

/** Whether `now` (local time) is inside quiet hours `from`-`to` (whole hours, may wrap). */
export function inQuietHours(now: Date, hours: { from: number; to: number } | undefined): boolean {
  if (!hours || hours.from === hours.to) return false;
  const h = now.getHours();
  return hours.from < hours.to ? h >= hours.from && h < hours.to : h >= hours.from || h < hours.to;
}

/** Days before an exam in which every question gets its turn. */
export const EXAM_DAYS = 14;

/** Days from `now` (local) to the exam day "YYYY-MM-DD": 0 on the day, negative after. */
export function daysToExam(now: Date, examDate: string | undefined): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(examDate ?? '');
  if (!m) return undefined;
  const exam = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((exam.getTime() - today.getTime()) / 86_400_000);
}

/** The exam is today or within EXAM_DAYS. */
export function examSoon(now: Date, examDate: string | undefined): boolean {
  const days = daysToExam(now, examDate);
  return days !== undefined && days >= 0 && days <= EXAM_DAYS;
}
