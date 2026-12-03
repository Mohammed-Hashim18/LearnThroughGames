import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { generateJson } from './gemini.ts';

describe('judge access', () => {
  it('asks our Worker with the judge code instead of Google with a key', async () => {
    const calls: { url: string; body: Record<string, unknown>; headers: Headers }[] = [];
    const fetch = (async (url: string, init: RequestInit) => {
      calls.push({
        url,
        body: JSON.parse(String(init.body)) as Record<string, unknown>,
        headers: new Headers(init.headers),
      });
      const answer = { candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] };
      return new Response(JSON.stringify(answer), { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    const result = await generateJson(
      { apiKey: '', judge: 'judge-alpha-123', proxy: 'https://worker.example/', fetch },
      { system: 's', text: 't', schema: z.object({ ok: z.boolean() }), temperature: 0 },
    );
    expect(result.value).toEqual({ ok: true });
    expect(calls[0]?.url).toBe('https://worker.example/generate');
    expect(calls[0]?.body).toMatchObject({ judge: 'judge-alpha-123', model: 'gemini-3.6-flash' });
    expect(calls[0]?.body.request).toHaveProperty('contents');
    expect(calls[0]?.headers.get('x-goog-api-key')).toBeNull();
  });
});
