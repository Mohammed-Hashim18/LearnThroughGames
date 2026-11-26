import { Fact, Lesson, PackManifest, Question } from '@game-learning/content';
import { z } from 'zod';
import type { RawPack } from '../packs.ts';
import { browserStorage, type KeyValueStorage } from '../store.ts';

/**
 * Where "make your own pack" keeps things in the browser:
 * - the last generated pack, in localStorage, so a reload can play it again;
 * - the visitor's Gemini key, in sessionStorage only (gone when the tab closes), never in
 *   localStorage and never sent anywhere but to Google's API.
 */

export const PACK_KEY = 'game-learning:demo-own-pack';
export const API_KEY_KEY = 'game-learning:gemini-key';

const Saved = z.object({
  version: z.literal(1),
  savedAt: z.string(),
  pack: z.object({
    manifest: PackManifest,
    facts: z.array(Fact),
    lessons: z.array(Lesson),
    questions: z.array(z.unknown()),
  }),
});

export function savePack(pack: RawPack, storage = browserStorage()): void {
  if (!storage) return;
  try {
    // The previous pack's progress is of no use any more.
    const previous = loadPack(storage);
    if (previous && previous.manifest.id !== pack.manifest.id) {
      storage.removeItem(`game-learning:progress:${previous.manifest.id}`);
    }
    storage.setItem(
      PACK_KEY,
      JSON.stringify({ version: 1, savedAt: new Date().toISOString(), pack }),
    );
  } catch {
    // Storage full or blocked: the pack still plays now, it just will not survive a reload.
  }
}

/** The last generated pack, checked again with the schemas; undefined if none or unreadable. */
export function loadPack(storage = browserStorage()): RawPack | undefined {
  try {
    const raw = storage?.getItem(PACK_KEY);
    if (!raw) return undefined;
    const saved = Saved.safeParse(JSON.parse(raw));
    if (!saved.success) return undefined;
    const questions = saved.data.pack.questions.flatMap((q) => {
      const parsed = Question.safeParse(q);
      return parsed.success ? [parsed.data] : [];
    });
    if (questions.length === 0) return undefined;
    return { ...saved.data.pack, questions };
  } catch {
    return undefined;
  }
}

function sessionStore(): KeyValueStorage | undefined {
  try {
    return globalThis.sessionStorage;
  } catch {
    return undefined;
  }
}

export function loadApiKey(storage = sessionStore()): string {
  try {
    return storage?.getItem(API_KEY_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveApiKey(key: string, storage = sessionStore()): void {
  try {
    if (key.trim()) storage?.setItem(API_KEY_KEY, key.trim());
    else storage?.removeItem(API_KEY_KEY);
  } catch {
    // Not kept: the visitor types it again after a reload.
  }
}
