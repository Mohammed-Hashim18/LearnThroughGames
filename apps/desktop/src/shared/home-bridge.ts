import type { ReviewBadge } from '@game-learning/content';
import type { CheckQuestions, CheckStatus, RaceSessionInfo, RaceView } from '@game-learning/hub';
import type {
  Answer,
  DailyFeedbackMessage,
  DailyQuestionMessage,
  StateMessage,
} from '@game-learning/protocol';
import type { RaceRules } from '@game-learning/protocol/race';

/** The Study race part of the main window. */
export interface RaceHome {
  /** Setting joinRacesAllowed (a parent PIN keeps it as set). */
  allowed: boolean;
  /** An online relay address is set. */
  relay: boolean;
  /** The name used in races. */
  name: string;
  /** The rules this player would host with (their settings). */
  rules: RaceRules;
  /** Why the last action failed (a key of race.errors, or no-relay / relay-down …). */
  error?: string;
  /** A glrace:// link that opened the app. */
  pendingLink?: string;
  session?: { info: RaceSessionInfo; view: RaceView };
}

export type RaceAction =
  | 'raceHostLan'
  | 'raceHostOnline'
  /** value: JSON { code, address, link } */
  | 'raceJoin'
  /** value: '1' ready, '0' not ready */
  | 'raceReady'
  | 'raceStart'
  | 'raceLeave'
  /** value: text to copy (code, address, link) */
  | 'raceCopy'
  | 'raceClearError';

/** What the main window shows. Sent when it opens and whenever something changes. */
export interface HomeStatus {
  version: string;
  /** UI language (the studied pack's language). */
  language: string;
  players: { id: string; name: string }[];
  activePlayer: string;
  /** `review`: the "Checked by a teacher" badge. */
  pack: { title: string; questions: number; review?: ReviewBadge };
  /** Name of the connected game, or null when no game is connected. */
  game: string | null;
  xp: number;
  streak: number;
  today?: { answered: number; goal: number };
  /** The question of the day and today's short review (when it is on). */
  daily?: NonNullable<StateMessage['daily']>;
  /** A PIN locks the settings: player, template, pack and phone stay as they are. */
  locked: boolean;
  templates: { id: string; name: string; description: string }[];
  /** The pack's lessons, and the one questions focus on ('' = all). */
  lessons: { id: string; title: string }[];
  focusLesson: string;
  preset: string;
  phones: number;
  /** A downloaded update waiting for a restart (its version). */
  updateReady?: string;
  /** Packs made on this PC from notes ("Make a pack from my notes"), newest first. */
  myPacks: {
    dir: string;
    title: string;
    questions: number;
    current: boolean;
    review?: ReviewBadge;
  }[];
  /** For games that connect by hand (Luanti: /gl_connect <port> <token>). */
  connect?: { port: number; token: string };
  /** "Ask the companion": the overlay hotkey as shown ("" = none), and reduce motion. */
  ask: { hotkey: string; reduceMotion: boolean };
  race: RaceHome;
  /** The page shown next to the side menu (settings, progress…), or null for the main page. */
  page: HomePage | null;
}

/** The pages that open inside the main window, next to its side menu. */
export type HomePage = 'settings' | 'progress' | 'map' | 'weekly' | 'phone' | 'makePack' | 'review';

export type HomeAction =
  /** Back to the main page (from a page shown next to the side menu). */
  | 'home'
  | 'settings'
  | 'progress'
  /** The knowledge map (the pack as a game map). */
  | 'map'
  | 'weekly'
  | 'phone'
  | 'choosePack'
  | 'sharePack'
  | 'openPackFile'
  | 'makePack'
  /** "Review this pack" (the pack being studied). */
  | 'review'
  /** "Translate a pack" (Arabic ↔ English) with the person's own AI. */
  | 'translatePack'
  /** Study one of "My packs" (value: its folder). */
  | 'usePack'
  | 'openLog'
  | 'quit'
  | 'player'
  | 'template'
  | 'focus'
  | 'installUpdate'
  | 'language'
  | 'copyConnect'
  | RaceAction;

export const HOME_IPC = {
  status: 'gl-home:status',
  act: 'gl-home:act',
  changed: 'gl-home:changed',
  checkStatus: 'gl-home:check-status',
  checkQuestions: 'gl-home:check-questions',
  checkSubmit: 'gl-home:check-submit',
  dailyAsk: 'gl-home:daily-ask',
  dailyAnswer: 'gl-home:daily-answer',
  daily: 'gl-home:daily',
  side: 'gl-home:side',
} as const;

export type { CheckQuestions, CheckStatus };

/** One answer in a learning check (null: "I don't know"). */
export interface CheckAnswer {
  id: string;
  answer: Answer | null;
}

/** A question of today's review, or the result of an answer. */
export type DailyMessage = DailyQuestionMessage | DailyFeedbackMessage;

/** window.gameLearningHome in the main window. */
export interface HomeBridge {
  status(): Promise<HomeStatus>;
  /** Runs an action; `value` is the player or template id for 'player' and 'template'. */
  act(action: HomeAction, value?: string): Promise<void>;
  onChanged(listener: (status: HomeStatus) => void): () => void;
  /** The learning check: scores so far, its questions, and marking a finished check. */
  checkStatus(): Promise<CheckStatus>;
  checkQuestions(): Promise<CheckQuestions>;
  checkSubmit(answers: CheckAnswer[]): Promise<CheckStatus>;
  /** Asks for the question of the day (or the next review question). */
  dailyAsk(): Promise<void>;
  dailyAnswer(id: string, answer: Answer): Promise<void>;
  onDaily(listener: (message: DailyMessage) => void): () => void;
  /** Where the side menu is (CSS pixels): pages are shown in the rest of the window. */
  side(box: { x: number; y: number; width: number; height: number }): void;
}
