import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from '@game-learning/protocol/discovery';
import { z } from 'zod';

/**
 * The player's own settings templates: saved from the settings window, shared as files
 * (a teacher sends one to a class). Stored in <config>/templates/<id>.json, for every player
 * on this PC. Ids start with "my-" so they never clash with built-in templates.
 */
export const OwnTemplate = z.object({
  /** File format, for later changes. */
  gameLearningTemplate: z.literal(1),
  name: z.string().min(1).max(60),
  description: z.string().max(200).optional(),
  settings: z.record(z.string(), z.unknown()),
});
export type OwnTemplate = z.infer<typeof OwnTemplate>;

const ID = /^my-[a-z0-9-]{1,50}$/;
const dir = () => join(configDir(), 'templates');

export function readOwnTemplate(id: string): OwnTemplate | undefined {
  if (!ID.test(id)) return undefined;
  try {
    const parsed = OwnTemplate.safeParse(
      JSON.parse(readFileSync(join(dir(), `${id}.json`), 'utf8')),
    );
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export function listOwnTemplates(): { id: string; name: string; description?: string }[] {
  if (!existsSync(dir())) return [];
  return readdirSync(dir())
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -'.json'.length))
    .flatMap((id) => {
      const t = readOwnTemplate(id);
      return t
        ? [{ id, name: t.name, ...(t.description ? { description: t.description } : {}) }]
        : [];
    });
}

/** Saves settings as a template (never the pack folder or the template choice). Returns its id. */
export function saveOwnTemplate(
  name: string,
  settings: Record<string, unknown>,
  description?: string,
): string {
  // Live voice is never shared: whoever uses the template agrees to it themselves.
  const {
    packDir: _pack,
    preset: _preset,
    liveVoice: _live,
    liveVoiceAgreed: _agreed,
    liveVoiceServer: _server,
    ...values
  } = settings;
  const template: OwnTemplate = {
    gameLearningTemplate: 1,
    name: name.trim().slice(0, 60) || 'My template',
    ...(description ? { description: description.slice(0, 200) } : {}),
    settings: values,
  };
  const base = `my-${
    template.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'template'
  }`;
  let id = base;
  for (let n = 2; existsSync(join(dir(), `${id}.json`)); n++) id = `${base}-${n}`;
  mkdirSync(dir(), { recursive: true });
  writeFileSync(join(dir(), `${id}.json`), `${JSON.stringify(template, null, 2)}\n`);
  return id;
}

/** Reads a template file someone shared; throws with a readable message if it is not one. */
export function importTemplateFile(file: string): string {
  const parsed = OwnTemplate.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (!parsed.success) throw new Error('This file is not a Game Learning settings template.');
  return saveOwnTemplate(parsed.data.name, parsed.data.settings, parsed.data.description);
}

export function exportTemplateFile(id: string, file: string): void {
  const template = readOwnTemplate(id);
  if (!template) throw new Error(`No template "${id}"`);
  writeFileSync(file, `${JSON.stringify(template, null, 2)}\n`);
}
