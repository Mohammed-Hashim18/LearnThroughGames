import type {
  EditProblem,
  Fact,
  PackManifest,
  PackReview,
  Question,
  QuestionFlag,
} from '@game-learning/content';

/** Everything the "Review this pack" window shows. */
export interface ReviewData {
  /** The app's language. */
  language: 'ar' | 'en';
  manifest: PackManifest;
  /** The pack's own questions (questions.json, unchanged). */
  questions: Question[];
  facts: Fact[];
  /** Problems the pipeline's checks found, by question id. */
  flags: Record<string, QuestionFlag[]>;
  review: PackReview;
  /** Where the review is saved. */
  reviewFile: string;
}

export type ReviewStatus =
  | {
      locked: true;
      language: 'ar' | 'en' /** Too many wrong PINs: wait this long. */;
      waitSeconds?: number;
    }
  | { locked: false; data: ReviewData };

export type ReviewDecision = 'keep' | 'edit' | 'remove' | 'clear';

export type DecideResult =
  | { ok: true; review: PackReview }
  | { ok: false; problems: EditProblem[] };

export type ExportResult =
  | { ok: true; dir: string; questions: number; badge: boolean }
  | { ok: false; error: string };

export const REVIEW_IPC = {
  status: 'gl-review:status',
  unlock: 'gl-review:unlock',
  decide: 'gl-review:decide',
  setReviewer: 'gl-review:set-reviewer',
  exportCopy: 'gl-review:export',
  apply: 'gl-review:apply',
} as const;

/** window.gameLearningReview in the review window. */
export interface ReviewBridge {
  status(): Promise<ReviewStatus>;
  /** Unlocks with the parent PIN (while the window stays open). */
  unlock(pin: string): Promise<ReviewStatus>;
  /** Saves a decision; an edit is checked with the pack's own schema first. */
  decide(questionId: string, decision: ReviewDecision, edited?: unknown): Promise<DecideResult>;
  setReviewer(name: string): Promise<PackReview>;
  /** Asks for a folder and writes a reviewed copy of the pack there (undefined: cancelled). */
  exportCopy(): Promise<ExportResult | undefined>;
  /** Restarts the app so the game uses the review now. */
  apply(): Promise<void>;
}
