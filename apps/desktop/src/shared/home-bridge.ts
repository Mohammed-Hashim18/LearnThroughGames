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
  /** For games that connect by hand (Luanti: /gl_connect <port> <token>). */
  connect?: { port: number; token: string };
}

export type HomeAction =
  | 'settings'
  | 'progress'
  | 'weekly'
  | 'phone'
  | 'choosePack'
  | 'openLog'
  | 'quit'
  | 'player'
  | 'template'
  | 'installUpdate'
  | 'language'
  | 'copyConnect';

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
