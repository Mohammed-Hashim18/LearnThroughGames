import type { ReviewBadge } from '@game-learning/content';

/**
 * "Make a pack from my notes" window ⇄ main process. The AI runs in the main process (the real
 * pipeline steps); the window only sends the form and shows progress. The Gemini key goes one
 * way (window → main) and is never sent back.
 */

export type NotesLanguage = 'ar' | 'en';

/** Progress steps as the window shows them (`plan` is shown with `read`, `check` with the last). */
export type MakePackPhase =
  | 'read'
  | 'plan'
  | 'facts'
  | 'lessons'
  | 'verify'
  | 'questions'
  | 'review'
  | 'audio'
  | 'check';

export type MakePackErrorCode =
  | 'no-key'
  | 'bad-key'
  | 'quota'
  | 'busy'
  | 'network'
  | 'too-short'
  | 'too-long'
  | 'too-few'
  | 'bad-file'
  | 'bad-answer'
  | 'cancelled'
  | 'locked'
  | 'running'
  | 'failed';

export interface MakePackStatus {
  language: NotesLanguage;
  /** A parent's PIN locks making and switching packs. */
  locked: boolean;
  /** Where the Gemini key comes from (the key itself is never sent to the window). */
  key: 'saved' | 'session' | 'env' | 'none';
  /** Electron's safeStorage can encrypt on this PC. */
  canSaveKey: boolean;
  /** A voice can be added for packs in this language. */
  voice: Record<NotesLanguage, boolean>;
  running: boolean;
  /** GL_FAKE_LLM=1: a fake AI answers (tests). */
  testMode: boolean;
}

export interface MakePackRequest {
  title: string;
  language: NotesLanguage;
  grade?: number;
  ageRange?: string;
  /** The notes, when no PDF is chosen. */
  notes: string;
  /** Use the PDF chosen with chooseFile. */
  usePdf: boolean;
  /** A newly typed key: saved encrypted, then used. Empty: use the saved one. */
  key?: string;
  voice: boolean;
  /**
   * "gemini" (default): the app's AI steps with the person's key. "own-ai": no key; `answer` is
   * what the person's own AI chat answered to the prompt from copyPrompt.
   */
  mode?: 'gemini' | 'own-ai';
  answer?: string;
  /** "own-ai", optional: a second AI chat's review of the questions. */
  review?: string;
  /** "own-ai": the notes are photos the person attaches in the AI chat (notes are then optional). */
  photos?: boolean;
}

/** What copyPrompt did. The prompt itself goes to the clipboard. */
export type CopyPromptResult =
  | { ok: true; words: number }
  | { ok: false; code: 'too-short' | 'too-long' };

/** A pasted second opinion, checked before making the pack. */
export type ReviewCheck =
  | { ok: true; high: number; low: number }
  | {
      ok: false;
      problem: 'empty' | 'no-json' | 'cut-off' | 'bad-json' | 'wrong-shape' | 'no-photos';
      detail: string;
    };

/** A pasted answer, checked before making the pack. */
export type AnswerCheck =
  | {
      ok: true;
      facts: number;
      lessons: number;
      questions: number;
      leftOut: string[];
      /** Words of text the chat read from photos (0 when it wrote none). */
      notesWords: number;
    }
  | {
      ok: false;
      problem: 'empty' | 'no-json' | 'cut-off' | 'bad-json' | 'wrong-shape' | 'no-photos';
      detail: string;
    };

export type ChosenFile =
  | { kind: 'text'; name: string; text: string }
  | { kind: 'pdf'; name: string; pages: number }
  | { kind: 'error'; code: 'bad-file' | 'too-long' };

export type MakePackProgress =
  | { type: 'phase'; phase: MakePackPhase; state: 'active' | 'done' }
  | { type: 'log'; phase: MakePackPhase; message: string };

export interface MakePackSummary {
  dir: string;
  id: string;
  title: string;
  language: NotesLanguage;
  lessons: number;
  facts: number;
  factsTaught: number;
  questions: number;
  types: Partial<
    Record<'multiple-choice' | 'true-false' | 'typed' | 'ordering' | 'matching', number>
  >;
  lessonIssues: { high: number; low: number };
  questionIssues: { high: number; low: number };
  removedQuestions: number;
  /** "own-ai": questions taken out because the second opinion found a serious problem. */
  reviewRemoved?: number;
  audio: number;
  ms: number;
}

export type MakePackResult =
  | { ok: true; summary: MakePackSummary }
  | { ok: false; code: MakePackErrorCode };

/** A pack made on this PC (listed in the main window). */
export interface MyPack {
  dir: string;
  id: string;
  title: string;
  language: string;
  lessons: number;
  questions: number;
  /** When it was made (ISO date). */
  made: string;
  /** The "Checked by a teacher" badge. */
  review?: ReviewBadge;
}

/** A pack that can be translated (the one being studied, the examples, the packs made here). */
export interface TranslateSource {
  dir: string;
  title: string;
  language: NotesLanguage;
  /** The language it would be translated into. */
  to: NotesLanguage;
  questions: number;
  /** Prompts needed (long packs are split so each fits in one chat answer). */
  parts: number;
  /** The pack being studied now. */
  studying: boolean;
}

/** Pasted translations, checked against the original (nothing is written). */
export type TranslateCheck =
  | { ok: true; questions: number; leftOut: string[] }
  | {
      ok: false;
      problem: 'empty' | 'no-json' | 'bad-json' | 'missing' | 'wrong-shape' | 'unknown-pack';
      detail: string;
    };

export type TranslateResult =
  | {
      ok: true;
      dir: string;
      title: string;
      language: NotesLanguage;
      questions: number;
      leftOut: string[];
    }
  | { ok: false; code: 'locked' | 'unknown-pack' | 'bad-answer' | 'failed'; detail?: string };

export const MAKE_PACK_IPC = {
  status: 'gl-make:status',
  chooseFile: 'gl-make:choose-file',
  saveKey: 'gl-make:save-key',
  clearKey: 'gl-make:clear-key',
  start: 'gl-make:start',
  cancel: 'gl-make:cancel',
  study: 'gl-make:study',
  openFolder: 'gl-make:open-folder',
  getKeyPage: 'gl-make:get-key-page',
  copyPrompt: 'gl-make:copy-prompt',
  copyReviewPrompt: 'gl-make:copy-review-prompt',
  checkReview: 'gl-make:check-review',
  checkAnswer: 'gl-make:check-answer',
  translateSources: 'gl-make:translate-sources',
  translateCopy: 'gl-make:translate-copy',
  translateCheck: 'gl-make:translate-check',
  translateMake: 'gl-make:translate-make',
  progress: 'gl-make:progress',
} as const;

/** window.gameLearningMakePack in the "make a pack" window. */
export interface MakePackBridge {
  status(): Promise<MakePackStatus>;
  chooseFile(): Promise<ChosenFile | undefined>;
  saveKey(key: string): Promise<MakePackStatus>;
  clearKey(): Promise<MakePackStatus>;
  start(request: MakePackRequest): Promise<MakePackResult>;
  cancel(): Promise<void>;
  /** Studies the pack (the app restarts). */
  study(dir: string): Promise<void>;
  openFolder(dir: string): Promise<void>;
  /** Opens Google AI Studio's key page in the browser. */
  getKeyPage(): Promise<void>;
  /** "Use your own AI": builds the prompt from the form and puts it on the clipboard. */
  copyPrompt(request: MakePackRequest): Promise<CopyPromptResult>;
  /** "Use your own AI", optional: the review prompt for a second AI chat, to the clipboard. */
  copyReviewPrompt(request: MakePackRequest): Promise<boolean>;
  /** Checks a pasted second opinion against the pasted answer (nothing is written). */
  checkReview(review: string, answer: string, language: NotesLanguage): Promise<ReviewCheck>;
  /** "Use your own AI": checks a pasted answer (nothing is written). */
  checkAnswer(answer: string, language: NotesLanguage): Promise<AnswerCheck>;
  /** "Translate a pack": the packs that can be translated. */
  translateSources(): Promise<TranslateSource[]>;
  /** Puts the prompt for one part (1, 2, …) on the clipboard. */
  translateCopy(dir: string, part: number): Promise<boolean>;
  /** Checks the pasted answers, one per part (nothing is written). */
  translateCheck(dir: string, answers: string[]): Promise<TranslateCheck>;
  /** Writes the translated pack into "My packs". */
  translateMake(dir: string, answers: string[]): Promise<TranslateResult>;
  onProgress(listener: (progress: MakePackProgress) => void): () => void;
}
