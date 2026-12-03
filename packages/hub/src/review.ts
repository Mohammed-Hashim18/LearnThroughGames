import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  applyReview,
  type CoverageReport,
  decisionFor,
  type Fact,
  type PackManifest,
  PackReview,
  type Question,
  type ReviewBadge,
  reviewBadge,
  reviewedCopy,
} from '@game-learning/content';
import { Pack } from '@game-learning/content/fs';
import { configDir } from '@game-learning/protocol/discovery';

/** The review file inside a pack folder. */
export const REVIEW_FILE = 'review.json';

/** Where reviews of built-in packs (which may be read-only) are kept: <config>/reviews/<id>.json. */
export function userReviewFile(packId: string): string {
  return join(configDir(), 'reviews', `${packId}.json`);
}

/**
 * Where to save a pack's review: next to the pack (review.json in its folder), or in the
 * app's folder for built-in packs.
 */
export function reviewFileFor(packDir: string, packId: string, builtIn: boolean): string {
  return builtIn ? userReviewFile(packId) : join(packDir, REVIEW_FILE);
}

/**
 * The review file that applies to a pack, if there is one. The app's own copy first: it is
 * where reviews of built-in packs are saved, so a review.json that came inside such a pack's
 * folder must not hide the teacher's decisions.
 */
export function findReviewFile(packDir: string, packId: string): string | undefined {
  const own = userReviewFile(packId);
  if (existsSync(own)) return own;
  const inPack = join(packDir, REVIEW_FILE);
  return existsSync(inPack) ? inPack : undefined;
}

/**
 * Reads a review file. A broken file, or the review of another pack, is ignored (the pack
 * is then used as it is) and reported through `log`.
 */
export function readReview(
  file: string,
  packId: string,
  log: (message: string) => void = () => {},
): PackReview | undefined {
  try {
    const review = PackReview.parse(JSON.parse(readFileSync(file, 'utf8')));
    if (review.packId !== packId) {
      log(`review: ${file} is for pack ${review.packId}, not ${packId}; ignored`);
      return undefined;
    }
    return review;
  } catch (error) {
    log(`review: could not read ${file} (${String(error).slice(0, 200)}); ignored`);
    return undefined;
  }
}

export function writeReview(file: string, review: PackReview): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(PackReview.parse(review), null, 2)}\n`, 'utf8');
}

export interface ReviewedPack {
  manifest: PackManifest;
  /** The pack's own questions, as in questions.json. */
  original: Question[];
  /** The questions to ask: the review applied. */
  questions: Question[];
  /** Questions the teacher edited: their recorded audio reads the old text. */
  edited: ReadonlySet<string>;
  facts: Fact[];
  review: PackReview | undefined;
  reviewFile: string | undefined;
  badge: ReviewBadge;
}

/** Reads a pack with its teacher review applied. */
export async function readReviewedPack(
  packDir: string,
  log?: (message: string) => void,
): Promise<ReviewedPack> {
  const pack = new Pack(packDir);
  const manifest = await pack.manifest();
  const original = await pack.readQuestions();
  const facts = pack.has('facts.json') ? await pack.readFacts() : [];
  const reviewFile = findReviewFile(packDir, manifest.id);
  const review = reviewFile ? readReview(reviewFile, manifest.id, log) : undefined;
  let questions = applyReview(original, review);
  // Every question removed: a pack with nothing to ask cannot run, so ask them all instead.
  if (questions.length === 0 && original.length > 0) {
    log?.(`review: ${reviewFile} removes every question; ignored`);
    questions = original;
  }
  const edited = new Set(
    questions === original
      ? []
      : original
          .filter((q) => {
            const entry = decisionFor(review, q);
            return entry?.decision === 'edited' && entry.question !== undefined;
          })
          .map((q) => q.id),
  );
  return {
    manifest,
    original,
    questions,
    edited,
    facts,
    review,
    reviewFile,
    badge: reviewBadge(original, review, manifest),
  };
}

/** The pipeline's check results, when the pack has them (coverage.json). */
export async function readCoverageIfAny(packDir: string): Promise<CoverageReport | undefined> {
  const pack = new Pack(packDir);
  if (!pack.has('coverage.json')) return undefined;
  try {
    return await pack.readCoverage();
  } catch {
    return undefined;
  }
}

/**
 * Writes a reviewed copy of a pack into `target` (a new or empty folder): every file of the
 * pack, with the teacher's questions and, when all were reviewed, the badge in pack.json.
 * The review file itself is not copied, and the audio of edited or removed questions is left
 * out (it would read the old text).
 */
export async function exportReviewedPack(
  packDir: string,
  target: string,
  review: PackReview,
  now = new Date(),
): Promise<{ questions: number; badge: boolean }> {
  if (existsSync(target) && readdirSync(target).length > 0) {
    throw new Error(`${target} is not empty`);
  }
  const source = new Pack(packDir);
  const manifest = await source.manifest();
  const original = await source.readQuestions();
  const copy = reviewedCopy(manifest, original, review, now);
  cpSync(packDir, target, {
    recursive: true,
    filter: (path) => resolve(path) !== source.path(REVIEW_FILE),
  });
  const out = new Pack(target);
  await out.writeManifest(copy.manifest);
  await out.writeQuestions(copy.questions);
  for (const [id, entry] of Object.entries(review.questions)) {
    if (entry.decision === 'keep') continue;
    rmSync(out.path('audio', `${id}.wav`), { force: true });
  }
  return { questions: copy.questions.length, badge: copy.manifest.review !== undefined };
}
