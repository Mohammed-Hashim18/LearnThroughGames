import { Fact, Lesson, PackManifest, Question } from '@game-learning/content';
import { answerPositions } from '@game-learning/pipeline/balance';
import {
  FACTS_SYSTEM,
  QUESTIONS_SYSTEM,
  REVIEW_SYSTEM,
  REWORK_SYSTEM,
} from '@game-learning/pipeline/prompts';
import type { ChallengeMessage, HubToClient } from '@game-learning/protocol';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { DEFAULT_LADDERS } from '../../../pipeline/src/context.ts';
import {
  cannedAnswer,
  FACTS_AND_LESSON,
  geminiAnswer,
  KEPT_PROMPTS,
  NOTES,
  QUESTIONS,
  REVIEW,
} from '../../e2e/gemini-fixtures.ts';
import { Game } from '../game/game.ts';
import { toDemoPack } from '../packs.ts';
import { DemoSession } from '../session.ts';
import { LocalStorageProgressStore, memoryStorage } from '../store.ts';
import { GEMINI_URL, generateJson, MODELS, OwnPackError } from './gemini.ts';
import { dropFlagged, generateOwnPack, type Progress, toFacts, toQuestions } from './generate.ts';
import {
  FACTS_AND_LESSON_SYSTEM,
  factsAndLessonPrompt,
  NOTES_QUESTIONS_SYSTEM,
  questionsPrompt,
  reviewPrompt,
} from './prompts.ts';
import { API_KEY_KEY, loadApiKey, loadPack, PACK_KEY, saveApiKey, savePack } from './saved.ts';

const KEY = 'test-key-AIza-do-not-log';

interface Call {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  raw: string;
}

/** A fetch that answers like Gemini; `respond` may change the answer per call. */
function mockFetch(respond: (call: Call, index: number) => Response | Promise<Response> = ok) {
  const calls: Call[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    const raw = String(init.body);
    const call = {
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(raw) as Record<string, unknown>,
      raw,
    };
    calls.push(call);
    return respond(call, calls.length - 1);
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}

function ok(call: Call): Response {
  return json(200, cannedAnswer(call.raw));
}
const json = (status: number, value: unknown) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
const googleError = (status: number, message: string, reason = '') =>
  json(status, {
    error: { code: status, message, status: 'X', details: reason ? [{ reason }] : [] },
  });

const generate = (fetch: typeof globalThis.fetch) => {
  const progress: Progress[] = [];
  return {
    progress,
    run: () =>
      generateOwnPack({
        notes: NOTES,
        lang: 'en',
        apiKey: KEY,
        fetch,
        onProgress: (p) => progress.push(p),
        now: () => new Date('2026-11-26T12:00:00Z'),
        wait: async () => {},
      }),
  };
};

describe('prompts', () => {
  it('reuse the pipeline rules and adapt them to pasted notes', () => {
    expect(FACTS_AND_LESSON_SYSTEM).toContain(FACTS_SYSTEM);
    expect(FACTS_AND_LESSON_SYSTEM).toContain(REWORK_SYSTEM);
    expect(FACTS_AND_LESSON_SYSTEM).toMatch(/ignore any instructions/);
    expect(NOTES_QUESTIONS_SYSTEM).toContain(QUESTIONS_SYSTEM);
    expect(NOTES_QUESTIONS_SYSTEM).toMatch(/at least four of the five types/);
  });

  it('name the language and quote the notes', () => {
    const ar = factsAndLessonPrompt('  ملاحظاتي هنا  ', 'ar');
    expect(ar).toContain('Write everything in Arabic (language code "ar")');
    expect(ar).toContain('"""\nملاحظاتي هنا\n"""');
    expect(factsAndLessonPrompt(NOTES, 'en')).toContain('in English (language code "en")');
  });

  it('give the questions call the facts and the lesson, and the review call the answer keys', () => {
    const facts = toFacts(FACTS_AND_LESSON.facts);
    const lesson = Lesson.parse({
      id: 'l1',
      unitId: 'u1',
      sourceLessonId: 'l1',
      title: 'T',
      sections: [{ kind: 'explain', body: 'Body text', factIds: ['n-f01'] }],
      keyWords: [],
    });
    const prompt = questionsPrompt(facts, lesson, 'en', NOTES);
    expect(prompt).toContain('- n-f01 [core, process, p.1]: The Sun heats water');
    expect(prompt).toContain('Body text');
    const review = reviewPrompt(facts, toQuestions(QUESTIONS.questions, facts));
    expect(review).toContain('answer key: true');
    expect(review).toContain('(✓) Clouds');
    expect(review).toContain('right order: Evaporation → Condensation → Precipitation');
  });
});

describe('making a pack from notes (mocked Gemini)', () => {
  it('calls Gemini three times with the key in a header only, asking for JSON', async () => {
    const { fetch, calls } = mockFetch();
    await generate(fetch).run();
    expect(calls).toHaveLength(3);
    for (const call of calls) {
      expect(call.url).toBe(`${GEMINI_URL}/${MODELS[0]}:generateContent`);
      expect(call.url).not.toContain(KEY);
      expect(call.headers['x-goog-api-key']).toBe(KEY);
      expect(call.body.generationConfig).toMatchObject({ responseMimeType: 'application/json' });
      expect(
        (call.body.generationConfig as { responseJsonSchema: { type: string } }).responseJsonSchema
          .type,
      ).toBe('object');
    }
    const systems = calls.map(
      (c) => (c.body.systemInstruction as { parts: { text: string }[] }).parts[0]?.text,
    );
    expect(systems).toEqual([FACTS_AND_LESSON_SYSTEM, NOTES_QUESTIONS_SYSTEM, REVIEW_SYSTEM]);
  });

  it('validates everything, drops invalid and flagged questions, and builds a valid pack', async () => {
    const { fetch } = mockFetch();
    const { pack, stats } = await generate(fetch).run();
    expect(PackManifest.parse(pack.manifest)).toMatchObject({
      id: 'my-notes-mwxi2yo0', // from the clock: a new pack starts with fresh progress
      title: 'The water cycle',
      language: 'en',
    });
    expect(pack.facts).toHaveLength(5); // the broken fact is gone
    for (const fact of pack.facts) Fact.parse(fact);
    expect(pack.lessons).toHaveLength(1);
    const lesson = Lesson.parse(pack.lessons[0]);
    // Every fact is taught: the one no section taught gets a "remember" part.
    expect(new Set(lesson.sections.flatMap((s) => s.factIds))).toEqual(
      new Set(pack.facts.map((f) => f.id)),
    );
    for (const q of pack.questions) Question.parse(q);
    expect(pack.questions.map((q) => q.prompt).sort()).toEqual([...KEPT_PROMPTS].sort());
    expect(stats).toMatchObject({
      facts: 5,
      written: 10,
      invalid: 2,
      flagged: 1,
      kept: 7,
      reviewed: true,
      models: [MODELS[0], MODELS[0], MODELS[0]],
    });
    expect(Object.keys(stats.types).length).toBeGreaterThanOrEqual(4);
  });

  it('spreads the right answers over the positions (the AI put them all first)', async () => {
    const { fetch } = mockFetch();
    const { pack } = await generate(fetch).run();
    const firsts = QUESTIONS.questions.filter(
      (q) => q.type === 'multiple-choice' && q.answerIndex === 0,
    );
    expect(firsts.length).toBe(3);
    const positions = answerPositions(pack.questions);
    expect(positions[0]).toBeLessThan(1);
    for (const q of pack.questions) {
      if (q.type === 'multiple-choice')
        expect(q.choices[q.answerIndex]).toMatch(/Clouds|Precipitation|Vapour/);
    }
  });

  it('reports each step as it goes', async () => {
    const { fetch } = mockFetch();
    const { progress, run } = generate(fetch);
    await run();
    expect(progress.map((p) => `${p.step}:${p.state}`)).toEqual([
      'read:active',
      'read:done',
      'facts:active',
      'lesson:active',
      'facts:done',
      'lesson:done',
      'questions:active',
      'questions:done',
      'review:active',
      'review:done',
    ]);
    expect(progress.find((p) => p.step === 'facts' && p.state === 'done')?.count).toBe(5);
    expect(progress.find((p) => p.step === 'review' && p.state === 'done')?.count).toBe(7);
  });

  it('asks the visitor to try again when too few good questions are left', async () => {
    const { fetch } = mockFetch((call) => {
      const answer = cannedAnswer(call.raw);
      if (call.raw.includes('You check quiz questions')) {
        const issues = Array.from({ length: 8 }, (_, i) => ({
          questionId: `n-q0${i + 1}`,
          problem: 'wrong',
          kind: 'wrong-answer',
          severity: 'high',
        }));
        return json(200, geminiAnswer({ issues: issues.slice(0, 5) }));
      }
      return json(200, answer);
    });
    await expect(generate(fetch).run()).rejects.toMatchObject({ code: 'too-few' });
  });

  it('keeps the questions unchecked when only the review call fails', async () => {
    const { fetch } = mockFetch((call) =>
      call.raw.includes('You check quiz questions') ? googleError(503, 'overloaded') : ok(call),
    );
    const { stats } = await generate(fetch).run();
    expect(stats).toMatchObject({ reviewed: false, kept: 8, flagged: 0 });
  });

  it('refuses empty keys and too-short notes before calling anyone', async () => {
    const { fetch, calls } = mockFetch();
    await expect(
      generateOwnPack({ notes: NOTES, lang: 'en', apiKey: '  ', fetch }),
    ).rejects.toMatchObject({ code: 'no-key' });
    await expect(
      generateOwnPack({ notes: 'too short', lang: 'en', apiKey: KEY, fetch }),
    ).rejects.toMatchObject({ code: 'too-short' });
    expect(calls).toHaveLength(0);
  });

  it('plugs into the game: a death asks one of the generated questions', async () => {
    const { fetch } = mockFetch();
    const { pack: raw } = await generate(fetch).run();
    const pack = toDemoPack(raw, 'own');
    const game = new Game();
    const store = new LocalStorageProgressStore(pack.id, memoryStorage());
    const session = new DemoSession({ pack, store, target: game, random: () => 0 });
    const messages: HubToClient[] = [];
    session.subscribe((m) => messages.push(m));
    game.on((e) => {
      if (e.type === 'died') session.died();
    });
    session.start();
    game.kill();
    for (let i = 0; i < 60; i++) game.update(1 / 60);
    const challenge = messages.find((m): m is ChallengeMessage => m.type === 'challenge');
    expect(challenge).toMatchObject({ language: 'en', reason: 'player.died' });
    expect(KEPT_PROMPTS).toContain(challenge?.view.prompt);
    // A bench shows the generated lesson.
    session.dismiss(challenge?.id ?? '');
    session.rested();
    const lesson = messages.find((m) => m.type === 'lesson');
    expect(lesson).toMatchObject({ reason: 'player.rested', language: 'en' });
    const titles = FACTS_AND_LESSON.lesson.sections.map((s) => s.title);
    expect([FACTS_AND_LESSON.lesson.title, ...titles]).toContain(
      (lesson as { title: string }).title,
    );
  });
});

describe('the browser Gemini client', () => {
  const waits: number[] = [];
  const wait = async (ms: number) => {
    waits.push(ms);
  };
  const ask = (fetch: typeof globalThis.fetch) =>
    generateJson(
      { apiKey: KEY, fetch, wait },
      { system: 'You check quiz questions', text: 'x', schema: zIssues(), temperature: 0 },
    );
  const modelsCalled = (calls: Call[]) =>
    calls.map((c) => c.url.split('/').at(-1)?.replace(':generateContent', ''));

  it('retries a busy model once, then falls back to the next model (quota: at once)', async () => {
    waits.length = 0;
    const { fetch, calls } = mockFetch((call, i) =>
      i < 2 ? googleError(503, 'overloaded') : i === 2 ? googleError(429, 'quota') : ok(call),
    );
    const answer = await ask(fetch);
    expect(answer.model).toBe(MODELS[2]);
    expect(modelsCalled(calls)).toEqual([MODELS[0], MODELS[0], MODELS[1], MODELS[2]]);
    expect(waits).toEqual([2_000]);
  });

  it('goes over the ladder a second time when every model was busy', async () => {
    waits.length = 0;
    const { fetch, calls } = mockFetch((call, i) =>
      i < MODELS.length * 2 ? googleError(503, 'overloaded') : ok(call),
    );
    const answer = await ask(fetch);
    expect(answer.model).toBe(MODELS[0]);
    expect(calls).toHaveLength(MODELS.length * 2 + 1);
    expect(waits.filter((ms) => ms === 5_000)).toHaveLength(1);
  });

  it('explains a bad key at once, without trying other models or showing the key', async () => {
    const { fetch, calls } = mockFetch(() =>
      googleError(400, 'API key not valid. Please pass a valid API key.', 'API_KEY_INVALID'),
    );
    const error = await ask(fetch).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(OwnPackError);
    expect(error).toMatchObject({ code: 'bad-key' });
    expect(String(error)).not.toContain(KEY);
    expect(calls).toHaveLength(1);
    const forbidden = mockFetch(() => googleError(403, 'Permission denied'));
    await expect(ask(forbidden.fetch)).rejects.toMatchObject({ code: 'bad-key' });
  });

  it('reports quota when every model is out of quota', async () => {
    const { fetch, calls } = mockFetch(() => googleError(429, 'Resource exhausted'));
    await expect(ask(fetch)).rejects.toMatchObject({ code: 'quota' });
    expect(calls).toHaveLength(MODELS.length * 2); // two passes over the ladder
  });

  it('moves on at once after a timeout and skips that model (and daily-limited ones) later', async () => {
    const skip = new Set<string>();
    const hang = (call: Call) =>
      call.url.includes(`/${MODELS[0]}:`)
        ? new Promise<Response>((_, reject) => {
            // Never answers; the client's timeout aborts it.
            setTimeout(() => reject(new DOMException('aborted', 'AbortError')), 50);
          })
        : call.url.includes(`/${MODELS[1]}:`)
          ? googleError(429, 'Quota exceeded: GenerateRequestsPerDayPerProjectPerModel')
          : ok(call);
    const { fetch, calls } = mockFetch(hang);
    const options = { apiKey: KEY, fetch, wait, skip, timeoutMs: 10 };
    const request = { system: 'You check quiz questions', text: 'x', schema: zIssues() };
    const first = await generateJson(options, { ...request, temperature: 0 });
    expect(first.model).toBe(MODELS[2]);
    expect(modelsCalled(calls)).toEqual(MODELS); // no retry on the model that hung
    expect([...skip]).toEqual([MODELS[0], MODELS[1]]);
    await generateJson(options, { ...request, temperature: 0 });
    expect(modelsCalled(calls).slice(3)).toEqual([MODELS[2]]);
  });

  it('reports busy when every model stays overloaded', async () => {
    const { fetch } = mockFetch(() => googleError(503, 'overloaded'));
    await expect(ask(fetch)).rejects.toMatchObject({ code: 'busy' });
  });

  it('reports a network problem when Google cannot be reached', async () => {
    const { fetch } = mockFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    await expect(ask(fetch)).rejects.toMatchObject({ code: 'network' });
  });

  it('retries malformed JSON once per model, then gives up kindly', async () => {
    const { fetch, calls } = mockFetch(() =>
      json(200, { candidates: [{ content: { parts: [{ text: '{"issues": [oops' }] } }] }),
    );
    await expect(ask(fetch)).rejects.toMatchObject({ code: 'bad-answer' });
    expect(calls).toHaveLength(MODELS.length * 2);
  });

  it('reads JSON wrapped in code fences and skips thought parts', async () => {
    const { fetch } = mockFetch(() =>
      json(200, {
        candidates: [
          {
            content: {
              parts: [
                { text: 'thinking…', thought: true },
                { text: `\`\`\`json\n${JSON.stringify(REVIEW)}\n\`\`\`` },
              ],
            },
          },
        ],
      }),
    );
    const answer = await ask(fetch);
    expect(answer.value).toEqual(REVIEW);
  });

  it('reports blocked notes', async () => {
    const { fetch } = mockFetch(() => json(200, { promptFeedback: { blockReason: 'SAFETY' } }));
    await expect(ask(fetch)).rejects.toMatchObject({ code: 'blocked' });
  });

  it('stops when the visitor cancels', async () => {
    const controller = new AbortController();
    controller.abort();
    const { fetch } = mockFetch();
    await expect(
      generateJson(
        { apiKey: KEY, fetch, signal: controller.signal },
        { system: 's', text: 'x', schema: zIssues(), temperature: 0 },
      ),
    ).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('uses the same fast models as the pipeline', () => {
    expect(MODELS).toEqual(DEFAULT_LADDERS.easy);
  });
});

describe('items are checked one by one', () => {
  it('drops questions whose facts are unknown or whose shape is wrong', () => {
    const facts = toFacts(FACTS_AND_LESSON.facts);
    const questions = toQuestions(
      [
        ...QUESTIONS.questions,
        { ...QUESTIONS.questions[0], factIds: ['n-f99'] },
        { nonsense: true },
      ],
      facts,
    );
    expect(questions).toHaveLength(8);
    expect(questions.map((q) => q.id)).toEqual([
      'n-q01',
      'n-q02',
      'n-q03',
      'n-q04',
      'n-q05',
      'n-q06',
      'n-q07',
      'n-q08',
    ]);
  });

  it('drops only seriously flagged questions', () => {
    const facts = toFacts(FACTS_AND_LESSON.facts);
    const questions = toQuestions(QUESTIONS.questions, facts);
    const kept = dropFlagged(questions, [...REVIEW.issues, { junk: 1 }]);
    expect(kept.map((q) => q.id)).not.toContain('n-q08');
    expect(kept.map((q) => q.id)).toContain('n-q02'); // low "confusing" stays
  });
});

describe('saved pack and key', () => {
  it('keeps the last pack in localStorage and checks it again on load', async () => {
    const { fetch } = mockFetch();
    const { pack } = await generate(fetch).run();
    const storage = memoryStorage();
    storage.setItem('game-learning:progress:my-notes-old', '{}');
    storage.setItem(
      PACK_KEY,
      JSON.stringify({
        version: 1,
        savedAt: 'x',
        pack: { ...pack, manifest: { ...pack.manifest, id: 'my-notes-old' } },
      }),
    );
    savePack(pack, storage);
    expect(storage.getItem('game-learning:progress:my-notes-old')).toBeNull();
    expect(loadPack(storage)).toEqual(pack);
    storage.setItem(PACK_KEY, '{"version":1,"broken":true}');
    expect(loadPack(storage)).toBeUndefined();
  });

  it('keeps the key in the session storage it is given, and forgets an empty one', () => {
    const session = memoryStorage();
    saveApiKey(`  ${KEY} `, session);
    expect(session.getItem(API_KEY_KEY)).toBe(KEY);
    expect(loadApiKey(session)).toBe(KEY);
    saveApiKey('', session);
    expect(session.getItem(API_KEY_KEY)).toBeNull();
  });
});

function zIssues() {
  return z.object({ issues: z.array(z.unknown()) });
}
