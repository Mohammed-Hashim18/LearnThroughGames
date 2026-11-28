import type {
  Answer,
  DailyFeedbackMessage,
  DailyQuestionMessage,
  StateMessage,
} from '@game-learning/protocol';

/** What the main window shows. Sent when it opens and whenever something changes. */
export interface HomeStatus {
  version: string;
  /** UI language (the studied pack's language). */
  language: string;
  players: { id: string; name: string }[];
  activePlayer: string;
  pack: { title: string; questions: number };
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
  preset: string;
  phones: number;
  /** A downloaded update waiting for a restart (its version). */
  updateReady?: string;
  /** Packs made on this PC from notes ("Make a pack from my notes"), newest first. */
  myPacks: { dir: string; title: string; questions: number; current: boolean }[];
}

export type HomeAction =
  | 'settings'
  | 'progress'
  | 'weekly'
  | 'phone'
  | 'choosePack'
  | 'makePack'
  /** Study one of "My packs" (value: its folder). */
  | 'usePack'
  | 'openLog'
  | 'quit'
  | 'player'
  | 'template'
  | 'installUpdate'
  | 'language';

export const HOME_IPC = {
  status: 'gl-home:status',
  act: 'gl-home:act',
  changed: 'gl-home:changed',
  dailyAsk: 'gl-home:daily-ask',
  dailyAnswer: 'gl-home:daily-answer',
  daily: 'gl-home:daily',
} as const;

/** A question of today's review, or the result of an answer. */
export type DailyMessage = DailyQuestionMessage | DailyFeedbackMessage;

/** window.gameLearningHome in the main window. */
export interface HomeBridge {
  status(): Promise<HomeStatus>;
  /** Runs an action; `value` is the player or template id for 'player' and 'template'. */
  act(action: HomeAction, value?: string): Promise<void>;
  onChanged(listener: (status: HomeStatus) => void): () => void;
  /** Asks for the question of the day (or the next review question). */
  dailyAsk(): Promise<void>;
  dailyAnswer(id: string, answer: Answer): Promise<void>;
  onDaily(listener: (message: DailyMessage) => void): () => void;
}
