import { base64ToPcm16, floatToPcm16, pcm16ToBase64 } from './audio.ts';
import type { FunctionDeclaration } from './gemini-live.ts';
import type { LinkEvents, LiveLink, ToolCall, ToolResult } from './link.ts';

/**
 * The chain engine: speech-to-text, then a text model with the same tools, then the app speaks
 * the reply with local voices. Slower than Gemini Live (each step waits for the one before),
 * but it works with any OpenAI-compatible service (Groq by default) and open models.
 *
 * ChainBrain holds the key and runs where the key is (the main process). ChainLink runs in the
 * overlay: it cuts the microphone stream into sentences and sends them over a ChainTransport.
 */

// ─── Brain (main process) ─────────────────────────────────────────────────────

export interface ChainBrainOptions {
  apiKey: string;
  model: string;
  systemInstruction: string;
  tools: FunctionDeclaration[];
  /** Default: Groq's OpenAI-compatible API. */
  baseUrl?: string;
  /** Speech-to-text model (default whisper-large-v3-turbo). */
  sttModel?: string;
  language?: string;
  fetch?: typeof fetch;
}

/** One step of the conversation, from the overlay. */
export type ChainInput =
  | { kind: 'audio'; pcm16Base64: string }
  | { kind: 'note'; text: string }
  | { kind: 'tools'; results: ToolResult[] };

export interface ChainOutput {
  /** What the player said (audio input). */
  heard?: string;
  /** What the companion says. */
  say?: string;
  toolCalls?: ToolCall[];
}

type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | {
      role: 'assistant';
      content: string | null;
      tool_calls?: {
        id: string;
        type: 'function';
        function: { name: string; arguments: string };
      }[];
    }
  | { role: 'tool'; tool_call_id: string; content: string };

const GROQ = 'https://api.groq.com/openai/v1';

/** Gemini-style declarations (OBJECT, STRING…) → OpenAI function tools (object, string…). */
export function openAiTools(tools: FunctionDeclaration[]) {
  const lower = (schema: unknown): unknown => {
    if (Array.isArray(schema)) return schema.map(lower);
    if (!schema || typeof schema !== 'object') return schema;
    return Object.fromEntries(
      Object.entries(schema).map(([k, v]) => [
        k,
        k === 'type' && typeof v === 'string' ? v.toLowerCase() : lower(v),
      ]),
    );
  };
  return tools.map((t) => ({
    type: 'function' as const,
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters ? lower(t.parameters) : { type: 'object', properties: {} },
    },
  }));
}

/** A 16 kHz mono 16-bit WAV file around PCM. */
export function wavFile(pcm: Int16Array, rate = 16000): Uint8Array {
  const out = new Uint8Array(44 + pcm.byteLength);
  const view = new DataView(out.buffer);
  const ascii = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + pcm.byteLength, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, pcm.byteLength, true);
  out.set(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength), 44);
  return out;
}

export class ChainBrain {
  readonly #o: ChainBrainOptions;
  readonly #messages: ChatMessage[];
  /** Tool calls the model made that still wait for a result. */
  readonly #open = new Set<string>();

  constructor(options: ChainBrainOptions) {
    this.#o = options;
    this.#messages = [{ role: 'system', content: options.systemInstruction }];
  }

  async step(input: ChainInput): Promise<ChainOutput> {
    const out: ChainOutput = {};
    if (input.kind === 'audio') {
      const heard = (await this.#transcribe(input.pcm16Base64)).trim();
      if (!heard) return out;
      out.heard = heard;
      this.#messages.push({ role: 'user', content: heard });
    } else if (input.kind === 'note') {
      this.#messages.push({ role: 'user', content: input.text });
    } else {
      for (const result of input.results) {
        if (!this.#open.delete(result.id)) continue;
        this.#messages.push({
          role: 'tool',
          tool_call_id: result.id,
          content: JSON.stringify(result.response),
        });
      }
      // Wait until every call of the last turn has its result.
      if (this.#open.size > 0) return out;
    }
    // A user message cannot follow unanswered tool calls: close them first.
    for (const id of this.#open) {
      this.#messages.splice(this.#messages.length - 1, 0, {
        role: 'tool',
        tool_call_id: id,
        content: JSON.stringify({ error: 'cancelled' }),
      });
    }
    this.#open.clear();
    const reply = await this.#chat();
    if (reply.content?.trim()) out.say = reply.content.trim();
    if (reply.tool_calls?.length) {
      out.toolCalls = reply.tool_calls.map((c) => {
        this.#open.add(c.id);
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(c.function.arguments || '{}') as Record<string, unknown>;
        } catch {
          // a model sent broken JSON: no arguments; the conductor explains what is missing
        }
        return { id: c.id, name: c.function.name, args };
      });
    }
    this.#messages.push({
      role: 'assistant',
      content: reply.content ?? null,
      ...(reply.tool_calls?.length ? { tool_calls: reply.tool_calls } : {}),
    });
    // Keep the conversation short: the system prompt and the last 30 messages, never starting
    // with a tool result (it must follow its call).
    while (this.#messages.length > 31 || this.#messages[1]?.role === 'tool') {
      this.#messages.splice(1, 1);
    }
    return out;
  }

  async #transcribe(pcm16Base64: string): Promise<string> {
    const form = new FormData();
    const wav = wavFile(base64ToPcm16(pcm16Base64));
    form.append('file', new Blob([wav.buffer as ArrayBuffer], { type: 'audio/wav' }), 'speech.wav');
    form.append('model', this.#o.sttModel ?? 'whisper-large-v3-turbo');
    if (this.#o.language) form.append('language', this.#o.language.split('-')[0] ?? 'en');
    form.append('response_format', 'json');
    const data = (await this.#call('/audio/transcriptions', form)) as { text?: string };
    return data.text ?? '';
  }

  async #chat() {
    const data = (await this.#call(
      '/chat/completions',
      JSON.stringify({
        model: this.#o.model,
        messages: this.#messages,
        tools: openAiTools(this.#o.tools),
        tool_choice: 'auto',
        temperature: 0.6,
        max_tokens: 300,
      }),
    )) as {
      choices?: {
        message?: {
          content?: string | null;
          tool_calls?: {
            id: string;
            type: 'function';
            function: { name: string; arguments: string };
          }[];
        };
      }[];
    };
    return data.choices?.[0]?.message ?? {};
  }

  async #call(path: string, body: FormData | string): Promise<unknown> {
    const doFetch = this.#o.fetch ?? fetch;
    const response = await doFetch(`${this.#o.baseUrl ?? GROQ}${path}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.#o.apiKey}`,
        ...(typeof body === 'string' ? { 'content-type': 'application/json' } : {}),
      },
      body,
    });
    const text = await response.text();
    if (!response.ok) {
      let message = text.slice(0, 300);
      try {
        message = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? message;
      } catch {
        // not JSON
      }
      throw new Error(`Groq ${response.status}: ${message}`);
    }
    return JSON.parse(text);
  }
}

// ─── Overlay side ─────────────────────────────────────────────────────────────

/** Carries chain steps to the brain (IPC to the main process in the app). */
export interface ChainTransport {
  step(input: ChainInput): Promise<ChainOutput>;
  end(): void;
}

export interface UtteranceOptions {
  /** RMS level that counts as speech (0-1). */
  threshold?: number;
  /** Quiet time that ends a sentence. */
  silenceMs?: number;
  /** Shorter sounds are ignored (coughs, clicks). */
  minSpeechMs?: number;
  /** A sentence is cut here at the latest. */
  maxMs?: number;
  /** Also report the first part of a long sentence after this much speech (0 = never). */
  earlyMs?: number;
}

function join(chunks: Int16Array[]): Int16Array {
  const all = new Int16Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) {
    all.set(c, o);
    o += c.length;
  }
  return all;
}

/**
 * Cuts a 16 kHz microphone stream into sentences by loudness: speech starts above the
 * threshold and ends after a quiet moment. Simple on purpose; Gemini Live does this on its side.
 */
export class UtteranceDetector {
  readonly #o: Required<UtteranceOptions>;
  #chunks: Int16Array[] = [];
  #speechMs = 0;
  #quietMs = 0;
  #totalMs = 0;
  #speaking = false;

  #earlySent = false;

  constructor(
    readonly onUtterance: (pcm: Int16Array) => void,
    options: UtteranceOptions = {},
    readonly onSpeechStart?: () => void,
    /** The first `earlyMs` of a sentence that is still going on (to check for a wake word early). */
    readonly onEarly?: (pcm: Int16Array) => void,
  ) {
    this.#o = {
      threshold: 0.02,
      silenceMs: 600,
      minSpeechMs: 250,
      maxMs: 15_000,
      earlyMs: 0,
      ...options,
    };
  }

  /** Everything heard of the sentence so far; the sentence then ends without being reported. */
  takeAll(): Int16Array {
    const all = join(this.#chunks);
    this.#chunks = [];
    this.#speaking = false;
    return all;
  }

  push(pcm: Int16Array): void {
    const ms = (pcm.length / 16000) * 1000;
    let sum = 0;
    for (const v of pcm) sum += (v / 0x8000) ** 2;
    const loud = Math.sqrt(sum / Math.max(1, pcm.length)) >= this.#o.threshold;
    if (!this.#speaking) {
      // Keep a little audio before speech starts so the first sound is not cut.
      this.#chunks.push(pcm);
      if (this.#chunks.length > 8) this.#chunks.shift();
      if (!loud) return;
      this.#speaking = true;
      this.#speechMs = 0;
      this.#quietMs = 0;
      this.#totalMs = 0;
      this.#earlySent = false;
      this.onSpeechStart?.();
    } else {
      this.#chunks.push(pcm);
    }
    this.#totalMs += ms;
    if (loud) {
      this.#speechMs += ms;
      this.#quietMs = 0;
    } else {
      this.#quietMs += ms;
    }
    if (
      this.onEarly &&
      this.#o.earlyMs > 0 &&
      !this.#earlySent &&
      this.#totalMs >= this.#o.earlyMs &&
      this.#quietMs < this.#o.silenceMs
    ) {
      this.#earlySent = true;
      this.onEarly(join(this.#chunks));
    }
    if (this.#quietMs >= this.#o.silenceMs || this.#totalMs >= this.#o.maxMs) {
      const chunks = this.#chunks;
      const enough = this.#speechMs >= this.#o.minSpeechMs;
      this.#chunks = [];
      this.#speaking = false;
      if (!enough) return;
      this.onUtterance(join(chunks));
    }
  }
}

/**
 * A LiveLink over the chain: notes and tool results go to the brain one at a time; sentences
 * from the microphone go as audio. Replies come back as text to speak (onSpeak).
 */
export class ChainLink implements LiveLink {
  readonly #transport: ChainTransport;
  readonly #events: LinkEvents;
  readonly #detector: UtteranceDetector;
  #queue: Promise<void> = Promise.resolve();
  #closed = false;

  constructor(transport: ChainTransport, events: LinkEvents, vad: UtteranceOptions = {}) {
    this.#transport = transport;
    this.#events = events;
    this.#detector = new UtteranceDetector(
      (pcm) => this.#run({ kind: 'audio', pcm16Base64: pcm16ToBase64(pcm) }),
      vad,
      // The player started talking: stop the companion's voice.
      () => this.#events.onInterrupted?.(),
    );
    queueMicrotask(() => this.#events.onReady?.());
  }

  sendAudio(pcm16Base64: string): void {
    if (!this.#closed) this.#detector.push(base64ToPcm16(pcm16Base64));
  }

  /** For callers that have float samples already. */
  sendFloat(samples: Float32Array, rate: number): void {
    if (!this.#closed) this.#detector.push(floatToPcm16(samples, rate));
  }

  sendText(text: string): void {
    this.#run({ kind: 'note', text });
  }

  sendToolResults(results: ToolResult[]): void {
    this.#run({ kind: 'tools', results });
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#transport.end();
    this.#events.onClose?.('done', false);
  }

  #run(input: ChainInput) {
    this.#queue = this.#queue.then(async () => {
      if (this.#closed) return;
      try {
        const out = await this.#transport.step(input);
        if (this.#closed) return;
        if (out.heard) this.#events.onInputText?.(out.heard);
        if (out.say) {
          this.#events.onOutputText?.(out.say);
          this.#events.onSpeak?.(out.say);
        }
        for (const call of out.toolCalls ?? []) this.#events.onToolCall?.(call);
        if (out.say || out.heard) this.#events.onTurnComplete?.();
      } catch (error) {
        if (this.#closed) return;
        this.#closed = true;
        this.#transport.end();
        this.#events.onClose?.(error instanceof Error ? error.message : String(error), true);
      }
    });
  }
}
