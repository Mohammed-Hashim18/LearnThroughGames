import type { ReviewBadge } from '@game-learning/content';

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
}

export type HomeAction =
  | 'settings'
  | 'progress'
  | 'weekly'
  | 'phone'
  | 'choosePack'
  | 'makePack'
  /** "Review this pack" (the pack being studied). */
  | 'review'
  /** Study one of "My packs" (value: its folder). */
  | 'usePack'
  | 'sharePack'
  | 'openPackFile'
  | 'openLog'
  | 'quit'
  | 'player'
  | 'template'
  | 'focus'
  | 'installUpdate'
  | 'language';

export const HOME_IPC = {
  status: 'gl-home:status',
  act: 'gl-home:act',
  changed: 'gl-home:changed',
} as const;

/** window.gameLearningHome in the main window. */
export interface HomeBridge {
  status(): Promise<HomeStatus>;
  /** Runs an action; `value` is the player or template id for 'player' and 'template'. */
  act(action: HomeAction, value?: string): Promise<void>;
  onChanged(listener: (status: HomeStatus) => void): () => void;
}
