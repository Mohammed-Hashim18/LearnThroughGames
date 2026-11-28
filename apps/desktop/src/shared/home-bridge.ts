import type { RaceSessionInfo, RaceView } from '@game-learning/hub';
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
  pack: { title: string; questions: number };
  /** Name of the connected game, or null when no game is connected. */
  game: string | null;
  xp: number;
  streak: number;
  today?: { answered: number; goal: number };
  /** A PIN locks the settings: player, template, pack and phone stay as they are. */
  locked: boolean;
  templates: { id: string; name: string; description: string }[];
  preset: string;
  phones: number;
  /** A downloaded update waiting for a restart (its version). */
  updateReady?: string;
  /** Packs made on this PC from notes ("Make a pack from my notes"), newest first. */
  myPacks: { dir: string; title: string; questions: number; current: boolean }[];
  race: RaceHome;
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
  | 'language'
  | RaceAction;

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
