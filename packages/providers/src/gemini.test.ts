import { ApiError } from '@google/genai';
import { describe, expect, it, vi } from 'vitest';
import { GeminiProvider, nextDailyReset } from './gemini.ts';

describe('nextDailyReset', () => {
  it('is today at 08:00 UTC before that time, tomorrow after it', () => {
    expect(new Date(nextDailyReset(new Date('2026-11-22T07:00:00Z'))).toISOString()).toBe(
      '2026-11-22T08:00:00.000Z',
    );
    expect(new Date(nextDailyReset(new Date('2026-11-22T09:00:00Z'))).toISOString()).toBe(
      '2026-11-23T08:00:00.000Z',
    );
  });
});

type Reply = string | Error;

/** A fake Gemini: each model answers from its own script of replies (last one repeats). */
function fakeGemini(script: Record<string, Reply[]>, options: { ladderRounds?: number } = {}) {
  const calls: string[] = [];
  const waits: number[] = [];
  const logs: string[] = [];
  const client = {
    models: {
      generateContent: async ({ model }: { model: string }) => {
        calls.push(model);
        const replies = script[model] ?? [new ApiError({ message: 'not found', status: 404 })];
        const reply = replies.length > 1 ? replies.shift() : replies[0];
        if (reply instanceof Error) throw reply;
        return { text: reply, candidates: [] };
      },
    },
  };
  const provider = new GeminiProvider({
    apiKeys: ['k1'],
    model: 'strong',
    createClient: () => client as never,
    wait: async (ms) => {
      waits.push(ms);
    },
    log: (m) => logs.push(m),
    ...options,
  });
  const ask = (models: string[]) => provider.generateText({ models, parts: [{ text: 'hi' }] });
  return { ask, calls, waits, logs };
}

const busy = () => new ApiError({ message: 'high demand', status: 503 });
const timeout = () =>
  Object.assign(new Error('This operation was aborted'), { name: 'AbortError' });
const daily = () =>
  new ApiError({
    message: 'Quota exceeded: GenerateRequestsPerDayPerProjectPerModel',
    status: 429,
  });

describe('GeminiProvider model ladder', () => {
  it('moves to the next model after a timeout', async () => {
    const g = fakeGemini({ strong: [timeout()], weak: ['answer'] });
    expect(await g.ask(['strong', 'weak'])).toBe('answer');
    expect(g.calls).toEqual(['strong', 'weak']);
  });

  it('waits and goes through the ladder again when every model is busy', async () => {
    const g = fakeGemini({ strong: [busy(), busy(), 'late answer'], weak: [busy()] });
    expect(await g.ask(['strong', 'weak'])).toBe('late answer');
    expect(g.waits.filter((ms) => ms >= 60_000)).toEqual([60_000]);
  });

  it('does not retry a model that reached its daily limit', async () => {
    const g = fakeGemini({ strong: [daily()], weak: [busy(), busy(), 'ok'] });
    expect(await g.ask(['strong', 'weak'])).toBe('ok');
    expect(g.calls.filter((m) => m === 'strong')).toHaveLength(1);
  });

  it('does not retry it either in the last hour before the daily reset', async () => {
    // 07:50 UTC: the free quota resets at 08:00, ten minutes later (CI failed at this hour).
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-27T07:50:00Z') });
    try {
      const g = fakeGemini({ strong: [daily()], weak: [busy(), busy(), 'ok'] });
      expect(await g.ask(['strong', 'weak'])).toBe('ok');
      expect(g.calls.filter((m) => m === 'strong')).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives a clear error after the last round', async () => {
    const g = fakeGemini({ strong: [timeout()] }, { ladderRounds: 2 });
    await expect(g.ask(['strong'])).rejects.toThrow(/No Gemini model could answer.*timed out/);
    expect(g.waits.filter((ms) => ms >= 60_000)).toEqual([60_000]);
  });

  it('stops at once on a real bad request', async () => {
    const g = fakeGemini({
      strong: [new ApiError({ message: 'Invalid JSON schema', status: 400 })],
    });
    await expect(g.ask(['strong', 'weak'])).rejects.toThrow('Invalid JSON schema');
    expect(g.calls).toEqual(['strong']);
  });
});
