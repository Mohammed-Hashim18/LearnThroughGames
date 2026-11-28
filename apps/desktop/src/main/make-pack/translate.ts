import { existsSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  otherLanguage,
  type PackContent,
  type PackLanguage,
  readTranslation,
  translatedId,
  translationParts,
  translationPrompt,
} from '@game-learning/pipeline/translate';
import { readPackContent, writeTranslatedPack } from '@game-learning/pipeline/translate-files';
import type {
  TranslateCheck,
  TranslateResult,
  TranslateSource,
} from '../../shared/make-pack-bridge.ts';
import { UNFINISHED_PREFIX } from './my-packs.ts';

/** A pasted answer above this size is not a translation of one pack part. */
const MAX_ANSWER_CHARS = 1_000_000;

const languageOf = (pack: PackContent): PackLanguage =>
  pack.manifest.language.startsWith('ar') ? 'ar' : 'en';

/**
 * The packs that can be translated, from candidate folders (the studied pack first). Folders
 * that are not readable packs, or have no questions, are skipped; the same pack is listed once.
 */
export async function translateSources(
  dirs: string[],
  studying: string | undefined,
): Promise<TranslateSource[]> {
  const seen = new Set<string>();
  const sources: TranslateSource[] = [];
  for (const dir of dirs) {
    const key = resolve(dir).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const pack = await readPackContent(dir);
      if (pack.questions.length === 0) continue;
      const language = languageOf(pack);
      sources.push({
        dir,
        title: pack.manifest.title,
        language,
        to: otherLanguage(language),
        questions: pack.questions.length,
        parts: translationParts(pack).length,
        studying: studying !== undefined && resolve(studying).toLowerCase() === key,
      });
    } catch {
      // Not a pack, or a broken one: not offered.
    }
  }
  return sources;
}

/** The prompt for one part of a pack (1-based), or undefined for a part that does not exist. */
export async function partPrompt(dir: string, part: number): Promise<string | undefined> {
  const pack = await readPackContent(dir);
  const parts = translationParts(pack);
  const chosen = parts[part - 1];
  if (!chosen) return undefined;
  const from = languageOf(pack);
  return translationPrompt(chosen, from, otherLanguage(from));
}

const clean = (answers: unknown): string[] =>
  Array.isArray(answers) ? answers.map((a) => String(a ?? '').slice(0, MAX_ANSWER_CHARS)) : [];

async function read(dir: string, answers: unknown) {
  const pack = await readPackContent(dir);
  const to = otherLanguage(languageOf(pack));
  const parts = translationParts(pack).length;
  const list = clean(answers).slice(0, parts);
  while (list.length < parts) list.push('');
  return { pack, to, result: readTranslation(list, pack, to) };
}

export async function checkTranslation(dir: string, answers: unknown): Promise<TranslateCheck> {
  const { result } = await read(dir, answers);
  if (!result.ok) return result;
  return { ok: true, questions: result.pack.questions.length, leftOut: result.skipped };
}

/**
 * Writes the translated pack into <packsRoot>/<id>/ (the original's id with the other
 * language; "-2", "-3"… when taken). Written into a hidden folder first, so a half pack is
 * never listed.
 */
export async function makeTranslation(
  dir: string,
  answers: unknown,
  packsRoot: string,
): Promise<TranslateResult> {
  const { pack: original, to, result } = await read(dir, answers);
  if (!result.ok)
    return { ok: false, code: 'bad-answer', detail: `${result.problem} ${result.detail}`.trim() };
  const base = translatedId(original.manifest.id, to);
  let id = base;
  for (let n = 2; existsSync(join(packsRoot, id)); n++) id = `${base}-${n}`;
  const target = join(packsRoot, id);
  const temp = join(packsRoot, `${UNFINISHED_PREFIX}${id}`);
  const pack = { ...result.pack, manifest: { ...result.pack.manifest, id } };
  await writeTranslatedPack(temp, pack);
  renameSync(temp, target);
  return {
    ok: true,
    dir: target,
    title: pack.manifest.title,
    language: to,
    questions: pack.questions.length,
    leftOut: result.skipped,
  };
}
