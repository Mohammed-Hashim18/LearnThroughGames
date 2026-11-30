import type { RaceView } from '@game-learning/hub';
import type {
  ArabicDialect,
  ChainInput,
  ChainOutput,
  LiveTopics,
  MemoryData,
  Snippet,
} from '@game-learning/live';
import type { Answer, HubToClient } from '@game-learning/protocol';

/** The small API the preload script exposes to the overlay page (window.gameLearning). */
export interface OverlayBridge {
  onMessage(listener: (message: HubToClient) => void): () => void;
  /** `sure`: the player pressed "I'm sure" first. */
  answer(challengeId: string, answer: Answer, sure?: boolean): void;
  dismiss(challengeId: string): void;
  /** The player finished reading a lesson (the hub then asks its question). */
  lessonDone(lessonId: string): void;
  /** End a study break early (when it is skippable). */
  skipBreak(breakId: string): void;
  /** Ask for a hint on the question on screen. */
  hint(challengeId: string): void;
  /** Tells the main process whether the card is on screen (to accept clicks and hotkeys). */
  setInteractive(interactive: boolean): void;
  /** Typed answers need the keyboard: lets the overlay take focus (and gives it back). */
  setKeyboard(on: boolean): void;
  /** A question that can be answered by voice is waiting: the voice hotkey works while true. */
  setVoiceReady(ready: boolean): void;
  /** Live voice (Gemini): a short-lived token for one session; the key stays in the main process. */
  liveToken(): Promise<LiveTokenReply>;
  /** A game started: get a token ready so the first session opens sooner. */
  livePrewarm(): void;
  /** Search the studied pack (the companion's look_up tool). */
  liveLookUp(topic: string): Promise<Snippet[]>;
  /** What the companion remembers between sessions (empty when that setting is off). */
  liveMemory(): Promise<MemoryData>;
  /** Saves what it remembers (on this PC). */
  saveLiveMemory(data: MemoryData): void;
  /** Ask the hub for a question or a lesson now ("quiz me", "teach me something"). */
  request(what: 'question' | 'lesson', prompt?: string): void;
  /** Live voice: the companion gives a bonus for effort (the hub decides). */
  bonus(size: 'small' | 'big', reason: string): void;
  /** Live voice: the companion talks, or the microphone is open for it (games show it). */
  companionVoice(voice: { speaking: boolean; listening: boolean }): void;
  /** Live voice (chain engine): starts a conversation with this system prompt; returns its id. */
  chainStart(systemInstruction: string, language: string): Promise<string>;
  chainStep(id: string, input: ChainInput): Promise<ChainOutput>;
  chainEnd(id: string): void;
  /** Study race: play a card from the hand (target: a rival's id, sabotages only). */
  racePlay(card: string, target?: string): void;
}

/** Live voice settings for the overlay (liveVoice*, voiceHotkey). */
export interface LiveConfig {
  enabled: boolean;
  /** The pack's language (the wake word is heard in it). */
  language: string;
  engine: 'gemini' | 'groq';
  /** "paused": the game pauses for questions; "keep-playing": it keeps running. */
  mode: 'paused' | 'keep-playing';
  /** Besides questions: right after it speaks / hotkey, also a wake word, or always. */
  listen: 'when-asked' | 'wake-word' | 'always';
  /** Wake phrases (wake-word mode). */
  wakeWords: string[];
  teach: boolean;
  facts: boolean;
  /** Remember the player between sessions (notes and old mistakes, on this PC). */
  memory: boolean;
  /** Say a short line at game moments (a boss, a new area). */
  react: boolean;
  /** Gemini Live voice name (undefined: the model's own). */
  voice?: string | undefined;
  /** Which Arabic the companion speaks. */
  dialect: ArabicDialect;
  /** Speak and take answers only in the pack's language. */
  languageOnly: boolean;
  /** Hide the question card while the companion asks it out loud. */
  voiceOnly: boolean;
  /** The companion may give bonus rewards for effort (the hub limits them). */
  bonus: boolean;
  /** What it may talk about. */
  topics: LiveTopics;
  model: string;
  /** As shown to the player, e.g. "Ctrl+Shift+V". */
  hotkey: string;
}

export interface LiveTokenReply {
  token: string;
  model: string;
  /** Our free minutes: sessions this PC has left today (after this one). */
  sessionsLeftToday?: number;
}

/** What the overlay shows of a Study race (null: not in a race). */
export interface RaceOverlay {
  view: RaceView;
  /** The app's language. */
  language: string;
}

export type XpBadgeMode = 'always' | 'with-questions' | 'never';

/** Accessibility settings the overlay applies (text size is the window's zoom). */
export interface DisplaySettings {
  highContrast: boolean;
  reduceMotion: boolean;
  feedbackSeconds: number;
  /** Show the companion character. */
  companion: boolean;
  /** Games that draw the companion themselves show it; the overlay then hides its own. */
  companionInGame: boolean;
  /** Feedback sounds volume (0 = off). */
  soundVolume: number;
  /** The "Ask the companion" hotkey as shown, e.g. "Ctrl+Shift+A" ("" = none). */
  askHotkey: string;
  /**
   * The app's language (setting uiLanguage, or the pack's): the badge and other text shown when
   * no question is open. A question's own text follows the question's language.
   */
  language?: string;
}

/** Voice answers (settings voiceAnswers, voiceModel, voiceHotkey). */
export interface VoiceConfig {
  enabled: boolean;
  model: 'tiny' | 'base' | 'small';
  /** As shown to the player, e.g. "Ctrl+Shift+V" ("" = no hotkey). */
  hotkey: string;
  /** Tests only (GL_VOICE_TEST=1): window.glVoiceTest can stand in for the microphone. */
  testSeam: boolean;
  /** Where speech is recognised: auto (graphics card if possible), or forced (GL_VOICE_DEVICE). */
  device: 'auto' | 'webgpu' | 'wasm';
}

/** A speech model file being downloaded (the first time only). */
export interface VoiceDownload {
  file: string;
  received: number;
  total: number;
}

export const IPC = {
  message: 'gl:message',
  answer: 'gl:answer',
  dismiss: 'gl:dismiss',
  lessonDone: 'gl:lesson-done',
  skipBreak: 'gl:skip-break',
  hint: 'gl:hint',
  interactive: 'gl:interactive',
  keyboard: 'gl:keyboard',
  hotkey: 'gl:hotkey',
  xpBadge: 'gl:xp-badge',
  display: 'gl:display',
  toggleXpBadge: 'gl:toggle-xp-badge',
  voiceConfig: 'gl:voice-config',
  voiceHotkey: 'gl:voice-hotkey',
  voiceReady: 'gl:voice-ready',
  voiceDownload: 'gl:voice-download',
  liveConfig: 'gl:live-config',
  liveToken: 'gl:live-token',
  livePrewarm: 'gl:live-prewarm',
  liveLookUp: 'gl:live-look-up',
  liveMemory: 'gl:live-memory',
  saveLiveMemory: 'gl:live-memory:save',
  request: 'gl:request',
  bonus: 'gl:bonus',
  companionVoice: 'gl:companion-voice',
  chainStart: 'gl:live-chain-start',
  chainStep: 'gl:live-chain-step',
  chainEnd: 'gl:live-chain-end',
  /** "Practise this area" (knowledge map): the area's title, or null when not practising. */
  practising: 'gl:practising',
  race: 'gl:race',
  raceKey: 'gl:race-key',
  racePlay: 'gl:race-play',
} as const;
