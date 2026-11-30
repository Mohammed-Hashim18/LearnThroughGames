import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Settings } from '@game-learning/hub';
import { describe, expect, it } from 'vitest';
import {
  askEveryMinutes,
  installId,
  LiveService,
  liveConfigOf,
  packSnippets,
  questionsInGame,
  readMemory,
  writeMemory,
} from './live.ts';
import { KeyStore, type SafeStorageLike } from './make-pack/key-store.ts';

const safe: SafeStorageLike = {
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from(`enc:${text}`),
  decryptString: (data) => data.toString().replace(/^enc:/, ''),
};

const GEMINI = 'AIzaFAKEFAKEFAKEFAKEFAKEFAKE12345';

function service(values: Record<string, unknown>, fetchImpl?: typeof fetch) {
  const dir = mkdtempSync(join(tmpdir(), 'gl-live-'));
  const geminiKeys = new KeyStore(join(dir, 'g.bin'), safe, {});
  const groqKeys = new KeyStore(join(dir, 'q.bin'), safe, {}, () => []);
  const calls: { url: string; body: unknown }[] = [];
  const live = new LiveService({
    settings: () => Settings.parse(values),
    geminiKeys,
    groqKeys,
    installId: () => 'install-1234',
    log: () => {},
    fetch:
      fetchImpl ??
      ((async (url: string, init: RequestInit) => {
        calls.push({ url, body: JSON.parse(String(init.body)) });
        return new Response(JSON.stringify({ name: 'auth_tokens/abc', token: 'auth_tokens/srv' }));
      }) as unknown as typeof fetch),
  });
  return { live, geminiKeys, groqKeys, calls };
}

describe('live voice settings', () => {
  it('is on only after agreeing', () => {
    expect(liveConfigOf(Settings.parse({ liveVoice: 'own-key' })).enabled).toBe(false);
    expect(
      liveConfigOf(Settings.parse({ liveVoice: 'own-key', liveVoiceAgreed: true })).enabled,
    ).toBe(true);
  });

  it('uses Gemini for the free minutes even when Groq is chosen', () => {
    const s = Settings.parse({
      liveVoice: 'hosted',
      liveVoiceAgreed: true,
      liveVoiceEngine: 'groq',
    });
    expect(liveConfigOf(s).engine).toBe('gemini');
  });

  it('moves questions out of the game in "keep playing" mode', () => {
    expect(questionsInGame(Settings.parse({}))).toBe(true);
    expect(questionsInGame(Settings.parse({ liveVoice: 'own-key', liveVoiceAgreed: true }))).toBe(
      true,
    );
    expect(
      questionsInGame(
        Settings.parse({
          liveVoice: 'own-key',
          liveVoiceAgreed: true,
          liveVoiceMode: 'keep-playing',
        }),
      ),
    ).toBe(false);
  });

  it('asks more often with live voice on (its own timer, unless the usual one is shorter)', () => {
    const on = { liveVoice: 'own-key', liveVoiceAgreed: true } as const;
    expect(askEveryMinutes(Settings.parse({}))).toBe(0);
    expect(askEveryMinutes(Settings.parse({ askEveryMinutes: 10 }))).toBe(10);
    expect(askEveryMinutes(Settings.parse(on))).toBe(4);
    expect(askEveryMinutes(Settings.parse({ ...on, askEveryMinutes: 10 }))).toBe(4);
    expect(askEveryMinutes(Settings.parse({ ...on, askEveryMinutes: 2 }))).toBe(2);
    expect(askEveryMinutes(Settings.parse({ ...on, liveVoiceAskEveryMinutes: 0 }))).toBe(0);
  });

  it('voice only: the card setting reaches the overlay', () => {
    const settings = Settings.parse({
      liveVoice: 'own-key',
      liveVoiceAgreed: true,
      liveVoiceCard: 'voice-only',
    });
    expect(liveConfigOf(settings).voiceOnly).toBe(true);
    expect(liveConfigOf(Settings.parse({})).voiceOnly).toBe(false);
  });

  it('keeps one install id', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'gl-id-')), 'sub', 'id.txt');
    const id = installId(file);
    expect(id).toMatch(/^[\w-]{8,64}$/);
    expect(installId(file)).toBe(id);
    expect(readFileSync(file, 'utf8')).toBe(id);
  });
});

describe('LiveService', () => {
  it('refuses while off or not agreed', async () => {
    await expect(service({}).live.token()).rejects.toThrow('off');
    await expect(service({ liveVoice: 'own-key' }).live.token()).rejects.toThrow('not agreed');
  });

  it('asks for a key when there is none', async () => {
    await expect(
      service({ liveVoice: 'own-key', liveVoiceAgreed: true }).live.token(),
    ).rejects.toThrow('No Gemini key');
  });

  it('mints a token with the own key, for the chosen model', async () => {
    const { live, geminiKeys, calls } = service({
      liveVoice: 'own-key',
      liveVoiceAgreed: true,
      liveVoiceModel: 'gemini-x-live',
    });
    geminiKeys.save(GEMINI);
    expect(await live.token()).toEqual({ token: 'auth_tokens/abc', model: 'gemini-x-live' });
    expect(calls[0]?.url).toContain('/v1alpha/auth_tokens');
  });

  it('keeps a spare token ready, so the next session opens sooner', async () => {
    const { live, geminiKeys, calls } = service({ liveVoice: 'own-key', liveVoiceAgreed: true });
    geminiKeys.save(GEMINI);
    live.prewarm();
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toHaveLength(1);
    // The spare may wait 5 minutes before its session starts.
    const body = calls[0]?.body as { newSessionExpireTime: string };
    expect(Date.parse(body.newSessionExpireTime) - Date.now()).toBeGreaterThan(4 * 60_000);
    await live.token(); // uses the spare, and mints the next one in the background
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toHaveLength(2);
  });

  it('does not keep spares for the free minutes', async () => {
    const { live, calls } = service({
      liveVoice: 'hosted',
      liveVoiceAgreed: true,
      liveVoiceServer: 'https://s.dev',
    });
    live.prewarm();
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toHaveLength(0);
  });

  it('never shows the key in errors', async () => {
    const { live, geminiKeys } = service(
      { liveVoice: 'own-key', liveVoiceAgreed: true },
      (async () =>
        new Response(JSON.stringify({ error: { message: `bad key ${GEMINI}` } }), {
          status: 400,
        })) as unknown as typeof fetch,
    );
    geminiKeys.save(GEMINI);
    const error = await live.token().catch((e: Error) => e);
    expect(String(error)).not.toContain(GEMINI);
    expect(String(error)).toContain('[key]');
  });

  it('gets the free-minutes token from the server with the install id', async () => {
    const { live, calls } = service({
      liveVoice: 'hosted',
      liveVoiceAgreed: true,
      liveVoiceServer: 'https://live.example.workers.dev/',
    });
    expect(await live.token()).toMatchObject({ token: 'auth_tokens/srv' });
    expect(calls[0]).toEqual({
      url: 'https://live.example.workers.dev/token',
      body: { install: 'install-1234', model: 'gemini-3.8-live' },
    });
  });

  it('passes on what the server says when the free minutes are used up', async () => {
    const { live } = service(
      { liveVoice: 'hosted', liveVoiceAgreed: true, liveVoiceServer: 'https://s.dev' },
      (async () =>
        new Response(JSON.stringify({ error: 'Today’s free minutes are used up.' }), {
          status: 429,
        })) as unknown as typeof fetch,
    );
    await expect(live.token()).rejects.toThrow('free minutes are used up');
  });

  it('uses our deployed server by default', () => {
    expect(Settings.parse({}).liveVoiceServer).toBe(
      'https://game-learning-live.mohammed-web.workers.dev',
    );
  });

  it('needs a server address for the free minutes', async () => {
    await expect(
      service({ liveVoice: 'hosted', liveVoiceAgreed: true, liveVoiceServer: '' }).live.token(),
    ).rejects.toThrow('No free-minutes server');
  });

  it('runs a Groq chain with the Groq key', async () => {
    const replies = [{ choices: [{ message: { content: 'Hi!' } }] }];
    const { live, groqKeys } = service(
      { liveVoice: 'own-key', liveVoiceAgreed: true, liveVoiceEngine: 'groq' },
      (async (url: string) => {
        expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
        return new Response(JSON.stringify(replies.shift()));
      }) as unknown as typeof fetch,
    );
    expect(() => live.chainStart('sys', 'en')).toThrow('No Groq key');
    groqKeys.save('gsk_FAKEFAKEFAKEFAKEFAKEFAKE');
    const id = live.chainStart('sys', 'en');
    expect(await live.chainStep(id, { kind: 'note', text: '[GAME] hi' })).toEqual({ say: 'Hi!' });
    live.chainEnd(id);
    await expect(live.chainStep(id, { kind: 'note', text: 'x' })).rejects.toThrow('ended');
  });
});

describe('look_up', () => {
  const notesPack = join(import.meta.dirname, '../../../../content/examples/notes-sample');
  it('reads lessons, key words and facts from a pack', async () => {
    const snippets = await packSnippets(notesPack);
    expect(snippets.length).toBeGreaterThan(5);
    expect(snippets.some((s) => s.source === 'Fact')).toBe(true);
  });

  it('finds the pack’s words about a topic', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gl-live-'));
    const live = new LiveService({
      settings: () => Settings.parse({ liveVoice: 'own-key', liveVoiceAgreed: true }),
      geminiKeys: new KeyStore(join(dir, 'g.bin'), safe, {}),
      groqKeys: new KeyStore(join(dir, 'q.bin'), safe, {}, () => []),
      installId: () => 'install-1234',
      packDir: () => notesPack,
      log: () => {},
    });
    const found = await live.lookUp('rain');
    expect(found.length).toBeGreaterThan(0);
    expect(found.map((s) => s.text).join(' ')).toMatch(/rain/i);
  });
});

describe('companion memory file', () => {
  it('saves and reads what it remembers, and survives a broken or missing file', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'gl-mem-')), 'profile', 'companion-memory.json');
    expect(readMemory(file)).toEqual({ notes: [], mistakes: [] });
    writeMemory(file, { notes: [{ text: 'Loves sharks', day: '2026-11-28' }], extra: 1 });
    expect(readMemory(file).notes).toEqual([{ text: 'Loves sharks', day: '2026-11-28' }]);
    writeFileSync(file, '{not json');
    expect(readMemory(file)).toEqual({ notes: [], mistakes: [] });
  });

  it('is on by default and follows the setting', () => {
    const on = Settings.parse({ liveVoice: 'hosted', liveVoiceAgreed: true });
    expect(liveConfigOf(on).memory).toBe(true);
    expect(liveConfigOf({ ...on, liveVoiceMemory: false }).memory).toBe(false);
  });
});

describe('free minutes left', () => {
  const hosted = { liveVoice: 'hosted', liveVoiceAgreed: true, liveVoiceServer: 'https://s.dev' };
  const server = (async (url: string) =>
    new Response(
      JSON.stringify(
        url.endsWith('/left')
          ? { sessionsLeftToday: 7, perDay: 20 }
          : { token: 'auth_tokens/t', model: 'gemini-3.8-live', sessionsLeftToday: 6 },
      ),
    )) as unknown as typeof fetch;

  it('asks the server without using a session, and passes the count on with each token', async () => {
    const { live } = service(hosted, server);
    expect(await live.sessionsLeft()).toEqual({ left: 7, perDay: 20 });
    expect((await live.token()).sessionsLeftToday).toBe(6);
  });

  it('says nothing for your own key or when the server does not answer', async () => {
    expect(await service({ liveVoice: 'own-key', liveVoiceAgreed: true }).live.sessionsLeft()).toBe(
      undefined,
    );
    const down = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await service(hosted, down).live.sessionsLeft()).toBe(undefined);
  });
});

describe('voice and dialect settings', () => {
  it('passes the chosen voice and dialect to the overlay', () => {
    const on = Settings.parse({ liveVoice: 'hosted', liveVoiceAgreed: true });
    expect(liveConfigOf(on)).toMatchObject({ dialect: 'any', react: true });
    expect(liveConfigOf(on).voice).toBeUndefined();
    const chosen = liveConfigOf({ ...on, liveVoiceVoice: 'Kore', liveVoiceDialect: 'gulf' });
    expect(chosen).toMatchObject({ voice: 'Kore', dialect: 'gulf' });
  });
});
