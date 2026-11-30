import { mkdir, readdir } from 'node:fs/promises';
import { Pack } from '@game-learning/content/fs';
import { renderLesson } from './render.ts';
import type { PackContent } from './translate.ts';

/** Reads what a translation needs from a pack folder (lessons are optional). */
export async function readPackContent(dir: string): Promise<PackContent> {
  const pack = new Pack(dir);
  const [manifest, facts, lessons, questions] = await Promise.all([
    pack.manifest(),
    pack.has('facts.json') ? pack.readFacts() : Promise.resolve([]),
    pack.readLessons(),
    pack.readQuestions(),
  ]);
  return { manifest, facts, lessons, questions };
}

/**
 * Writes a translated pack into an empty (or new) folder. No audio (it was in the other language)
 * and no source pages: the translation is made from the pack, not from the book.
 */
export async function writeTranslatedPack(dir: string, content: PackContent): Promise<void> {
  await mkdir(dir, { recursive: true });
  if ((await readdir(dir)).length > 0) throw new Error(`${dir} is not empty`);
  const pack = new Pack(dir);
  await pack.writeManifest(content.manifest);
  if (content.facts.length) await pack.writeFacts(content.facts);
  for (const lesson of content.lessons) {
    await pack.writeLesson(lesson, renderLesson(lesson, content.manifest.language));
  }
  await pack.writeQuestions(content.questions);
}
