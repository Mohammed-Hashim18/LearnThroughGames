import { describe, expect, it } from 'vitest';
import { type Env, handle, type KvLike } from './index.ts';

class MemoryKv implements KvLike {
  data = new Map<string, string>();
  async get(key: string) {
    return this.data.get(key) ?? null;
  }
  async put(key: string, value: string) {
    this.data.set(key, value);
  }
}

const NOW = Date.UTC(2026, 10, 28, 12);

function setup(vars: Partial<Env> = {}, status = 200) {
  const kv = new MemoryKv();
  const minted: unknown[] = [];
  const env: Env = { GEMINI_API_KEY: 'AIzaSECRETSECRETSECRET', LIMITS: kv, ...vars };
  const fetch = (async (_url: string, init: RequestInit) => {
    minted.push(JSON.parse(String(init.body)));
    return status === 200
      ? new Response(JSON.stringify({ name: 'auth_tokens/t1' }))
      : new Response(JSON.stringify({ error: { message: 'key AIzaSECRETSECRETSECRET bad' } }), {
          status,
        });
  }) as unknown as typeof globalThis.fetch;
  const ask = (body: unknown, ip = '1.2.3.4') =>
    handle(
      new Request('https://live.example/token', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
        body: JSON.stringify(body),
      }),
      env,
      { fetch, now: () => NOW },
    );
  return { kv, minted, ask, env };
}

describe('live worker', () => {
  it('hands out a token for an allowed model', async () => {
    const { ask, minted } = setup();
    const res = await ask({ install: 'install-1234', model: 'gemini-3.8-live' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      token: 'auth_tokens/t1',
      model: 'gemini-3.8-live',
      sessionsLeftToday: 19,
    });
    expect(minted[0]).toMatchObject({ uses: 1, expireTime: '2026-11-28T12:10:00.000Z' });
  });

  it('falls back to the first allowed model', async () => {
    const { ask } = setup({ ALLOWED_MODELS: 'a-live,b-live' });
    const res = await ask({ install: 'install-1234', model: 'expensive-model' });
    expect(await res.json()).toMatchObject({ model: 'a-live' });
  });

  it('limits each install, each network and everyone', async () => {
    const one = setup({ SESSIONS_PER_INSTALL: '2' });
    expect((await one.ask({ install: 'install-aaaa' })).status).toBe(200);
    expect((await one.ask({ install: 'install-aaaa' })).status).toBe(200);
    const third = await one.ask({ install: 'install-aaaa' });
    expect(third.status).toBe(429);
    expect(((await third.json()) as { error: string }).error).toContain('Your free minutes');
    expect((await one.ask({ install: 'install-bbbb' })).status).toBe(200);

    const net = setup({ SESSIONS_PER_IP: '1' });
    expect((await net.ask({ install: 'install-aaaa' })).status).toBe(200);
    expect((await net.ask({ install: 'install-bbbb' })).status).toBe(429);
    expect((await net.ask({ install: 'install-bbbb' }, '5.6.7.8')).status).toBe(200);

    const all = setup({ SESSIONS_TOTAL: '1' });
    expect((await all.ask({ install: 'install-aaaa' })).status).toBe(200);
    const res = await all.ask({ install: 'install-bbbb' }, '9.9.9.9');
    expect(((await res.json()) as { error: string }).error).toContain('for everyone');
  });

  it('does not count refused requests against the total', async () => {
    const { ask, kv } = setup({ SESSIONS_PER_INSTALL: '1' });
    await ask({ install: 'install-aaaa' });
    await ask({ install: 'install-aaaa' });
    expect(kv.data.get('total:2026-11-28')).toBe('1');
  });

  it('refuses bad requests', async () => {
    const { ask, env } = setup();
    expect((await ask({ model: 'x' })).status).toBe(400);
    expect((await ask({ install: 'bad id!' })).status).toBe(400);
    expect((await handle(new Request('https://live.example/token'), env)).status).toBe(405);
    expect((await handle(new Request('https://live.example/other'), env)).status).toBe(404);
    expect((await handle(new Request('https://live.example/health'), env)).status).toBe(200);
  });

  it('never passes the key on in errors', async () => {
    const { ask } = setup({}, 400);
    const res = await ask({ install: 'install-aaaa' });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain('AIza');
  });

  it('says when it is not set up', async () => {
    const { ask } = setup({ GEMINI_API_KEY: '' });
    expect((await ask({ install: 'install-aaaa' })).status).toBe(503);
  });

  it('lets the web demo ask from the browser, and no other site', async () => {
    const { env } = setup();
    const from = (origin: string, method = 'POST') =>
      handle(
        new Request('https://live.example/token', {
          method,
          headers: { origin, 'content-type': 'application/json' },
          ...(method === 'POST' ? { body: JSON.stringify({ install: 'web-12345678' }) } : {}),
        }),
        env,
        {
          fetch: (async () => new Response('{"name":"auth_tokens/t"}')) as typeof fetch,
          now: () => NOW,
        },
      );
    const site = 'https://mohammed-hashim18.github.io';
    const preflight = await from(site, 'OPTIONS');
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(site);
    const ok = await from(site);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('access-control-allow-origin')).toBe(site);
    expect((await from('https://evil.example', 'OPTIONS')).status).toBe(403);
    const other = await from('https://evil.example');
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('says how many sessions are left today without using one', async () => {
    const { env, ask, kv } = setup();
    const left = () =>
      handle(
        new Request('https://live.example/left', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': '1.2.3.4' },
          body: JSON.stringify({ install: 'install-1234' }),
        }),
        env,
        { now: () => NOW },
      );
    expect(await (await left()).json()).toEqual({ sessionsLeftToday: 20, perDay: 20 });
    await ask({ install: 'install-1234' });
    const writes = kv.data.size;
    expect(await (await left()).json()).toEqual({ sessionsLeftToday: 19, perDay: 20 });
    expect(kv.data.size).toBe(writes);
  });
});
