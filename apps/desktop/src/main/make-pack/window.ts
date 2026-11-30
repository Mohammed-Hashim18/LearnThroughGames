import { existsSync, readFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import {
  ownAiNotesFit,
  ownAiPrompt,
  ownAiReviewPrompt,
  readOwnAiAnswer,
  readOwnAiReview,
} from '@game-learning/pipeline/own-ai';
import { PdfSource } from '@game-learning/pipeline/pdf';
import { BrowserWindow, clipboard, dialog, ipcMain, safeStorage, shell } from 'electron';
import {
  type AnswerCheck,
  type ChosenFile,
  type CopyPromptResult,
  MAKE_PACK_IPC,
  type MakePackRequest,
  type MakePackResult,
  type MakePackStatus,
  type ReviewCheck,
} from '../../shared/make-pack-bridge.ts';
import { isTestMode, runMakePackJob, voiceAvailable } from './job.ts';
import { KeyStore } from './key-store.ts';
import { isInside } from './my-packs.ts';
import { checkTranslation, makeTranslation, partPrompt, translateSources } from './translate.ts';

/** Notes files above this size are surely not notes (a pack takes up to about 36 pages). */
const MAX_NOTES_CHARS = 200_000;
const KEY_PAGE = 'https://aistudio.google.com/apikey';
/** A pasted AI answer above this size is not a pack for one set of notes. */
const MAX_ANSWER_CHARS = 1_000_000;

export interface MakePackDeps {
  /** <configDir>/packs */
  packsRoot: string;
  /** <configDir>/gemini-key.bin (encrypted). */
  keyFile: string;
  language: () => 'ar' | 'en';
  locked: () => boolean;
  log: (message: string) => void;
  /** Studies a pack: saves packDir and restarts the app. */
  study: (dir: string) => void;
  /** A pack was made (the main window lists it). */
  onMade: () => void;
  /** Packs that may be translated: the studied one first, then the examples and "My packs". */
  translatable: () => { dirs: string[]; studying: string | undefined };
  /** Sets up a window like the others (text size, font). */
  prepare: (win: BrowserWindow) => void;
  icon: string;
}

/**
 * The "Make a pack from my notes" window and its IPC. The pipeline runs here, in the main
 * process: its work is waiting on Google, so the windows stay responsive.
 */
export function setUpMakePack(deps: MakePackDeps): {
  open(): void;
  /** Opens the window on "Translate a pack". */
  openTranslate(): void;
} {
  const keys = new KeyStore(deps.keyFile, safeStorage);
  let win: BrowserWindow | undefined;
  let pdfFile: string | undefined;
  let job: AbortController | undefined;

  const status = (): MakePackStatus => ({
    language: deps.language(),
    locked: deps.locked(),
    key: keys.source(),
    canSaveKey: keys.canSave(),
    voice: voiceAvailable(process.env),
    running: job !== undefined,
    testMode: isTestMode(process.env),
  });
  const fromOurWindow = (event: Electron.IpcMainInvokeEvent) =>
    win !== undefined && !win.isDestroyed() && event.sender.id === win.webContents.id;
  const handle = (channel: string, handler: (...args: never[]) => unknown) =>
    ipcMain.handle(channel, (event, ...args) => {
      if (!fromOurWindow(event)) throw new Error('not allowed');
      return (handler as (...a: unknown[]) => unknown)(...args);
    });

  handle(MAKE_PACK_IPC.status, () => status());
  handle(MAKE_PACK_IPC.chooseFile, async (): Promise<ChosenFile | undefined> => {
    if (!win) return undefined;
    const result = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: 'Notes or PDF', extensions: ['md', 'markdown', 'txt', 'pdf'] }],
    });
    const file = result.filePaths[0];
    if (result.canceled || !file) return undefined;
    const name = basename(file);
    if (extname(file).toLowerCase() === '.pdf') {
      try {
        const pages = (await PdfSource.open(file)).pageCount;
        pdfFile = file;
        return { kind: 'pdf', name, pages };
      } catch {
        return { kind: 'error', code: 'bad-file' };
      }
    }
    try {
      const text = readFileSync(file, 'utf8').replace(/^﻿/, '');
      if (text.length > MAX_NOTES_CHARS) return { kind: 'error', code: 'too-long' };
      pdfFile = undefined;
      return { kind: 'text', name, text };
    } catch {
      return { kind: 'error', code: 'bad-file' };
    }
  });
  handle(MAKE_PACK_IPC.saveKey, (key: string) => {
    if (deps.locked()) return status();
    try {
      keys.save(String(key));
      deps.log('make pack: Gemini key saved (encrypted)');
    } catch {
      // Not a key; the window says so.
    }
    return status();
  });
  handle(MAKE_PACK_IPC.clearKey, () => {
    if (!deps.locked()) keys.clear();
    deps.log('make pack: Gemini key removed');
    return status();
  });
  handle(MAKE_PACK_IPC.start, async (request: MakePackRequest): Promise<MakePackResult> => {
    if (deps.locked()) return { ok: false, code: 'locked' };
    if (job) return { ok: false, code: 'running' };
    const controller = new AbortController();
    job = controller;
    try {
      const result = await runMakePackJob(
        sanitize(request),
        pdfFile,
        { packsRoot: deps.packsRoot, keys, env: process.env, log: deps.log },
        controller.signal,
        (progress) => {
          if (win && !win.isDestroyed()) win.webContents.send(MAKE_PACK_IPC.progress, progress);
        },
      );
      if (result.ok) deps.onMade();
      return result;
    } finally {
      job = undefined;
    }
  });
  handle(MAKE_PACK_IPC.cancel, () => {
    job?.abort();
  });
  handle(MAKE_PACK_IPC.study, (dir: string) => {
    if (deps.locked()) return;
    if (!isInside(deps.packsRoot, dir) || !existsSync(join(dir, 'pack.json'))) return;
    deps.study(dir);
  });
  handle(MAKE_PACK_IPC.openFolder, (dir: string) => {
    if (isInside(deps.packsRoot, dir)) void shell.openPath(dir);
  });
  handle(MAKE_PACK_IPC.getKeyPage, () => void shell.openExternal(KEY_PAGE));
  handle(MAKE_PACK_IPC.copyPrompt, (request: MakePackRequest): CopyPromptResult => {
    const r = sanitize(request);
    // With photos the typed notes are optional (but still not too long).
    const fit = r.photos && !r.notes.trim() ? 'ok' : ownAiNotesFit(r.notes);
    if (fit !== 'ok' && !(r.photos && fit === 'too-short')) return { ok: false, code: fit };
    const audience: { grade?: number; ageRange?: string } = {};
    if (r.grade !== undefined) audience.grade = r.grade;
    if (r.ageRange) audience.ageRange = r.ageRange;
    clipboard.writeText(
      ownAiPrompt({
        notes: r.notes,
        language: r.language,
        title: r.title,
        audience,
        ...(r.photos ? { photos: true } : {}),
      }),
    );
    deps.log('make pack: prompt copied for the own-AI mode');
    return { ok: true, words: r.notes.split(/\s+/).filter(Boolean).length };
  });
  handle(MAKE_PACK_IPC.copyReviewPrompt, (request: MakePackRequest): boolean => {
    const r = sanitize({ ...request, mode: 'own-ai' });
    const read = readOwnAiAnswer(r.answer ?? '', r.language);
    if (!read.ok) return false;
    const source = [r.notes.trim(), read.pack.notes ?? ''].filter(Boolean).join('\n\n');
    clipboard.writeText(ownAiReviewPrompt(source, read.pack.questions));
    deps.log('make pack: review prompt copied for a second opinion');
    return true;
  });
  handle(
    MAKE_PACK_IPC.checkReview,
    (review: string, answer: string, language: string): ReviewCheck => {
      const read = readOwnAiAnswer(
        String(answer ?? '').slice(0, MAX_ANSWER_CHARS),
        language === 'ar' ? 'ar' : 'en',
      );
      if (!read.ok) return { ok: false, problem: 'empty', detail: '' };
      const result = readOwnAiReview(
        String(review ?? '').slice(0, MAX_ANSWER_CHARS),
        read.pack.questions,
      );
      if (!result.ok) return result;
      const high = result.issues.filter((i) => i.severity === 'high').length;
      return { ok: true, high, low: result.issues.length - high };
    },
  );
  // "Translate a pack": only packs from the offered list, checked again on every call.
  const offered = async (dir: unknown) => {
    const { dirs, studying } = deps.translatable();
    const sources = await translateSources(dirs, studying);
    return sources.find((s) => s.dir === dir);
  };
  handle(MAKE_PACK_IPC.translateSources, () => {
    const { dirs, studying } = deps.translatable();
    return translateSources(dirs, studying);
  });
  handle(MAKE_PACK_IPC.translateCopy, async (dir: string, part: number) => {
    const source = await offered(dir);
    if (!source) return false;
    const prompt = await partPrompt(source.dir, Number(part));
    if (!prompt) return false;
    clipboard.writeText(prompt);
    deps.log(`translate: prompt part ${part}/${source.parts} copied (${source.title})`);
    return true;
  });
  handle(MAKE_PACK_IPC.translateCheck, async (dir: string, answers: string[]) => {
    const source = await offered(dir);
    if (!source) return { ok: false, problem: 'unknown-pack', detail: '' };
    return checkTranslation(source.dir, answers);
  });
  handle(MAKE_PACK_IPC.translateMake, async (dir: string, answers: string[]) => {
    if (deps.locked()) return { ok: false, code: 'locked' };
    const source = await offered(dir);
    if (!source) return { ok: false, code: 'unknown-pack' };
    try {
      const result = await makeTranslation(source.dir, answers, deps.packsRoot);
      if (result.ok) {
        deps.log(`translate: made ${result.dir} (${result.questions} questions)`);
        deps.onMade();
      }
      return result;
    } catch (error) {
      deps.log(`translate: failed: ${(error as Error).message}`);
      return { ok: false, code: 'failed' };
    }
  });
  handle(MAKE_PACK_IPC.checkAnswer, (answer: string, language: string): AnswerCheck => {
    const read = readOwnAiAnswer(
      String(answer ?? '').slice(0, MAX_ANSWER_CHARS),
      language === 'ar' ? 'ar' : 'en',
    );
    if (!read.ok) return read;
    const { facts, lessons, questions, skipped, notes } = read.pack;
    return {
      ok: true,
      facts: facts.length,
      lessons: lessons.length,
      questions: questions.length,
      leftOut: skipped,
      notesWords: notes ? notes.split(/\s+/).filter(Boolean).length : 0,
    };
  });

  const open = (view: '' | 'translate') => {
    if (win && !win.isDestroyed()) {
      void win.webContents.executeJavaScript(`location.hash = ${JSON.stringify(view)}`);
      win.show();
      win.focus();
      return;
    }
    win = new BrowserWindow({
      width: 780,
      height: 900,
      autoHideMenuBar: true,
      backgroundColor: '#14161c',
      title: 'Game Learning: Make a pack',
      icon: deps.icon,
      webPreferences: {
        preload: join(import.meta.dirname, '../preload/make-pack.cjs'),
        contextIsolation: true,
        sandbox: true,
      },
    });
    deps.prepare(win);
    // Closing the window stops a pack being made (nothing half-made is kept).
    win.on('closed', () => {
      job?.abort();
      win = undefined;
      pdfFile = undefined;
    });
    if (process.env.ELECTRON_RENDERER_URL) {
      void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/make-pack.html#${view}`);
    } else {
      void win.loadFile(join(import.meta.dirname, '../renderer/make-pack.html'), { hash: view });
    }
  };
  return { open: () => open(''), openTranslate: () => open('translate') };
}

/** The form comes from our own page, but its values still get checked. */
function sanitize(request: MakePackRequest): MakePackRequest {
  const grade = Number(request.grade);
  return {
    title: String(request.title ?? '').slice(0, 80),
    language: request.language === 'ar' ? 'ar' : 'en',
    ...(Number.isInteger(grade) && grade >= 1 && grade <= 12 ? { grade } : {}),
    ...(request.ageRange ? { ageRange: String(request.ageRange).slice(0, 20) } : {}),
    notes: String(request.notes ?? '').slice(0, MAX_NOTES_CHARS),
    usePdf: request.usePdf === true,
    ...(request.key ? { key: String(request.key) } : {}),
    voice: request.voice === true,
    ...(request.mode === 'own-ai'
      ? {
          mode: 'own-ai' as const,
          answer: String(request.answer ?? '').slice(0, MAX_ANSWER_CHARS),
          ...(request.review ? { review: String(request.review).slice(0, MAX_ANSWER_CHARS) } : {}),
          ...(request.photos === true ? { photos: true } : {}),
        }
      : {}),
  };
}
