import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { PackManifest, Question, type ReviewBadge, reviewBadge } from '@game-learning/content';
import { findReviewFile, readReview } from '@game-learning/hub';
import type { MyPack } from '../../shared/make-pack-bridge.ts';

/** Packs being made live in a dot-folder until they are finished, so a half pack is never listed. */
export const UNFINISHED_PREFIX = '.making-';

/**
 * The packs made on this PC: <configDir>/packs/<id>/, newest first. Broken folders are skipped
 * (the list must never stop the main window from opening).
 */
export function listMyPacks(root: string): MyPack[] {
  if (!existsSync(root)) return [];
  const packs: MyPack[] = [];
  for (const name of readdirSync(root)) {
    if (name.startsWith('.')) continue;
    const dir = join(root, name);
    try {
      const manifest = JSON.parse(readFileSync(join(dir, 'pack.json'), 'utf8')) as {
        id?: string;
        title?: string;
        language?: string;
        units?: { lessons?: unknown[] }[];
      };
      const questions = existsSync(join(dir, 'questions.json'))
        ? (JSON.parse(readFileSync(join(dir, 'questions.json'), 'utf8')) as unknown[]).length
        : 0;
      packs.push({
        dir,
        id: manifest.id ?? name,
        title: manifest.title ?? name,
        language: manifest.language ?? 'en',
        lessons: (manifest.units ?? []).reduce((n, u) => n + (u.lessons?.length ?? 0), 0),
        questions,
        made: statSync(join(dir, 'pack.json')).mtime.toISOString(),
        ...badgeOf(dir),
      });
    } catch {
      // Not a pack, or a broken one.
    }
  }
  return packs.sort((a, b) => b.made.localeCompare(a.made));
}

/** The pack's "Checked by a teacher" badge, when it was reviewed at all. */
function badgeOf(dir: string): { review?: ReviewBadge } {
  try {
    const manifest = PackManifest.parse(JSON.parse(readFileSync(join(dir, 'pack.json'), 'utf8')));
    const questions = Question.array().parse(
      JSON.parse(readFileSync(join(dir, 'questions.json'), 'utf8')),
    );
    const file = findReviewFile(dir, manifest.id);
    const review = file ? readReview(file, manifest.id) : undefined;
    const badge = reviewBadge(questions, review, manifest);
    return badge.state === 'none' ? {} : { review: badge };
  } catch {
    return {};
  }
}

/** True when `dir` is a folder inside `root` (not root itself, not outside via ".."). */
export function isInside(root: string, dir: string): boolean {
  const rel = relative(resolve(root), resolve(dir));
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/**
 * A pack id (lowercase letters, digits, dashes) from the title and the time, e.g.
 * "the-water-cycle-20261126-2054". Titles without Latin letters (Arabic) give "pack-…".
 */
export function packId(title: string, now: Date): string {
  const slug = title
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/, '');
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${slug || 'pack'}-${stamp}`;
}

/** Removes packs a closed app left half made. */
export function cleanUnfinished(root: string): void {
  if (!existsSync(root)) return;
  for (const name of readdirSync(root)) {
    if (name.startsWith(UNFINISHED_PREFIX)) {
      rmSync(join(root, name), { recursive: true, force: true });
    }
  }
}
