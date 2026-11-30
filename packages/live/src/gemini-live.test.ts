import { describe, expect, it } from 'vitest';
import {
  base64ToBytes,
  base64ToPcm16,
  bytesToBase64,
  floatToPcm16,
  pcm16ToBase64,
} from './audio.ts';
import { GeminiLiveLink, liveLanguageCode, liveUrl, setupMessage } from './gemini-live.ts';
import type { SocketLike } from './link.ts';
import { systemPrompt } from './prompt.ts';
import { mintLiveToken } from './token.ts';
import { answerText, toolAnswer } from './tools.ts';

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: unknown[] = [];
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close(code = 1000, reason = '') {
    this.onclose?.({ code, reason });
  }
  receive(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('GeminiLiveLink', () => {
  it('gives up when the session is not set up in time', async () => {
    let socket: FakeSocket | undefined;
    const closed: [string, boolean][] = [];
    new GeminiLiveLink(
      {
        auth: { kind: 'token', token: 't' },
        model: 'm',
        systemInstruction: '',
        tools: [],
        setupTimeoutMs: 20,
        openSocket: (u) => (socket = new FakeSocket(u)),
      },
      { onClose: (reason, error) => closed.push([reason, error]) },
    );
    expect(socket).toBeDefined();
    await new Promise((r) => setTimeout(r, 40));
    expect(closed).toEqual([['The voice service did not answer in time.', true]]);
  });

  it('uses the token endpoint for tokens and the key endpoint for keys', () => {
    expect(liveUrl({ kind: 'token', token: 'auth_tokens/abc' })).toContain(
      'v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=auth_tokens%2Fabc',
    );
    expect(liveUrl({ kind: 'key', key: 'k' })).toContain(
      'v1beta.GenerativeService.BidiGenerateContent?key=k',
    );
  });

  it('sets up audio replies, transcripts, tools and a short silence wait', () => {
    const setup = setupMessage({
      auth: { kind: 'key', key: 'k' },
      model: 'gemini-x-live',
      systemInstruction: 'hi',
      tools: [{ name: 't', description: 'd' }],
    }).setup as Record<string, any>;
    expect(setup.model).toBe('models/gemini-x-live');
    expect(setup.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(setup.tools[0].functionDeclarations[0].name).toBe('t');
    expect(setup.inputAudioTranscription).toEqual({});
    expect(setup.realtimeInputConfig.automaticActivityDetection.silenceDurationMs).toBe(300);
  });

  it('only the pack language: it speaks one language (ar-XA, en-US), with the voice kept', () => {
    expect(liveLanguageCode('ar-YE')).toBe('ar-XA');
    expect(liveLanguageCode('en')).toBe('en-US');
    expect(liveLanguageCode('fr')).toBeUndefined();
    const setup = setupMessage({
      auth: { kind: 'key', key: 'k' },
      model: 'm',
      systemInstruction: 'hi',
      tools: [],
      voice: 'Kore',
      languageCode: 'ar-XA',
    }).setup as Record<string, any>;
    expect(setup.generationConfig.speechConfig).toEqual({
      voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
      languageCode: 'ar-XA',
    });
  });

  it('queues text until set up, then reports audio, transcripts, tools and turns', async () => {
    let socket: FakeSocket | undefined;
    const seen: string[] = [];
    const link = new GeminiLiveLink(
      {
        auth: { kind: 'token', token: 't' },
        model: 'm',
        systemInstruction: 's',
        tools: [],
        openSocket: (url) => (socket = new FakeSocket(url)),
      },
      {
        onReady: () => seen.push('ready'),
        onAudio: (d, rate) => seen.push(`audio ${d} ${rate}`),
        onInputText: (t) => seen.push(`in ${t}`),
        onOutputText: (t) => seen.push(`out ${t}`),
        onToolCall: (c) => seen.push(`tool ${c.name} ${JSON.stringify(c.args)}`),
        onInterrupted: () => seen.push('interrupted'),
        onTurnComplete: () => seen.push('turn'),
        onClose: (r, e) => seen.push(`close ${r} ${e}`),
      },
    );
    const s = socket as FakeSocket;
    s.onopen?.({});
    expect(s.sent[0]).toHaveProperty('setup');
    link.sendText('[GAME] hello');
    link.sendAudio('EARLY'); // kept until the session is set up (e.g. right after the wake word)
    expect(s.sent).toHaveLength(1);
    s.receive({ setupComplete: {} });
    await flush();
    expect(s.sent[1]).toEqual({ realtimeInput: { text: '[GAME] hello' } });
    expect(s.sent[2]).toEqual({
      realtimeInput: { audio: { data: 'EARLY', mimeType: 'audio/pcm;rate=16000' } },
    });
    link.sendAudio('AAAA');
    s.sent.splice(2, 1);
    expect(s.sent[2]).toEqual({
      realtimeInput: { audio: { data: 'AAAA', mimeType: 'audio/pcm;rate=16000' } },
    });
    s.receive({ serverContent: { inputTranscription: { text: 'the heart' } } });
    s.receive({
      toolCall: { functionCalls: [{ id: '1', name: 'submit_answer', args: { choice: 2 } }] },
    });
    s.receive({
      serverContent: {
        modelTurn: { parts: [{ inlineData: { data: 'QQ==', mimeType: 'audio/pcm;rate=24000' } }] },
        outputTranscription: { text: 'Yes!' },
      },
    });
    s.receive({ serverContent: { interrupted: true } });
    s.receive({ serverContent: { turnComplete: true } });
    await flush();
    link.sendToolResults([{ id: '1', name: 'submit_answer', response: { correct: true } }]);
    expect(s.sent[3]).toEqual({
      toolResponse: {
        functionResponses: [{ id: '1', name: 'submit_answer', response: { correct: true } }],
      },
    });
    link.close();
    expect(seen).toEqual([
      'ready',
      'in the heart',
      'tool submit_answer {"choice":2}',
      'out Yes!',
      'audio QQ== 24000',
      'interrupted',
      'turn',
      'close done false',
    ]);
  });

  it('reports a failure when the server closes the socket with an error', () => {
    let socket: FakeSocket | undefined;
    const closes: [string, boolean][] = [];
    new GeminiLiveLink(
      {
        auth: { kind: 'key', key: 'k' },
        model: 'm',
        systemInstruction: '',
        tools: [],
        openSocket: (u) => (socket = new FakeSocket(u)),
      },
      { onClose: (r, e) => closes.push([r, e]) },
    );
    socket?.close(1007, 'model not found');
    socket?.close(1000, 'again');
    expect(closes).toEqual([['model not found', true]]);
  });
});

describe('tools', () => {
  const mc = { kind: 'multiple-choice' as const, prompt: 'p', choices: ['a', 'b', 'c'] };
  it('turns tool arguments into answers', () => {
    expect(toolAnswer({ choice: 3 }, mc)).toEqual({
      ok: true,
      answer: { kind: 'choice', index: 2 },
    });
    expect(toolAnswer({ choice: '2' }, mc)).toEqual({
      ok: true,
      answer: { kind: 'choice', index: 1 },
    });
    expect(toolAnswer({ choice: 0 }, mc).ok).toBe(false);
    expect(toolAnswer({ true_or_false: false }, { kind: 'true-false', prompt: 'p' })).toEqual({
      ok: true,
      answer: { kind: 'boolean', value: false },
    });
    expect(toolAnswer({ text: ' heart ' }, { kind: 'typed', prompt: 'p' })).toEqual({
      ok: true,
      answer: { kind: 'text', value: 'heart' },
    });
    expect(toolAnswer({ text: '' }, { kind: 'typed', prompt: 'p' }).ok).toBe(false);
    expect(toolAnswer({}, { kind: 'ordering', prompt: 'p', items: [] }).ok).toBe(false);
  });
  it('turns a spoken order or set of pairs into the items’ own words', () => {
    const order = { kind: 'ordering' as const, prompt: 'p', items: ['Seed', 'Sprout', 'Tree'] };
    expect(toolAnswer({ order: ['seed', 'a sprout', '3'] }, order)).toEqual({
      ok: true,
      answer: { kind: 'order', items: ['Seed', 'Sprout', 'Tree'] },
    });
    expect(toolAnswer({ order: ['seed', 'tree'] }, order).ok).toBe(false); // one missing
    expect(toolAnswer({ order: ['seed', 'seed', 'tree'] }, order).ok).toBe(false); // twice
    expect(toolAnswer({ order: ['seed', 'rock', 'tree'] }, order).ok).toBe(false); // unknown
    const match = {
      kind: 'matching' as const,
      prompt: 'p',
      left: ['Fish', 'Bird'],
      right: ['Feathers', 'Scales'],
    };
    expect(toolAnswer({ matches: ['scales', 'feathers'] }, match)).toEqual({
      ok: true,
      answer: { kind: 'pairs', right: ['Scales', 'Feathers'] },
    });
    expect(toolAnswer({ matches: ['scales'] }, match).ok).toBe(false);
  });
  it('says answers in words', () => {
    expect(answerText({ kind: 'choice', index: 1 }, mc)).toBe('2. b');
    expect(answerText({ kind: 'boolean', value: true }, mc)).toBe('true');
  });
});

describe('prompt', () => {
  it('names the language and the game and forbids disclaimers', () => {
    const text = systemPrompt({ language: 'ar-YE', gameName: 'Hollow Knight' });
    expect(text).toContain('Speak Arabic');
    expect(text).toContain('Hollow Knight');
    expect(text).toContain('disclaimers');
    expect(text).toContain('[GAME]');
    expect(systemPrompt({ language: 'en', keepPlaying: true })).toContain('game keeps running');
  });
});

describe('audio', () => {
  it('round-trips base64 like btoa', () => {
    for (const bytes of [[], [1], [1, 2], [1, 2, 3], [255, 0, 128, 7, 9]]) {
      const b = new Uint8Array(bytes);
      expect(bytesToBase64(b)).toBe(Buffer.from(b).toString('base64'));
      expect([...base64ToBytes(bytesToBase64(b))]).toEqual(bytes);
    }
    const pcm = new Int16Array([0, 1000, -1000, 32767, -32768]);
    expect([...base64ToPcm16(pcm16ToBase64(pcm))]).toEqual([...pcm]);
  });
  it('downsamples 48 kHz floats to 16 kHz PCM', () => {
    const out = floatToPcm16(new Float32Array(48).fill(0.5), 48000);
    expect(out).toHaveLength(16);
    expect(out[0]).toBe(Math.floor(0.5 * 0x7fff));
    expect(floatToPcm16(new Float32Array([2, -2, 0]), 16000)).toEqual(
      new Int16Array([32767, -32768, 0]),
    );
  });
});

describe('mintLiveToken', () => {
  it('asks for a one-use token locked to the model', async () => {
    let body: any;
    let key = '';
    const token = await mintLiveToken({
      apiKey: 'KEY',
      model: 'models/gemini-live',
      now: () => Date.UTC(2026, 0, 1),
      fetch: (async (_url: string, init: RequestInit) => {
        body = JSON.parse(String(init.body));
        key = new Headers(init.headers).get('x-goog-api-key') ?? '';
        return new Response(JSON.stringify({ name: 'auth_tokens/xyz' }));
      }) as typeof fetch,
    });
    expect(key).toBe('KEY');
    expect(body).toEqual({
      uses: 1,
      expireTime: '2026-01-01T00:15:00.000Z',
      newSessionExpireTime: '2026-01-01T00:01:00.000Z',
      bidiGenerateContentSetup: {
        model: 'models/gemini-live',
        generationConfig: { responseModalities: ['AUDIO'] },
      },
      fieldMask: 'model,generationConfig.responseModalities',
    });
    expect(token).toMatchObject({ token: 'auth_tokens/xyz', model: 'gemini-live' });
  });
  it('explains failures', async () => {
    await expect(
      mintLiveToken({
        apiKey: 'bad',
        model: 'm',
        fetch: (async () =>
          new Response(JSON.stringify({ error: { message: 'API key not valid' } }), {
            status: 400,
          })) as unknown as typeof fetch,
      }),
    ).rejects.toThrow('Gemini token: 400 API key not valid');
  });
});

describe('GeminiLiveLink early audio', () => {
  it('keeps only the last 8 seconds before set-up', async () => {
    let socket: FakeSocket | undefined;
    const link = new GeminiLiveLink(
      {
        auth: { kind: 'key', key: 'k' },
        model: 'm',
        systemInstruction: '',
        tools: [],
        openSocket: (u) => (socket = new FakeSocket(u)),
      },
      {},
    );
    for (let i = 0; i < 250; i++) link.sendAudio(String(i));
    socket?.receive({ setupComplete: {} });
    await flush();
    const audio = (socket?.sent ?? []).filter(
      (m) => (m as { realtimeInput?: unknown }).realtimeInput,
    );
    expect(audio).toHaveLength(200);
    expect(audio[0]).toMatchObject({ realtimeInput: { audio: { data: '50' } } });
  });
});

describe('voice, dialect and long talks', () => {
  it('asks for the chosen Arabic, and nothing extra when it is "any"', () => {
    expect(systemPrompt({ language: 'ar', dialect: 'yemeni' })).toContain('Yemeni Arabic');
    expect(systemPrompt({ language: 'ar', dialect: 'any' })).not.toContain('When you speak Arabic');
  });

  it('sets the voice, keeps a resume handle and trims old turns in long talks', () => {
    const setup = setupMessage({
      auth: { kind: 'token', token: 't' },
      model: 'm',
      systemInstruction: '',
      tools: [],
      voice: 'Kore',
      resumeHandle: 'h1',
    }).setup as Record<string, unknown>;
    expect(JSON.stringify(setup.generationConfig)).toContain('"voiceName":"Kore"');
    expect(setup.sessionResumption).toEqual({ handle: 'h1' });
    expect(setup.contextWindowCompression).toEqual({ slidingWindow: {} });
  });
});
