import { Pack } from '@game-learning/content/fs';
import {
  BenchLesson,
  BossBreather,
  DEFAULT_PACING,
  DeathRecovery,
  Engine,
  EventQuestions,
  HomeworkFirst,
  type LiveEngineOptions,
  LoadingFacts,
  type Mechanic,
  type MomentRewardSettings,
  momentRewardTable,
  NpcFacts,
  type PacingOptions,
  type RewardRules,
  SecondChance,
  TimedQuestions,
  WarmUp,
  WHY_DEFAULTS,
} from '@game-learning/core';
import { FileProgressStore, progressFile } from './progress-store.ts';
import { readReviewedPack } from './review.ts';
import { Hub, type HubOptions } from './server.ts';
import { StreamerChat, type StreamerOptions } from './streamer.ts';
import type { ChatSource } from './twitch-chat.ts';

export interface CreateHubOptions extends Omit<HubOptions, 'engine'> {
  /** Folder of the content pack to study. */
  packDir: string;
  /** Live voice: the companion may give bonuses for effort (at most 3 in 10 minutes). */
  companionBonus?: boolean;
  /** Seconds between two death questions. */
  cooldownSeconds?: number;
  /** Which moments ask a question (default: deaths and benches). */
  triggers?: Partial<Triggers>;
  /** Geo (or other currency) granted for a right answer, when the game supports it. */
  currencyReward?: number;
  /** When false, rewards stay in the companion (XP only). */
  rewardsInGame?: boolean;
  /** The companion's powers for right answers (default true): soul and a short shield where the game supports them. */
  companionPowers?: boolean;
  /** Geo grows with the answer streak and mastery (default false). */
  knowledgeBonus?: boolean;
  /**
   * Rewards that fit the moment (core rewards.ts): after a death, before a boss, at a bench, and
   * Lifeblood for a streak. Missing fields use the defaults.
   */
  momentRewards?: Partial<
    Pick<
      MomentRewardSettings,
      'onDeath' | 'beforeBoss' | 'atBench' | 'streakLifeblood' | 'lifebloodMasks'
    >
  >;
  /** Every 3rd right answer in a row doubles its in-game reward (default true). */
  streakBonus?: boolean;
  /** Read questions aloud when the pack has audio (default true). */
  voice?: boolean;
  /** Let games that can draw questions show them in the game (default true). */
  inGameQuestions?: boolean;
  /** Seconds to answer (0 = no limit). */
  answerSeconds?: number;
  /** Questions per day (0 = none). */
  dailyGoal?: number;
  /** Quiet hours (local, 0-24): no questions between them. Equal: none. */
  quietHours?: { from: number; to: number };
  /** "Tomorrow's test": questions from this lesson only ('' or undefined: all). */
  focusLesson?: string;
  /** Exam countdown: the exam's day, "YYYY-MM-DD" ('' or undefined: none). */
  examDate?: string;
  /** Hints per question (0 = none). */
  hints?: number;
  /** After a wrong answer, show the question's memory tip when it has one (default true). */
  memoryTips?: boolean;
  /** "Why?" after a right answer: chance in percent (default 25; 0 = never). */
  whyChance?: number;
  /** Extra reward for a right "why", in percent of the reward (default 50). */
  whyBonus?: number;
  /** Question of the day and streak shields (off when absent or false). */
  daily?: { xp: number; reviewSize: number; shields: boolean } | false;
  /** When questions may appear: calm moments, an hourly budget, back-off after "Later". */
  pacing?: {
    waitForCalm?: boolean;
    calmMaxWaitSeconds?: number;
    calmFallback?: 'drop' | 'ask';
    maxQuestionsPerHour?: number;
    backOffOnSkip?: boolean;
  };
  /** Study breaks (off when everyMinutes is 0). */
  studyBreak?: {
    everyMinutes: number;
    unlock: 'right-answers' | 'questions' | 'minutes';
    amount: number;
    skippable: boolean;
  };
  /** Streamer mode: the streamer's Twitch chat votes on the questions (off by default). */
  streamer?: StreamerOptions;
  /** Tests: where chat comes from instead of Twitch. */
  chatSource?: (channel: string) => ChatSource;
}

/** Wires a hub from a content pack with the default mechanics and rewards. */
export async function createHub(options: CreateHubOptions) {
  const pack = new Pack(options.packDir);
  // A teacher's review (review.json) applies: removed questions are never asked.
  const reviewed = await readReviewedPack(options.packDir, options.log);
  const { manifest, questions, facts } = reviewed;
  const lessons = await pack.readLessons();
  const store = new FileProgressStore(progressFile(manifest.id));
  // `hub` is created below; questions are only asked after it has started.
  const audioUrl = (id: string) => hub.audioUrl(id);
  const engine = new Engine({
    pack: { id: manifest.id, title: manifest.title, language: manifest.language },
    ...(options.companionBonus ? { companionBonus: { max: 3, perMinutes: 10 } } : {}),
    questions,
    lessons,
    facts,
    store,
    inGameQuestions: options.inGameQuestions ?? true,
    ...liveOptions(options, store, audioUrl),
  });
  const hub: Hub = new Hub({ ...options, engine, audioDir: pack.path('audio') });
  await hub.start();
  const streamer = new StreamerChat(options.streamer ?? STREAMER_OFF, {
    send: (message) => hub.sendToClients(message),
    answer: (message) => hub.answer(message),
    ...(options.chatSource ? { source: options.chatSource } : {}),
    ...(options.log ? { log: options.log } : {}),
  });
  hub.watchScreens((message) => streamer.observe(message));
  return {
    hub,
    manifest,
    packDir: options.packDir,
    questions: questions.length,
    /** The "Checked by a teacher" badge of the pack. */
    review: reviewed.badge,
    /**
     * Applies changed settings without a restart: moments, rewards, powers, hints, time limit,
     * daily goal, study breaks, voice, streamer mode. (The pack, the player and where questions appear still
     * need a restart.)
     */
    reconfigure(changed: Omit<CreateHubOptions, 'port'>) {
      hub.reconfigure(liveOptions(changed, store, audioUrl));
      streamer.update(changed.streamer ?? STREAMER_OFF);
    },
    /**
     * "Practise this area" (knowledge map): the next questions are about these facts, until each
     * was asked once. An empty list stops. Returns the facts that will be practised.
     */
    practise: (factIds: readonly string[]) => engine.practise(factIds),
    /** Facts still waiting in "practise this area". */
    practising: () => engine.practising(),
    /** Saves progress now (before reading it for a report). */
    flushProgress: () => store.flush(),
    async stop() {
      store.flush();
      streamer.stop();
      await hub.stop();
    },
  };
}

/** Streamer mode off (the default). */
export const STREAMER_OFF: StreamerOptions = {
  enabled: false,
  channel: '',
  chatDecides: false,
  topChatters: true,
  voteSeconds: 20,
};

/**
 * The reward rules from the settings: XP, and the in-game rewards that fit the moment (see
 * momentRewardTable). Effects a game did not announce are skipped by the engine.
 */
export function rewardRulesFor(options: Omit<CreateHubOptions, 'port' | 'packDir'>): RewardRules {
  const table = momentRewardTable({
    ...options.momentRewards,
    currency: options.currencyReward ?? 50,
    rewardsInGame: options.rewardsInGame ?? true,
    companionPowers: options.companionPowers ?? true,
  });
  // Terraria (its own effects; Hollow Knight skips them): silver coins, and the companion's
  // powers as life and Ironskin. Added to every moment too, so a death there pays as well.
  const terraria =
    options.rewardsInGame === false
      ? []
      : [
          { name: 'terraria:coins', amount: options.currencyReward ?? 50 },
          ...(options.companionPowers === false ? [] : TERRARIA_POWERS),
        ];
  return {
    xpForCorrect: 10,
    ...table,
    effects: [...table.effects, ...terraria],
    moments: Object.fromEntries(
      Object.entries(table.moments ?? {}).map(([moment, items]) => [
        moment,
        [...items, ...terraria],
      ]),
    ),
    knowledgeBonus: options.knowledgeBonus ?? false,
    // Every 3rd right answer in a row doubles that answer's in-game reward.
    ...(options.streakBonus === false ? {} : { streakBonusEvery: 3, streakMultiplier: 2 }),
  };
}

/** Terraria's companion powers: life points and seconds of Ironskin (+8 defense). */
export const TERRARIA_POWERS = [
  { name: 'terraria:heal', amount: 40 },
  { name: 'terraria:ironskin', amount: 20 },
];

/** The engine options that follow the settings, and can change while the app runs. */
function liveOptions(
  options: Omit<CreateHubOptions, 'port'>,
  store: FileProgressStore,
  audioUrl: (id: string) => string | undefined,
): LiveEngineOptions {
  const triggers = { ...DEFAULT_TRIGGERS, ...options.triggers };
  // The warm-up is for the start of a play session, not for every app restart or settings
  // change: skip it when the player answered something recently.
  if (warmedUpRecently(store.lastAnsweredAt(), new Date())) triggers.warmUpQuestions = 0;
  return {
    dailyGoal: options.dailyGoal ?? 0,
    quietHours: options.quietHours,
    focusLesson: options.focusLesson || undefined,
    examDate: options.examDate || undefined,
    answerSeconds: options.answerSeconds ?? 0,
    hints: options.hints ?? 0,
    memoryTips: options.memoryTips ?? true,
    why: {
      chance: (options.whyChance ?? WHY_DEFAULTS.chance * 100) / 100,
      bonusPercent: options.whyBonus ?? WHY_DEFAULTS.bonusPercent,
    },
    daily: options.daily ? { ...options.daily } : undefined,
    studyBreak:
      options.studyBreak && options.studyBreak.everyMinutes > 0
        ? {
            everyMs: options.studyBreak.everyMinutes * 60_000,
            unlock: options.studyBreak.unlock,
            amount: options.studyBreak.amount,
            skippable: options.studyBreak.skippable,
          }
        : undefined,
    audioUrl: (id) => (options.voice === false ? undefined : audioUrl(id)),
    pacing: pacingFrom(options.pacing),
    mechanics: mechanicsFor(
      // The breather's shield is an in-game reward: none when rewards stay in the companion.
      options.rewardsInGame === false ? { ...triggers, bossBreatherShieldSeconds: 0 } : triggers,
      options.cooldownSeconds,
    ),
    rewards: rewardRulesFor(options),
  };
}

/** The engine's pacing from the settings (seconds → ms); missing values keep the engine defaults. */
export function pacingFrom(pacing: CreateHubOptions['pacing'] = {}): PacingOptions {
  return {
    waitForCalm: pacing.waitForCalm ?? DEFAULT_PACING.waitForCalm,
    calmMaxWaitMs:
      pacing.calmMaxWaitSeconds === undefined
        ? DEFAULT_PACING.calmMaxWaitMs
        : pacing.calmMaxWaitSeconds * 1000,
    calmFallback: pacing.calmFallback ?? DEFAULT_PACING.calmFallback,
    maxQuestionsPerHour: pacing.maxQuestionsPerHour ?? DEFAULT_PACING.maxQuestionsPerHour,
    backOffOnSkip: pacing.backOffOnSkip ?? DEFAULT_PACING.backOffOnSkip,
  };
}

/** A new play session starts after this long without answering (then the warm-up runs again). */
export const WARM_UP_SESSION_GAP_MS = 2 * 60 * 60 * 1000;

/** True when the last answer was recent enough that this is still the same play session. */
export function warmedUpRecently(lastAnswer: Date | undefined, now: Date): boolean {
  return lastAnswer !== undefined && now.getTime() - lastAnswer.getTime() < WARM_UP_SESSION_GAP_MS;
}

export interface Triggers {
  askOnDeath: boolean;
  askAtBench: boolean;
  askOnNewArea: boolean;
  askBeforeBoss: boolean;
  /** 0 = never. */
  askEveryMinutes: number;
  /** Review questions in a row when the game starts; 0 = none. */
  warmUpQuestions: number;
  /** Homework first: the first N minutes of play ask a question every 2 minutes; 0 = off. */
  homeworkMinutes?: number;
  /** At a bench, a short lesson before the question (needs askAtBench). */
  lessonAtBench: boolean;
  /** A fact while the game loads. */
  factsOnLoading: boolean;
  /** How often talking to an NPC brings a fact. */
  npcFacts: 'off' | 'sometimes' | 'often';
  /** Boss breather: deaths to one boss that bring a short break of quick questions (0 = off). */
  bossBreatherDeaths: number;
  /** Quick questions in that break. */
  bossBreatherQuestions: number;
  /** Shield seconds at the start of the next try when most break answers are right (0 = none). */
  bossBreatherShieldSeconds: number;
}

export const DEFAULT_TRIGGERS: Triggers = {
  askOnDeath: true,
  askAtBench: true,
  askOnNewArea: false,
  askBeforeBoss: false,
  askEveryMinutes: 0,
  warmUpQuestions: 0,
  lessonAtBench: false,
  factsOnLoading: true,
  npcFacts: 'sometimes',
  bossBreatherDeaths: 3,
  bossBreatherQuestions: 3,
  bossBreatherShieldSeconds: 10,
};

/** The game modes for the chosen moments. Event names are the standard ones in PROTOCOL.md. */
export function mechanicsFor(triggers: Triggers, cooldownSeconds = 30): Mechanic[] {
  const mechanics: Mechanic[] = [];
  if (triggers.askOnDeath) {
    mechanics.push(new DeathRecovery({ cooldownMs: cooldownSeconds * 1000 }));
    // The question missed at a death comes back when the player recovers (beats their Shade).
    mechanics.push(new SecondChance());
  }
  if (triggers.askAtBench) {
    mechanics.push(
      triggers.lessonAtBench
        ? new BenchLesson({ cooldownMs: 60_000 })
        : new EventQuestions({ id: 'bench', events: ['player.rested'], cooldownMs: 60_000 }),
    );
  }
  if (triggers.factsOnLoading) mechanics.push(new LoadingFacts({ cooldownMs: 20_000 }));
  if (triggers.npcFacts !== 'off') {
    mechanics.push(new NpcFacts({ chance: triggers.npcFacts === 'often' ? 0.8 : 0.33 }));
  }
  if (triggers.askOnNewArea) {
    mechanics.push(
      // Entering an area can mean enemies at the door: wait for a calm moment.
      new EventQuestions({
        id: 'new-area',
        events: ['area.entered'],
        cooldownMs: 120_000,
        interrupts: true,
      }),
    );
  }
  if (triggers.askBeforeBoss) {
    // Meant for BEFORE the fight (at the arena door): immediate, it does not wait for calm.
    mechanics.push(
      new EventQuestions({ id: 'boss', events: ['boss.started'], cooldownMs: 60_000 }),
    );
  }
  if (triggers.warmUpQuestions > 0) {
    mechanics.push(new WarmUp({ questions: triggers.warmUpQuestions }));
  }
  if ((triggers.homeworkMinutes ?? 0) > 0) {
    mechanics.push(new HomeworkFirst({ minutes: triggers.homeworkMinutes ?? 0 }));
  }
  if (triggers.askEveryMinutes > 0) {
    mechanics.push(new TimedQuestions({ everyMs: triggers.askEveryMinutes * 60_000 }));
  }
  if (triggers.bossBreatherDeaths > 0) {
    mechanics.push(
      new BossBreather({
        deaths: triggers.bossBreatherDeaths,
        questions: triggers.bossBreatherQuestions,
        shieldSeconds: triggers.bossBreatherShieldSeconds,
      }),
    );
  }
  return mechanics;
}
