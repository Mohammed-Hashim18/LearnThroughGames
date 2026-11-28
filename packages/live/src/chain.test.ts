import { describe, expect, it } from 'vitest';
import { pcm16ToBase64 } from './audio.ts';
import {
  ChainBrain,
  type ChainInput,
  ChainLink,
  type ChainOutput,
  openAiTools,
  UtteranceDetector,
  wavFile,
} from './chain.ts';
import { toolDeclarations } from './tools.ts';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('openAiTools', () => {
  it('turns Gemini declarations into OpenAI function tools', () => {
    const tools = openAiTools(toolDeclarations());
    expect(tools[0]?.function.name).toBe('submit_answer');
    expect(tools[0]?.function.parameters).toMatchObject({
      type: 'object',
      properties: { choice: { type: 'integer' }, true_or_false: { type: 'boolean' } },
    });
    expect(tools[1]?.function.parameters).toEqual({ type: 'object', properties: {} });
  });
});

describe('wavFile', () => {
  it('writes a 16 kHz mono WAV header', () => {
    const wav = wavFile(new Int16Array([1, 2, 3]));
    expect(wav.length).toBe(50);
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe('RIFF');
    expect(new DataView(wav.buffer).getUint32(24, true)).toBe(16000);
  });
});

describe('UtteranceDetector', () => {
  const tone = (ms: number, level = 0.3) =>
    new Int16Array((16 * ms) | 0).map((_, i) => (i % 2 ? 1 : -1) * level * 0x7fff);
  const quiet = (ms: number) => new Int16Array((16 * ms) | 0);

  it('reports a sentence after a quiet moment', () => {
    const got: Int16Array[] = [];
    let starts = 0;
    const d = new UtteranceDetector(
      (p) => got.push(p),
      { silenceMs: 300 },
      () => starts++,
    );
    for (let i = 0; i < 5; i++) d.push(quiet(40));
    for (let i = 0; i < 10; i++) d.push(tone(40));
    expect(starts).toBe(1);
    for (let i = 0; i < 7; i++) d.push(quiet(40));
    expect(got).toHaveLength(0);
    d.push(quiet(40));
    expect(got).toHaveLength(1);
    // Includes the speech and a bit of audio before it.
    expect(got[0]?.length).toBeGreaterThan(16 * 400);
  });

  it('reports the start of a long sentence early, and can hand over what it heard', () => {
    const early: Int16Array[] = [];
    const got: Int16Array[] = [];
    const d = new UtteranceDetector(
      (p) => got.push(p),
      { silenceMs: 300, earlyMs: 400 },
      undefined,
      (p) => early.push(p),
    );
    for (let i = 0; i < 12; i++) d.push(tone(40));
    expect(early).toHaveLength(1);
    expect(early[0]?.length).toBeGreaterThanOrEqual(16 * 400);
    const all = d.takeAll();
    expect(all.length).toBe(16 * 480);
    for (let i = 0; i < 10; i++) d.push(quiet(40));
    expect(got).toHaveLength(0); // handed over: not reported again
  });

  it('ignores short clicks', () => {
    const got: Int16Array[] = [];
    const d = new UtteranceDetector((p) => got.push(p), { silenceMs: 200, minSpeechMs: 200 });
    d.push(tone(40));
    for (let i = 0; i < 10; i++) d.push(quiet(40));
    expect(got).toHaveLength(0);
  });
});

describe('ChainBrain', () => {
  it('transcribes, chats with tools and passes tool results back', async () => {
    const calls: { url: string; body: unknown }[] = [];
    const replies: unknown[] = [
      { text: 'I think it is the heart' },
      {
        choices: [
          {
            message: {
              content: 'Hmm…',
              tool_calls: [
                {
                  id: 't1',
                  type: 'function',
                  function: { name: 'submit_answer', arguments: '{"choice":2}' },
                },
              ],
            },
          },
        ],
      },
      { choices: [{ message: { content: 'Yes! The heart pumps blood.' } }] },
    ];
    const brain = new ChainBrain({
      apiKey: 'gsk_x',
      model: 'm',
      systemInstruction: 'sys',
      tools: toolDeclarations(),
      language: 'en-US',
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({
          url,
          body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body,
        });
        expect(new Headers(init.headers).get('authorization')).toBe('Bearer gsk_x');
        return new Response(JSON.stringify(replies.shift()));
      }) as unknown as typeof fetch,
    });
    const first = await brain.step({
      kind: 'audio',
      pcm16Base64: pcm16ToBase64(new Int16Array(160)),
    });
    expect(first).toEqual({
      heard: 'I think it is the heart',
      say: 'Hmm…',
      toolCalls: [{ id: 't1', name: 'submit_answer', args: { choice: 2 } }],
    });
    expect(calls[0]?.url).toBe('https://api.groq.com/openai/v1/audio/transcriptions');
    const form = calls[0]?.body as FormData;
    expect(form.get('model')).toBe('whisper-large-v3-turbo');
    expect(form.get('language')).toBe('en');
    const second = await brain.step({
      kind: 'tools',
      results: [{ id: 't1', name: 'submit_answer', response: { correct: true } }],
    });
    expect(second).toEqual({ say: 'Yes! The heart pumps blood.' });
    const chat = calls[2]?.body as { messages: { role: string }[] };
    expect(chat.messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool']);
  });

  it('closes unanswered tool calls before the next message', async () => {
    const bodies: { messages: { role: string; content?: string }[] }[] = [];
    const replies = [
      {
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                { id: 'a', type: 'function', function: { name: 'get_hint', arguments: '' } },
              ],
            },
          },
        ],
      },
      { choices: [{ message: { content: 'ok' } }] },
    ];
    const brain = new ChainBrain({
      apiKey: 'k',
      model: 'm',
      systemInstruction: 's',
      tools: [],
      fetch: (async (_u: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify(replies.shift()));
      }) as unknown as typeof fetch,
    });
    await brain.step({ kind: 'note', text: 'one' });
    await brain.step({ kind: 'note', text: 'two' });
    expect(bodies[1]?.messages.map((m) => m.role)).toEqual([
      'system',
      'user',
      'assistant',
      'tool',
      'user',
    ]);
  });

  it('explains service errors', async () => {
    const brain = new ChainBrain({
      apiKey: 'k',
      model: 'gone',
      systemInstruction: 's',
      tools: [],
      fetch: (async () =>
        new Response(JSON.stringify({ error: { message: 'model gone does not exist' } }), {
          status: 404,
        })) as unknown as typeof fetch,
    });
    await expect(brain.step({ kind: 'note', text: 'x' })).rejects.toThrow(
      'Groq 404: model gone does not exist',
    );
  });
});

describe('ChainLink', () => {
  it('runs steps one at a time and reports replies, tool calls and failures', async () => {
    const inputs: ChainInput[] = [];
    const outputs: (ChainOutput | Error)[] = [
      { say: 'Which organ pumps blood?' },
      { heard: 'the heart', toolCalls: [{ id: '1', name: 'submit_answer', args: { choice: 2 } }] },
      new Error('Groq 500: busy'),
    ];
    let ended = 0;
    const seen: string[] = [];
    const link = new ChainLink(
      {
        step: async (input) => {
          inputs.push(input);
          const out = outputs.shift();
          if (out instanceof Error) throw out;
          return out ?? {};
        },
        end: () => ended++,
      },
      {
        onReady: () => seen.push('ready'),
        onSpeak: (t) => seen.push(`speak ${t}`),
        onInputText: (t) => seen.push(`heard ${t}`),
        onToolCall: (c) => seen.push(`tool ${c.name}`),
        onTurnComplete: () => seen.push('turn'),
        onClose: (r, e) => seen.push(`close ${r} ${e}`),
      },
      { silenceMs: 80, minSpeechMs: 40 },
    );
    link.sendText('[GAME] question');
    const loud = new Int16Array(640).map((_, i) => (i % 2 ? 9000 : -9000));
    link.sendAudio(pcm16ToBase64(loud));
    link.sendAudio(pcm16ToBase64(loud));
    link.sendAudio(pcm16ToBase64(new Int16Array(640)));
    link.sendAudio(pcm16ToBase64(new Int16Array(640)));
    link.sendText('[GAME] another');
    for (let i = 0; i < 5; i++) await flush();
    expect(inputs.map((i) => i.kind)).toEqual(['note', 'audio', 'note']);
    expect(seen).toEqual([
      'ready',
      'speak Which organ pumps blood?',
      'turn',
      'heard the heart',
      'tool submit_answer',
      'turn',
      'close Groq 500: busy true',
    ]);
    expect(ended).toBe(1);
  });
});
