import type { AskResult } from '@game-learning/core';

/** "Ask the companion": what the main process answers (the search runs there, offline). */
export type AskReply = AskResult & {
  /** Language of the app's windows (labels around the answer). */
  language: string;
  /** Offer "Ask your own AI" (setting askOwnAi). */
  ownAi: boolean;
};

/** In the overlay and the main window (window.gameLearningAsk). */
export interface AskBridge {
  ask(question: string): Promise<AskReply>;
  /** "Ask your own AI": puts a prompt (question + passages found) on the clipboard. */
  copyPrompt(question: string): Promise<boolean>;
}

/** The ask hotkey was pressed: open the box on the overlay. */
export interface AskOpen {
  language: string;
  /** As shown to the player, e.g. "Ctrl+Shift+A" ("" = none). */
  hotkey: string;
}

export const ASK_IPC = {
  ask: 'gl-ask:ask',
  copyPrompt: 'gl-ask:copy-prompt',
  /** To the overlay: the ask hotkey was pressed (payload: the app's language and hotkey). */
  open: 'gl-ask:open',
} as const;

/** The longest question the box takes. */
export const MAX_QUESTION_CHARS = 300;
