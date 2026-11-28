import type { RaceView } from '@game-learning/hub';
import type { Answer, HubToClient } from '@game-learning/protocol';

/** The small API the preload script exposes to the overlay page (window.gameLearning). */
export interface OverlayBridge {
  onMessage(listener: (message: HubToClient) => void): () => void;
  answer(challengeId: string, answer: Answer): void;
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
  /** Study race: play a card from the hand (target: a rival's id, sabotages only). */
  racePlay(card: string, target?: string): void;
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
}

/** Voice answers (settings voiceAnswers, voiceModel, voiceHotkey). */
export interface VoiceConfig {
  enabled: boolean;
  model: 'tiny' | 'base' | 'small';
  /** As shown to the player, e.g. "Ctrl+Shift+V" ("" = no hotkey). */
  hotkey: string;
  /** Tests only (GL_VOICE_TEST=1): window.glVoiceTest can stand in for the microphone. */
  testSeam: boolean;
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
  race: 'gl:race',
  raceKey: 'gl:race-key',
  racePlay: 'gl:race-play',
} as const;
