import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeLlm } from '@game-learning/pipeline/fake-llm';
import { describe, expect, it, vi } from 'vitest';
import type { MakePackProgress, MakePackRequest } from '../../shared/make-pack-bridge.ts';
import { checkGeminiKey, type JobDeps, runMakePackJob } from './job.ts';
import { KeyStore, type SafeStorageLike } from './key-store.ts';
import { listMyPacks } from './my-packs.ts';

const KEY = 'AIzaTESTkey0123456789abcdefghijklmnopq';
const NOTES = `## Plants
Plants need water to grow. Leaves make food with sunlight. Roots take water from the soil.

## Seeds
Flowers make seeds. Seeds grow into new plants. Seeds need warmth to sprout.`;

const safe: SafeStorageLike = {
  isEncryptionAvailable: () => true,
  encryptString: (t) => Buffer.from(t).reverse(),
  decryptString: (b) => Buffer.from(b).reverse().toString(),
};

function setup(overrides: Partial<JobDeps> = {}) {
  const config = mkdtempSync(join(tmpdir(), 'gl-job-'));
  const lines: string[] = [];
  const deps: JobDeps = {
    packsRoot: join(config, 'packs'),
    keys: new KeyStore(join(config, 'gemini-key.bin'), safe, {}),
    env: {},
    log: (m) => lines.push(m),
    now: () => new Date(2026, 10, 26, 12, 0, 0),
    ...overrides,
  };
  return { deps, lines };
}

const request = (r: Partial<MakePackRequest> = {}): MakePackRequest => ({
  title: 'Plants',
  language: 'en',
  notes: NOTES,
  usePdf: false,
  voice: false,
  ...r,
});

describe('runMakePackJob', () => {
  it('makes a pack with the fake AI and lists it in My packs', async () => {
    const { deps, lines } = setup({ llm: new FakeLlm() });
    const progress: MakePackProgress[] = [];
    const result = await runMakePackJob(
      request({ key: KEY }),
      undefined,
      deps,
      new AbortController().signal,
      (p) => progress.push(p),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary).toMatchObject({ title: 'Plants', lessons: 1, facts: 6 });
    expect(result.summary.dir).toBe(join(deps.packsRoot, 'plants-20261126-120000'));
    expect(listMyPacks(deps.packsRoot).map((p) => p.title)).toEqual(['Plants']);
    expect(readdirSync(deps.packsRoot)).toEqual(['plants-20261126-120000']);
    expect(progress.some((p) => p.type === 'phase' && p.phase === 'review')).toBe(true);
    // The typed key was saved, and never logged.
    expect(deps.keys.source()).toBe('saved');
    expect(lines.join('\n')).not.toContain(KEY);
  });

  it('works in test mode (GL_FAKE_LLM=1) without any key', async () => {
    const { deps } = setup({ env: { GL_FAKE_LLM: '1', GL_FAKE_LLM_DELAY_MS: '0' } });
    const result = await runMakePackJob(
      request(),
      undefined,
      deps,
      new AbortController().signal,
      () => {},
    );
    expect(result.ok).toBe(true);
  });

  it('asks for a key when there is none', async () => {
    const { deps } = setup();
    const result = await runMakePackJob(
      request(),
      undefined,
      deps,
      new AbortController().signal,
      () => {},
    );
    expect(result).toEqual({ ok: false, code: 'no-key' });
  });

  it('says so when Google refuses the key, before any work', async () => {
    const checkKey = vi.fn(async () => 'bad-key' as const);
    const { deps } = setup({ checkKey });
    const result = await runMakePackJob(
      request({ key: KEY }),
      undefined,
      deps,
      new AbortController().signal,
      () => {},
    );
    expect(result).toEqual({ ok: false, code: 'bad-key' });
    expect(checkKey).toHaveBeenCalledOnce();
    expect(existsSync(deps.packsRoot)).toBe(false);
  });

  it('refuses a typed key that is not a key', async () => {
    const { deps } = setup({ llm: new FakeLlm() });
    const result = await runMakePackJob(
      request({ key: 'not a key' }),
      undefined,
      deps,
      new AbortController().signal,
      () => {},
    );
    expect(result).toEqual({ ok: false, code: 'bad-key' });
  });

  it('cancels and leaves nothing behind', async () => {
    const { deps } = setup({ llm: new FakeLlm({ delayMs: 30 }) });
    const controller = new AbortController();
    const result = await runMakePackJob(request(), undefined, deps, controller.signal, (p) => {
      if (p.type === 'phase' && p.phase === 'facts') controller.abort();
    });
    expect(result).toEqual({ ok: false, code: 'cancelled' });
    expect(listMyPacks(deps.packsRoot)).toEqual([]);
    expect(existsSync(deps.packsRoot) ? readdirSync(deps.packsRoot) : []).toEqual([]);
  });

  it('explains notes that are too short', async () => {
    const { deps } = setup({ llm: new FakeLlm() });
    const result = await runMakePackJob(
      request({ notes: 'Just a line.' }),
      undefined,
      deps,
      new AbortController().signal,
      () => {},
    );
    expect(result).toEqual({ ok: false, code: 'too-short' });
  });
});

describe('checkGeminiKey', () => {
  const signal = new AbortController().signal;
  it('tells a refused key from no internet', async () => {
    const answer = (status: number) => vi.fn(async () => new Response('{}', { status }));
    expect(await checkGeminiKey(KEY, signal, answer(400) as typeof fetch)).toBe('bad-key');
    expect(await checkGeminiKey(KEY, signal, answer(403) as typeof fetch)).toBe('bad-key');
    expect(await checkGeminiKey(KEY, signal, answer(200) as typeof fetch)).toBe('ok');
    const offline = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    expect(await checkGeminiKey(KEY, signal, offline as typeof fetch)).toBe('network');
    expect(offline).toHaveBeenCalledTimes(2);
  });

  it('a slow connection gets a second try before it counts as no internet', async () => {
    let calls = 0;
    const flaky = vi.fn(async () => {
      calls++;
      if (calls === 1) throw new DOMException('timed out', 'TimeoutError');
      return new Response('{}', { status: 200 });
    });
    expect(await checkGeminiKey(KEY, signal, flaky as typeof fetch)).toBe('ok');
    expect(flaky).toHaveBeenCalledTimes(2);
  });

  it('sends the key only in a header', async () => {
    const fetchSpy = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}'));
    await checkGeminiKey(KEY, signal, fetchSpy as unknown as typeof fetch);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).not.toContain(KEY);
    expect((init?.headers ?? {}) as Record<string, string>).toEqual({ 'x-goog-api-key': KEY });
  });

  it('"use your own AI": makes a pack from a pasted answer, with no key and no AI call', async () => {
    const llm = new FakeLlm();
    const askText = vi.spyOn(llm, 'generateText');
    const askJson = vi.spyOn(llm, 'generateJson');
    const { deps } = setup({ llm, checkKey: () => Promise.reject(new Error('no key check')) });
    const answer = JSON.stringify({
      title: 'Plants',
      facts: [
        { lesson: 1, text: 'Plants need water to grow.' },
        { lesson: 1, text: 'Flowers make seeds.' },
      ],
      lessons: [
        { title: 'Plants', sections: [{ kind: 'explain', body: 'Plants…', facts: [1, 2] }] },
      ],
      questions: [
        { type: 'true-false', facts: [1], prompt: 'Plants need water.', answer: true },
        { type: 'true-false', facts: [2], prompt: 'Roots make seeds.', answer: false },
        { type: 'typed', facts: [2], prompt: 'Flowers make …?', answers: ['seeds'] },
      ],
    });
    const result = await runMakePackJob(
      request({ mode: 'own-ai', answer }),
      undefined,
      deps,
      new AbortController().signal,
      () => {},
    );
    expect(result).toMatchObject({ ok: true, summary: { facts: 2, questions: 3 } });
    expect(askText).not.toHaveBeenCalled();
    expect(askJson).not.toHaveBeenCalled();
    expect(deps.keys.source()).toBe('none');
  });

  it('"use your own AI": an unusable answer is explained and nothing is kept', async () => {
    const { deps } = setup();
    const result = await runMakePackJob(
      request({ mode: 'own-ai', answer: 'Sorry, I cannot do that.' }),
      undefined,
      deps,
      new AbortController().signal,
      () => {},
    );
    expect(result).toEqual({ ok: false, code: 'bad-answer' });
    expect(existsSync(deps.packsRoot) ? readdirSync(deps.packsRoot) : []).toEqual([]);
  });
});
