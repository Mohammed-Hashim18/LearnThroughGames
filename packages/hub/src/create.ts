import { Pack } from '@game-learning/content/fs';
import {
  BenchLesson,
  DEFAULT_PACING,
  DeathRecovery,
  Engine,
  EventQuestions,
  type LiveEngineOptions,
  LoadingFacts,
  type Mechanic,
  NpcFacts,
  type PacingOptions,
  TimedQuestions,
  WarmUp,
} from '@game-learning/core';
import { FileProgressStore, progressFile } from './progress-store.ts';
import { Hub, type HubOptions } from './server.ts';

export interface CreateHubOptions extends Omit<HubOptions, 'engine'> {
  /** Folder of the content pack to study. */
  packDir: string;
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
  /** Read questions aloud when the pack has audio (default true). */
  voice?: boolean;
  /** Let games that can draw questions show them in the game (default true). */
  inGameQuestions?: boolean;
  /** Seconds to answer (0 = no limit). */
  answerSeconds?: number;
  /** Questions per day (0 = none). */
  dailyGoal?: number;
  /** Hints per question (0 = none). */
  hints?: number;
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
}

/** Wires a hub from a content pack with the default mechanics and rewards. */
export async function createHub(options: CreateHubOptions) {
  const pack = new Pack(options.packDir);
  const manifest = await pack.manifest();
  const questions = await pack.readQuestions();
  const lessons = await pack.readLessons();
  const facts = pack.has('facts.json') ? await pack.readFacts() : [];
  const store = new FileProgressStore(progressFile(manifest.id));
  // `hub` is created below; questions are only asked after it has started.
  const audioUrl = (id: string) => hub.audioUrl(id);
  const engine = new Engine({
    pack: { id: manifest.id, title: manifest.title, language: manifest.language },
    questions,
    lessons,
    facts,
    store,
    inGameQuestions: options.inGameQuestions ?? true,
    ...liveOptions(options, store, audioUrl),
  });
  const hub: Hub = new Hub({ ...options, engine, audioDir: pack.path('audio') });
  await hub.start();
  return {
    hub,
    manifest,
    packDir: options.packDir,
    questions: questions.length,
    /**
     * Applies changed settings without a restart: moments, rewards, powers, hints, time limit,
     * daily goal, study breaks, voice. (The pack, the player and where questions appear still
     * need a restart.)
     */
    reconfigure(changed: Omit<CreateHubOptions, 'port'>) {
      hub.reconfigure(liveOptions(changed, store, audioUrl));
    },
    /** Saves progress now (before reading it for a report). */
    flushProgress: () => store.flush(),
    async stop() {
      store.flush();
      await hub.stop();
    },
  };
}

/**
 * The companion's powers: offered with every right answer, used only by games that support them
 * (the engine skips effects a game did not announce). Amounts: soul (33 = one spell), seconds.
 */
export const COMPANION_POWERS = [
  { name: 'hollow-knight:soul.grant', amount: 33 },
  { name: 'hollow-knight:shield', amount: 5 },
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
    answerSeconds: options.answerSeconds ?? 0,
    hints: options.hints ?? 0,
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
    mechanics: mechanicsFor(triggers, options.cooldownSeconds),
    rewards: {
      xpForCorrect: 10,
      effects:
        options.rewardsInGame === false
          ? []
          : [
              { name: 'currency.grant', amount: options.currencyReward ?? 50 },
              ...(options.companionPowers === false ? [] : COMPANION_POWERS),
            ],
      knowledgeBonus: options.knowledgeBonus ?? false,
    },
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
  /** At a bench, a short lesson before the question (needs askAtBench). */
  lessonAtBench: boolean;
  /** A fact while the game loads. */
  factsOnLoading: boolean;
  /** How often talking to an NPC brings a fact. */
  npcFacts: 'off' | 'sometimes' | 'often';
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
};

/** The game modes for the chosen moments. Event names are the standard ones in PROTOCOL.md. */
export function mechanicsFor(triggers: Triggers, cooldownSeconds = 30): Mechanic[] {
  const mechanics: Mechanic[] = [];
  if (triggers.askOnDeath)
    mechanics.push(new DeathRecovery({ cooldownMs: cooldownSeconds * 1000 }));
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
  if (triggers.askEveryMinutes > 0) {
    mechanics.push(new TimedQuestions({ everyMs: triggers.askEveryMinutes * 60_000 }));
  }
  return mechanics;
}
