import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  emptyReview,
  type PackReview,
  type Question,
  questionFlags,
  recordDecision,
  validateEdit,
} from '@game-learning/content';
import {
  exportReviewedPack,
  readCoverageIfAny,
  readReviewedPack,
  reviewFileFor,
  writeReview,
} from '@game-learning/hub';
import { BrowserWindow, dialog, ipcMain } from 'electron';
import {
  type DecideResult,
  type ExportResult,
  REVIEW_IPC,
  type ReviewData,
  type ReviewDecision,
  type ReviewStatus,
} from '../../shared/review-bridge.ts';

export interface ReviewDeps {
  /** Folder of the pack being studied (the one to review). */
  packDir: () => string;
  /** Built-in packs keep their review in the app's folder (they may be read-only). */
  builtIn: (dir: string) => boolean;
  language: () => 'ar' | 'en';
  /** A parent PIN is set. */
  locked: () => boolean;
  /** One try at the parent PIN (with the limit on wrong tries). */
  tryPin: (pin: string) => { ok: boolean; waitSeconds: number };
  /** Restarts the app (the game then uses the review). */
  restart: (reason: string) => void;
  /** The review changed (the main window shows the badge). */
  onChanged: () => void;
  log: (message: string) => void;
  prepare: (win: BrowserWindow) => void;
  icon: string;
}

/**
 * The "Review this pack" window and its IPC. Every decision is checked and saved at once to
 * the review file; the pack's own files are never changed.
 */
export function setUpReview(deps: ReviewDeps): { open(): void } {
  let win: BrowserWindow | undefined;
  let unlocked = false;
  let loaded: { dir: string; file: string; questions: Question[]; review: PackReview } | undefined;

  const allowed = () => !deps.locked() || unlocked;

  async function load(): Promise<ReviewData> {
    const dir = deps.packDir();
    const pack = await readReviewedPack(dir, deps.log);
    const file = reviewFileFor(dir, pack.manifest.id, deps.builtIn(dir));
    // A review found elsewhere (e.g. one that came with the pack) is saved where we write.
    const review = pack.review ?? emptyReview(pack.manifest.id);
    loaded = { dir, file, questions: pack.original, review };
    const coverage = await readCoverageIfAny(dir);
    return {
      language: deps.language(),
      manifest: pack.manifest,
      questions: pack.original,
      facts: pack.facts,
      flags: questionFlags(pack.original, pack.facts, coverage),
      review,
      reviewFile: file,
    };
  }

  /** Seconds the next PIN try must wait (after too many wrong ones). */
  let pinWait = 0;

  async function status(): Promise<ReviewStatus> {
    if (!allowed()) {
      return {
        locked: true,
        language: deps.language(),
        ...(pinWait > 0 ? { waitSeconds: pinWait } : {}),
      };
    }
    return { locked: false, data: await load() };
  }

  function save(review: PackReview) {
    if (!loaded) return;
    try {
      writeReview(loaded.file, review);
    } catch (error) {
      // A pack folder we cannot write to (a read-only drive): keep it in the app's folder.
      const fallback = reviewFileFor(loaded.dir, review.packId, true);
      deps.log(`review: could not write ${loaded.file} (${String(error)}); using ${fallback}`);
      writeReview(fallback, review);
      loaded.file = fallback;
    }
    loaded.review = review;
    deps.onChanged();
  }

  const fromOurWindow = (event: Electron.IpcMainInvokeEvent) =>
    win !== undefined && !win.isDestroyed() && event.sender.id === win.webContents.id;
  const handle = (channel: string, handler: (...args: never[]) => unknown) =>
    ipcMain.handle(channel, (event, ...args) => {
      if (!fromOurWindow(event)) throw new Error('not allowed');
      return (handler as (...a: unknown[]) => unknown)(...args);
    });
  const guard = () => {
    if (!allowed() || !loaded) throw new Error('Reviewing is locked');
    return loaded;
  };

  handle(REVIEW_IPC.status, () => status());
  handle(REVIEW_IPC.unlock, (pin: string) => {
    const result = deps.tryPin(String(pin ?? ''));
    unlocked = result.ok;
    pinWait = result.waitSeconds;
    return status();
  });
  handle(
    REVIEW_IPC.decide,
    (questionId: string, decision: ReviewDecision, edited?: unknown): DecideResult => {
      const state = guard();
      const id = String(questionId);
      const original = state.questions.find((q) => q.id === id);
      if (!original || !['keep', 'edit', 'remove', 'clear'].includes(decision)) {
        return { ok: false, problems: ['invalid'] };
      }
      let question: Question | undefined;
      if (decision === 'edit') {
        const checked = validateEdit(original, edited);
        if (!checked.ok) return checked;
        question = checked.question;
      }
      const review = recordDecision(
        state.review,
        state.questions,
        id,
        decision,
        new Date(),
        question,
      );
      save(review);
      return { ok: true, review };
    },
  );
  handle(REVIEW_IPC.setReviewer, (name: string) => {
    const state = guard();
    const review = {
      ...state.review,
      reviewer: String(name ?? '')
        .trim()
        .slice(0, 80),
    };
    save(review);
    return review;
  });
  handle(REVIEW_IPC.exportCopy, async (): Promise<ExportResult | undefined> => {
    const state = guard();
    if (!win) return undefined;
    const result = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory'],
    });
    const parent = result.filePaths[0];
    if (result.canceled || !parent) return undefined;
    const base = join(parent, `${state.review.packId}-reviewed`);
    let target = base;
    for (let n = 2; existsSync(target) && readdirSync(target).length > 0; n++) {
      target = `${base}-${n}`;
    }
    try {
      const copy = await exportReviewedPack(state.dir, target, state.review);
      deps.log(`review: exported a reviewed copy to ${target}`);
      return { ok: true, dir: target, ...copy };
    } catch (error) {
      return {
        ok: false,
        error: String(error)
          .replace(/^Error: /, '')
          .slice(0, 300),
      };
    }
  });
  handle(REVIEW_IPC.apply, () => {
    guard();
    deps.restart('teacher review applied');
  });

  return {
    open() {
      if (win && !win.isDestroyed()) {
        win.show();
        win.focus();
        return;
      }
      win = new BrowserWindow({
        width: 980,
        height: 900,
        autoHideMenuBar: true,
        backgroundColor: '#14161c',
        title: 'Game Learning: Review this pack',
        icon: deps.icon,
        webPreferences: {
          preload: join(import.meta.dirname, '../preload/review.cjs'),
          contextIsolation: true,
          sandbox: true,
        },
      });
      deps.prepare(win);
      win.on('closed', () => {
        win = undefined;
        unlocked = false;
        loaded = undefined;
      });
      if (process.env.ELECTRON_RENDERER_URL) {
        void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/review.html`);
      } else {
        void win.loadFile(join(import.meta.dirname, '../renderer/review.html'));
      }
    },
  };
}
