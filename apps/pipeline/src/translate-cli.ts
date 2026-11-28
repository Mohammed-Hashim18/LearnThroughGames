#!/usr/bin/env -S npx tsx
// Translate a pack with your own AI chat, from the command line:
//   pnpm --filter @game-learning/pipeline translate -p <pack>            → writes the prompt(s)
//   pnpm --filter @game-learning/pipeline translate -p <pack> -a a1.txt  → writes the new pack
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Command } from 'commander';
import {
  otherLanguage,
  type PackLanguage,
  readTranslation,
  translatedId,
  translationParts,
  translationPrompt,
} from './translate.ts';
import { readPackContent, writeTranslatedPack } from './translate-files.ts';

const here = (p: string) => resolve(process.env.INIT_CWD ?? process.cwd(), p);

await new Command()
  .name('gl-translate')
  .description('Translate a content pack (Arabic <-> English) with any AI chat, no key needed')
  .requiredOption('-p, --pack <dir>', 'the pack to translate')
  .option('-t, --to <language>', 'ar or en (default: the other language)')
  .option('-a, --answers <files...>', "the chat's answers, one file per part, in order")
  .option('-o, --out <dir>', 'folder for the new pack (default: next to the pack, <id>-<to>)')
  .action(async (opts: { pack: string; to?: string; answers?: string[]; out?: string }) => {
    const dir = here(opts.pack);
    const content = await readPackContent(dir);
    const from: PackLanguage = content.manifest.language.startsWith('ar') ? 'ar' : 'en';
    const to = (opts.to as PackLanguage | undefined) ?? otherLanguage(from);
    if (to !== 'ar' && to !== 'en') throw new Error('--to must be ar or en');
    const parts = translationParts(content);
    if (!opts.answers) {
      for (const part of parts) {
        const file = here(`translate-${content.manifest.id}-part${part.index}.txt`);
        await writeFile(file, translationPrompt(part, from, to), 'utf8');
        console.log(`part ${part.index}/${part.total}: ${file}`);
      }
      console.log(
        'Paste each part into your AI chat, save each answer to a file, then run again with -a.',
      );
      return;
    }
    if (opts.answers.length !== parts.length) {
      throw new Error(`expected ${parts.length} answer file(s), got ${opts.answers.length}`);
    }
    const answers = await Promise.all(opts.answers.map((f) => readFile(here(f), 'utf8')));
    const read = readTranslation(answers, content, to);
    if (!read.ok) throw new Error(`the answer cannot be used: ${read.problem} ${read.detail}`);
    const out = opts.out ? here(opts.out) : join(dir, '..', translatedId(content.manifest.id, to));
    await writeTranslatedPack(out, read.pack);
    console.log(`wrote ${out}: ${read.pack.questions.length} questions`);
    if (read.skipped.length) console.log(`left out: ${read.skipped.join('; ')}`);
  })
  .parseAsync();
