/** What the settings window gets from the main process. */
export interface SettingsData {
  /** JSON Schema of the settings (generated from the zod schema: the form follows it). */
  schema: {
    properties: Record<
      string,
      {
        type?: string;
        enum?: string[];
        minimum?: number;
        maximum?: number;
        default?: unknown;
      }
    >;
  };
  /** Values in effect now (defaults → preset → file). */
  effective: Record<string, unknown>;
  /** Values written in the profile's settings file. */
  written: Record<string, unknown>;
  /** Values each template decides, by template id (built-in and own). */
  presets: Record<string, Record<string, unknown>>;
  /** Templates to choose from, with names and descriptions in the UI language. */
  templates: { id: string; name: string; description: string; own: boolean }[];
  profiles: { active: string; profiles: { id: string; name: string }[] };
  /** UI language (the studied pack's language). */
  language: string;
  /** Games that can have their own settings, and the one shown (null: all games). */
  games: { id: string; name: string }[];
  game: string | null;
}

/** window.gameLearningSettings in the settings window. */
export interface SettingsBridge {
  /** Whether a PIN locks the settings, and whether this window already unlocked them. */
  status(): Promise<{ locked: boolean; hasPin: boolean; language: string }>;
  /** Unlocks with the PIN; true when it was right. */
  /** One try at the PIN; `waitSeconds` > 0: too many wrong tries, wait that long. */
  unlock(pin: string): Promise<{ ok: boolean; waitSeconds: number }>;
  /** Sets a new PIN (4-8 digits) and restarts; needs the settings unlocked. */
  setPin(pin: string): Promise<void>;
  /** Removes the PIN and restarts; needs the settings unlocked. */
  clearPin(): Promise<void>;
  /** With `game`: that game's settings (its own values on top of the main ones). */
  load(game?: string): Promise<SettingsData>;
  /** Saves values (merged into the file) and restarts the app so they apply. */
  save(values: Record<string, unknown>, removeKeys: string[], game?: string): Promise<void>;
  /** Removes a game's own settings (it then uses the main ones) and restarts. */
  clearGame(game: string): Promise<void>;
  choosePack(): Promise<string | undefined>;
  switchProfile(id: string): Promise<void>;
  createProfile(name: string): Promise<void>;
  renameProfile(id: string, name: string): Promise<void>;
  /** Saves the given values as the player's own template; returns its id. */
  saveTemplate(name: string, values: Record<string, unknown>): Promise<string>;
  /** Asks where to save, then writes the template file. */
  exportTemplate(id: string): Promise<void>;
  /** Asks for a template file, imports it; returns the new id (undefined if cancelled). */
  importTemplate(): Promise<string | undefined>;
  /** Where the live voice keys come from (they are never shown back). */
  liveKeys(): Promise<Record<LiveKeyKind, LiveKeySource>>;
  /** Saves a key encrypted; refused while locked. Throws when it does not look like a key. */
  saveLiveKey(kind: LiveKeyKind, key: string): Promise<LiveKeySource>;
  clearLiveKey(kind: LiveKeyKind): Promise<void>;
  /** Forgets what the companion remembers about the player (this profile). */
  forgetLiveMemory(): Promise<void>;
  /** Our free minutes: sessions left today (undefined: not hosted, or no answer). */
  liveSessionsLeft(): Promise<{ left: number; perDay: number } | undefined>;
}

export type LiveKeyKind = 'gemini' | 'groq';
export type LiveKeySource = 'saved' | 'session' | 'env' | 'none';

export const SETTINGS_IPC = {
  status: 'gl:settings:status',
  unlock: 'gl:settings:unlock',
  setPin: 'gl:settings:set-pin',
  clearPin: 'gl:settings:clear-pin',
  load: 'gl:settings:load',
  save: 'gl:settings:save',
  clearGame: 'gl:settings:clear-game',
  choosePack: 'gl:settings:choose-pack',
  switchProfile: 'gl:profiles:switch',
  createProfile: 'gl:profiles:create',
  renameProfile: 'gl:profiles:rename',
  saveTemplate: 'gl:templates:save',
  exportTemplate: 'gl:templates:export',
  importTemplate: 'gl:templates:import',
  liveKeys: 'gl:live-keys',
  saveLiveKey: 'gl:live-keys:save',
  clearLiveKey: 'gl:live-keys:clear',
  forgetLiveMemory: 'gl:live-memory:forget',
  liveSessionsLeft: 'gl:live-sessions-left',
} as const;
