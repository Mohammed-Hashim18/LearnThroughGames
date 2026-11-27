import type { Fact, Lesson, PackManifest, Question } from '@game-learning/content';
import type { Lang } from '@game-learning/locales';

/** What the demo needs from a content pack (the same files the desktop app reads). */
export interface DemoPack {
  id: string;
  title: string;
  language: string;
  questions: Question[];
  lessons: Lesson[];
  facts: { id: string; statement: string; lessonId: string }[];
  /** Question ids that have a voice file (only when built with DEMO_AUDIO=1). */
  audio: ReadonlySet<string>;
  /** Folder name under content/examples, for the audio address. */
  folder: string;
}

/** The example pack for each language: Arabic animals, English solar system. */
export const PACK_FOLDER: Record<Lang, string> = {
  ar: 'arabic-animals',
  en: 'solar-system',
};

/** A pack's files, in memory. */
export interface RawPack {
  manifest: PackManifest;
  questions: Question[];
  facts: Fact[];
  lessons: Lesson[];
}

/**
 * Packs are bundled at build time (each language in its own chunk, loaded when chosen). The
 * files are the repository's example packs, validated by the content package's tests.
 */
const loaders: Record<Lang, () => Promise<RawPack>> = {
  ar: async () => {
    const [manifest, questions, facts] = await Promise.all([
      import('../../../content/examples/arabic-animals/pack.json'),
      import('../../../content/examples/arabic-animals/questions.json'),
      import('../../../content/examples/arabic-animals/facts.json'),
    ]);
    const lessons = import.meta.glob<Lesson>(
      '../../../content/examples/arabic-animals/lessons/*.json',
      { import: 'default' },
    );
    return {
      manifest: manifest.default as unknown as PackManifest,
      questions: questions.default as unknown as Question[],
      facts: facts.default as unknown as Fact[],
      lessons: await Promise.all(Object.values(lessons).map((load) => load())),
    };
  },
  en: async () => {
    const [manifest, questions, facts] = await Promise.all([
      import('../../../content/examples/solar-system/pack.json'),
      import('../../../content/examples/solar-system/questions.json'),
      import('../../../content/examples/solar-system/facts.json'),
    ]);
    return {
      manifest: manifest.default as unknown as PackManifest,
      questions: questions.default as unknown as Question[],
      facts: facts.default as unknown as Fact[],
      lessons: [],
    };
  },
};

/**
 * Packs without written lessons (the small solar-system sample) still get a lesson at benches:
 * one short "remember" part per fact, under the pack's own lesson title. Only the pack's facts
 * are used, nothing is made up.
 */
export function lessonsFromFacts(manifest: PackManifest, facts: Fact[]): Lesson[] {
  const titles = new Map(
    manifest.units.flatMap((unit) => unit.lessons.map((l) => [l.id, l.title] as const)),
  );
  const byLesson = new Map<string, Fact[]>();
  for (const fact of facts) {
    byLesson.set(fact.lessonId, [...(byLesson.get(fact.lessonId) ?? []), fact]);
  }
  return [...byLesson].map(([lessonId, lessonFacts]) => ({
    id: lessonId,
    unitId: lessonFacts[0]?.unitId ?? 'u1',
    sourceLessonId: lessonId,
    title: titles.get(lessonId) ?? manifest.title,
    keyWords: [],
    sections: lessonFacts.map((fact) => ({
      kind: 'remember' as const,
      title: titles.get(lessonId) ?? manifest.title,
      body: fact.statement,
      factIds: [fact.id],
    })),
  }));
}

export function toDemoPack(
  raw: RawPack,
  folder: string,
  audio: ReadonlySet<string> = new Set(),
): DemoPack {
  const lessons = raw.lessons.length > 0 ? raw.lessons : lessonsFromFacts(raw.manifest, raw.facts);
  return {
    id: raw.manifest.id,
    // Example titles look like "Example: X (from notes)"; the demo shows the subject only.
    title: raw.manifest.title
      .replace(/^(Example|مثال)\s*:\s*/, '')
      .replace(/\s*\((from notes|من ملاحظات)\)\s*$/, ''),
    language: raw.manifest.language,
    questions: raw.questions,
    lessons,
    facts: raw.facts.map(({ id, statement, lessonId }) => ({ id, statement, lessonId })),
    audio,
    folder,
  };
}

export async function loadPack(lang: Lang): Promise<DemoPack> {
  const folder = PACK_FOLDER[lang];
  const { audio } = await import('virtual:demo-audio');
  return toDemoPack(await loaders[lang](), folder, new Set(audio[folder] ?? []));
}

/** Where a question's voice file is served from, when the build includes it. */
export function audioUrl(pack: DemoPack, questionId: string): string | undefined {
  return pack.audio.has(questionId)
    ? `${import.meta.env.BASE_URL}audio/${pack.folder}/${questionId}.wav`
    : undefined;
}
