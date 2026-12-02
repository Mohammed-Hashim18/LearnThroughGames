import { describe, expect, it } from 'vitest';
import {
  DailyLimits,
  type Env,
  handle,
  type LimitsNamespace,
  networkOf,
  type StorageLike,
} from './index.ts';

class MemoryStorage implements StorageLike {
  data = new Map<string, unknown>();
  alarm: number | null = null;
  async get<T>(key: string) {
    return this.data.get(key) as T | undefined;
  }
  async put(key: string, value: unknown) {
    this.data.set(key, value);
  }
  async deleteAll() {
    this.data.clear();
  }
  async setAlarm(at: number) {
    this.alarm = at;
  }
  async getAlarm() {
    return this.alarm;
  }
}

/** Durable Objects as Cloudflare runs them: one object per name, one request at a time. */
class MemoryNamespace implements LimitsNamespace {
  readonly objects = new Map<string, { storage: MemoryStorage; object: DailyLimits }>();
  #queue: Promise<unknown> = Promise.resolve();
  idFromName(name: string) {
    return name;
  }
  get(id: unknown) {
    const name = String(id);
    let entry = this.objects.get(name);
    if (!entry) {
      const storage = new MemoryStorage();
      entry = { storage, object: new DailyLimits({ storage }) };
      this.objects.set(name, entry);
    }
    const { object } = entry;
    return {
      fetch: (request: Request) => {
        const run = this.#queue.then(() => object.fetch(request));
        this.#queue = run.catch(() => undefined);
        return run;
      },
    };
  }
  /** All counters of all days. */
  get size() {
    let n = 0;
    for (const { storage } of this.objects.values()) n += storage.data.size;
    return n;
  }
}

const NOW = Date.UTC(2026, 10, 28, 12);

function setup(vars: Partial<Env> = {}, status = 200) {
  const kv = new MemoryNamespace();
  const minted: unknown[] = [];
  const env: Env = { GEMINI_API_KEY: 'AIzaSECRETSECRETSECRET', DAY_LIMITS: kv, ...vars };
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
    expect(kv.objects.get('2026-11-28')?.storage.data.get('total')).toBe(1);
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
    const writes = kv.size;
    expect(await (await left()).json()).toEqual({ sessionsLeftToday: 19, perDay: 20 });
    expect(kv.size).toBe(writes);
  });

  it('counts an IPv6 home network as one (its /64)', async () => {
    expect(networkOf('1.2.3.4')).toBe('1.2.3.4');
    expect(networkOf('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:2::/64');
    expect(networkOf('2001:db8::1')).toBe('2001:db8:0:0::/64');
    const { ask } = setup({ SESSIONS_PER_IP: '1' });
    expect((await ask({ install: 'install-aaaa' }, '2001:db8:1:2::1')).status).toBe(200);
    expect((await ask({ install: 'install-bbbb' }, '2001:db8:1:2::2')).status).toBe(429);
  });

  it('refuses other sites and requests that are not JSON, and counts only given tokens', async () => {
    const { env, kv } = setup();
    const post = (headers: Record<string, string>) =>
      handle(
        new Request('https://live.example/token', {
          method: 'POST',
          headers,
          body: JSON.stringify({ install: 'install-1234' }),
        }),
        env,
        { now: () => NOW },
      );
    expect(
      (await post({ origin: 'https://evil.example', 'content-type': 'application/json' })).status,
    ).toBe(403);
    expect((await post({ 'content-type': 'text/plain' })).status).toBe(415);
    expect(kv.size).toBe(0);
    const failing = setup({}, 500);
    expect((await failing.ask({ install: 'install-1234' })).status).toBe(502);
    // Taken, then given back when Google failed.
    expect(failing.kv.objects.get('2026-11-28')?.storage.data.get('total')).toBe(0);
  });

  it('keeps the limits when many ask at the same moment', async () => {
    const { ask } = setup({ SESSIONS_PER_INSTALL: '3' });
    const replies = await Promise.all(
      Array.from({ length: 30 }, () => ask({ install: 'install-burst' })),
    );
    expect(replies.filter((r) => r.status === 200)).toHaveLength(3);
  });

  it('forgets a day two days later', async () => {
    const { ask, kv } = setup();
    await ask({ install: 'install-1234' });
    const day = kv.objects.get('2026-11-28');
    expect(day?.storage.alarm).not.toBeNull();
    await day?.object.alarm();
    expect(day?.storage.data.size).toBe(0);
  });
});

describe('judge codes', () => {
  const vars = { JUDGE_CODES: 'judge-alpha-123, judge-beta-456', JUDGE_SESSIONS: '3' };
  const post = (env: Env, path: string, body: unknown, fetch?: typeof globalThis.fetch) =>
    handle(
      new Request(`https://live.example${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '1.2.3.4' },
        body: JSON.stringify(body),
      }),
      env,
      { now: () => NOW, ...(fetch ? { fetch } : {}) },
    );

  it('checks a code', async () => {
    const { env } = setup(vars);
    expect((await post(env, '/judge', { judge: 'judge-beta-456' })).status).toBe(200);
    expect((await post(env, '/judge', { judge: 'judge-beta-45' })).status).toBe(403);
    expect((await post(env, '/judge', {})).status).toBe(403);
  });

  it('gives a judge their own sessions, apart from the public limits', async () => {
    const { ask } = setup({ ...vars, SESSIONS_PER_INSTALL: '1' });
    expect((await ask({ install: 'install-1234' })).status).toBe(200);
    expect((await ask({ install: 'install-1234' })).status).toBe(429);
    for (let i = 0; i < 3; i++) {
      expect((await ask({ install: 'install-1234', judge: 'judge-alpha-123' })).status).toBe(200);
    }
    expect((await ask({ install: 'install-1234', judge: 'judge-alpha-123' })).status).toBe(429);
  });

  it('makes packs for judges with the owner key, and hides the key', async () => {
    const { env } = setup(vars);
    const sent: { url: string; key: string | null }[] = [];
    const google = (async (url: string, init: RequestInit) => {
      sent.push({ url, key: new Headers(init.headers).get('x-goog-api-key') });
      return new Response('{"candidates":[],"note":"AIzaSECRETSECRETSECRET"}', { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    const request = { contents: [{ role: 'user', parts: [{ text: 'notes' }] }] };
    const ok = await post(
      env,
      '/generate',
      { judge: 'judge-alpha-123', model: 'gemini-3.5-flash', request },
      google,
    );
    expect(ok.status).toBe(200);
    expect(await ok.text()).not.toContain('AIza');
    expect(sent[0]?.url).toContain('gemini-3.5-flash:generateContent');
    expect(sent[0]?.key).toBe('AIzaSECRETSECRETSECRET');
    expect(
      (
        await post(
          env,
          '/generate',
          { judge: 'nope-nope-nope', model: 'gemini-3.5-flash', request },
          google,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await post(
          env,
          '/generate',
          { judge: 'judge-alpha-123', model: 'gemini-9-ultra', request },
          google,
        )
      ).status,
    ).toBe(400);
    expect(sent).toHaveLength(1);
  });
});
