import type { LinkEvents, LiveLink, SocketLike, ToolResult } from './link.ts';

/** How the app proves who it is: a short-lived token (normal) or an API key (tests, tools). */
export type LiveAuth = { kind: 'token'; token: string } | { kind: 'key'; key: string };

export interface FunctionDeclaration {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
  /** NON_BLOCKING: the model keeps talking while the app works on the call. */
  behavior?: 'BLOCKING' | 'NON_BLOCKING';
}

export interface GeminiLiveOptions {
  auth: LiveAuth;
  model: string;
  systemInstruction: string;
  tools: FunctionDeclaration[];
  /** Prebuilt voice name; the model's default when omitted. */
  voice?: string;
  /**
   * The one language it speaks (BCP 47 like "ar-XA", "en-US"; setting liveVoiceLanguageOnly).
   * Omitted: it follows the player.
   */
  languageCode?: string;
  /**
   * How long the player must be quiet before the model answers. 300 ms measured best
   * (docs/VOICE-LIVE.md); shorter brings nothing.
   */
  silenceMs?: number;
  /** Opens the socket (the browser WebSocket by default). */
  openSocket?: (url: string) => SocketLike;
  /** Defaults to the Gemini API host; tests and proxies can change it. */
  host?: string;
  /**
   * Give up when the session is not set up within this long (default 10 s): a connection that
   * hangs would otherwise leave "Connecting…" on screen forever. 0: wait forever.
   */
  setupTimeoutMs?: number;
  /**
   * Go on with an earlier session (its handle from onResumable): the model keeps what was said
   * before. Handles stay valid for a while after a session ends.
   */
  resumeHandle?: string;
}

export const DEFAULT_LIVE_MODEL = 'gemini-3.8-live';

/** Gemini Live's speech language for a pack language: Arabic "ar-XA", English "en-US". */
export function liveLanguageCode(language: string): string | undefined {
  const base = language.toLowerCase().split('-')[0];
  if (base === 'ar') return 'ar-XA';
  if (base === 'en') return 'en-US';
  return undefined;
}
/** Audio kept before the session is set up: about 8 s of 40 ms chunks. */
const MAX_EARLY_CHUNKS = 200;
const HOST = 'wss://generativelanguage.googleapis.com';

/** The Live endpoint. Tokens only work on v1alpha's "Constrained" method. */
export function liveUrl(auth: LiveAuth, host = HOST): string {
  return auth.kind === 'token'
    ? `${host}/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(auth.token)}`
    : `${host}/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(auth.key)}`;
}

/** The first message on the socket: model, voice, prompt, tools, transcripts, silence wait. */
export function setupMessage(options: GeminiLiveOptions): Record<string, unknown> {
  const model = options.model.startsWith('models/') ? options.model : `models/${options.model}`;
  return {
    setup: {
      model,
      generationConfig: {
        responseModalities: ['AUDIO'],
        ...(options.voice || options.languageCode
          ? {
              speechConfig: {
                ...(options.voice
                  ? { voiceConfig: { prebuiltVoiceConfig: { voiceName: options.voice } } }
                  : {}),
                ...(options.languageCode ? { languageCode: options.languageCode } : {}),
              },
            }
          : {}),
      },
      systemInstruction: { parts: [{ text: options.systemInstruction }] },
      ...(options.tools.length > 0 ? { tools: [{ functionDeclarations: options.tools }] } : {}),
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      // Long talks: the server keeps a handle to go on later, and trims old turns instead of
      // ending the session at its length limit.
      sessionResumption: options.resumeHandle ? { handle: options.resumeHandle } : {},
      contextWindowCompression: { slidingWindow: {} },
      realtimeInputConfig: {
        automaticActivityDetection: {
          endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH',
          silenceDurationMs: options.silenceMs ?? 300,
        },
      },
    },
  };
}

interface ServerMessage {
  setupComplete?: unknown;
  serverContent?: {
    modelTurn?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] };
    turnComplete?: boolean;
    interrupted?: boolean;
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
  };
  toolCall?: { functionCalls?: { id?: string; name?: string; args?: Record<string, unknown> }[] };
  goAway?: { timeLeft?: string };
  sessionResumptionUpdate?: { newHandle?: string; resumable?: boolean };
  error?: { message?: string };
}

const rateOf = (mimeType: string | undefined) =>
  Number(/rate=(\d+)/.exec(mimeType ?? '')?.[1] ?? 24000);

/**
 * Gemini Live over one WebSocket: the player's voice goes up as it is spoken, the companion's
 * voice comes back as it is made. Text, audio and tool results sent before the session is set
 * up wait and go out in order.
 */
export class GeminiLiveLink implements LiveLink {
  readonly #socket: SocketLike;
  readonly #events: LinkEvents;
  #ready = false;
  #closed = false;
  readonly #queue: string[] = [];
  readonly #audioQueue: string[] = [];
  #setupTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: GeminiLiveOptions, events: LinkEvents) {
    this.#events = events;
    const limit = options.setupTimeoutMs ?? 10_000;
    if (limit > 0) {
      this.#setupTimer = setTimeout(() => {
        this.#setupTimer = undefined;
        if (this.#ready || this.#closed) return;
        // Finish first: the socket's own close event then changes nothing.
        this.#finish('The voice service did not answer in time.', true);
        try {
          this.#socket.close(1000, 'setup timeout');
        } catch {
          // already closing
        }
      }, limit);
    }
    const open =
      options.openSocket ?? ((url: string) => new WebSocket(url) as unknown as SocketLike);
    this.#socket = open(liveUrl(options.auth, options.host));
    this.#socket.onopen = () => this.#socket.send(JSON.stringify(setupMessage(options)));
    this.#socket.onmessage = (event) => void this.#onMessage(event.data);
    this.#socket.onerror = () => this.#finish('connection error', true);
    this.#socket.onclose = (event) =>
      this.#finish(event.reason || `closed (${event.code})`, event.code !== 1000);
  }

  get ready(): boolean {
    return this.#ready;
  }

  sendAudio(pcm16Base64: string): void {
    if (this.#closed) return;
    const data = JSON.stringify({
      realtimeInput: { audio: { data: pcm16Base64, mimeType: 'audio/pcm;rate=16000' } },
    });
    // Before setup, keep the last few seconds (the player may start talking while it connects,
    // e.g. right after the wake word); older audio is dropped.
    if (!this.#ready) {
      this.#audioQueue.push(data);
      if (this.#audioQueue.length > MAX_EARLY_CHUNKS) this.#audioQueue.shift();
      return;
    }
    this.#socket.send(data);
  }

  sendText(text: string): void {
    this.#send({ realtimeInput: { text } });
  }

  sendToolResults(results: ToolResult[]): void {
    this.#send({ toolResponse: { functionResponses: results } });
  }

  close(): void {
    if (this.#closed) return;
    try {
      this.#socket.close(1000, 'done');
    } catch {
      // already closing
    }
    this.#finish('done', false);
  }

  #send(message: unknown) {
    if (this.#closed) return;
    const data = JSON.stringify(message);
    if (this.#ready) this.#socket.send(data);
    else this.#queue.push(data);
  }

  async #onMessage(data: unknown) {
    const text =
      typeof data === 'string'
        ? data
        : data instanceof Blob
          ? await data.text()
          : new TextDecoder().decode(data as ArrayBuffer);
    let message: ServerMessage;
    try {
      message = JSON.parse(text) as ServerMessage;
    } catch {
      return;
    }
    if (message.error) return this.#finish(message.error.message ?? 'error', true);
    if (message.setupComplete !== undefined && !this.#ready) {
      this.#ready = true;
      clearTimeout(this.#setupTimer);
      for (const queued of this.#queue.splice(0)) this.#socket.send(queued);
      for (const queued of this.#audioQueue.splice(0)) this.#socket.send(queued);
      this.#events.onReady?.();
    }
    const content = message.serverContent;
    if (content) {
      if (content.interrupted) this.#events.onInterrupted?.();
      if (content.inputTranscription?.text)
        this.#events.onInputText?.(content.inputTranscription.text);
      if (content.outputTranscription?.text)
        this.#events.onOutputText?.(content.outputTranscription.text);
      for (const part of content.modelTurn?.parts ?? []) {
        if (part.inlineData?.data) {
          this.#events.onAudio?.(part.inlineData.data, rateOf(part.inlineData.mimeType));
        }
      }
      if (content.turnComplete) this.#events.onTurnComplete?.();
    }
    for (const call of message.toolCall?.functionCalls ?? []) {
      if (call.name) {
        this.#events.onToolCall?.({ id: call.id ?? '', name: call.name, args: call.args ?? {} });
      }
    }
    const update = message.sessionResumptionUpdate;
    if (update?.resumable && update.newHandle) this.#events.onResumable?.(update.newHandle);
    // The server will end the session soon (sessions have a time limit): end it now, cleanly;
    // the conductor opens a new one when there is something to say.
    if (message.goAway) this.close();
  }

  #finish(reason: string, error: boolean) {
    if (this.#closed) return;
    this.#closed = true;
    this.#ready = false;
    clearTimeout(this.#setupTimer);
    this.#events.onClose?.(reason, error);
  }
}
