import micTapUrl from './mic.worklet.ts?worker&url';
import type { VoiceDevice, WorkerReply, WorkerRequest } from './whisper.worker.ts';

/** Hugging Face repositories of the speech models (the main process allows only these). */
const MODELS = {
  tiny: 'onnx-community/whisper-tiny',
  base: 'onnx-community/whisper-base',
  small: 'onnx-community/whisper-small',
} as const;
export type VoiceModel = keyof typeof MODELS;

/** Whisper hears 16 kHz mono. */
const SAMPLE_RATE = 16_000;

/** Speech recognition on this PC: Whisper in a worker (see whisper.worker.ts). */
export class Recognizer {
  private worker: Worker | undefined;
  private nextId = 1;
  private waiting = new Map<number, (reply: WorkerReply) => void>();
  private loading: Promise<number> | undefined;

  /** Where the model ended up running (after warm()). */
  device: VoiceDevice | undefined;

  constructor(
    private model: VoiceModel,
    private wantedDevice: VoiceDevice | 'auto' = 'auto',
  ) {}

  private start(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./whisper.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (event: MessageEvent<WorkerReply>) => {
        const reply = event.data;
        const id = reply.type === 'loaded' ? 0 : (reply.id ?? 0);
        this.waiting.get(id)?.(reply);
        this.waiting.delete(id);
      };
    }
    return this.worker;
  }

  private ask(request: WorkerRequest, id: number): Promise<WorkerReply> {
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.start().postMessage(request);
    });
  }

  /** Loads the model (downloading it the first time). Resolves with the time it took, in ms. */
  warm(): Promise<number> {
    this.loading ??= this.ask(
      { type: 'load', model: MODELS[this.model], device: this.wantedDevice },
      0,
    ).then((reply) => {
      if (reply.type === 'loaded') {
        this.device = reply.device;
        return reply.ms;
      }
      this.loading = undefined;
      throw new Error(reply.type === 'error' ? reply.message : 'could not load the model');
    });
    return this.loading;
  }

  get ready(): boolean {
    return this.loading !== undefined;
  }

  /** What was said, in the question's language ("ar", "en", "ar-YE"…). */
  async transcribe(samples: Float32Array, language: string): Promise<{ text: string; ms: number }> {
    await this.warm();
    const id = this.nextId++;
    const reply = await this.ask(
      {
        type: 'transcribe',
        id,
        model: MODELS[this.model],
        samples,
        language: language.split('-')[0]?.toLowerCase() || 'en',
      },
      id,
    );
    if (reply.type === 'text') return { text: reply.text.trim(), ms: reply.ms };
    throw new Error(reply.type === 'error' ? reply.message : 'no text');
  }

  dispose() {
    this.worker?.terminate();
    this.worker = undefined;
    this.loading = undefined;
  }
}

export interface Recording {
  samples: Float32Array;
  /** Something louder than background noise was heard. */
  speech: boolean;
}

export interface RecordOptions {
  maxMs?: number;
  waitMs?: number;
  /** Silence after speech that ends the recording. */
  silenceMs?: number;
  /** A shorter pause after speech: `onPause` gets everything so far (to try an early answer). */
  pauseMs?: number;
  onPause?: (samples: Float32Array) => void;
}

let graph: Promise<AudioContext> | undefined;

/**
 * One 16 kHz audio context with the microphone tap loaded, made once and kept (suspended
 * between answers). The audio graph resamples the microphone to 16 kHz, what Whisper hears.
 */
export function audioGraph(): Promise<AudioContext> {
  graph ??= (async () => {
    const context = new AudioContext({ sampleRate: SAMPLE_RATE });
    await context.audioWorklet.addModule(micTapUrl);
    await context.suspend();
    return context;
  })();
  graph.catch(() => {
    graph = undefined;
  });
  return graph;
}

/** Loudness above which the microphone hears speech, not room noise. */
const SPEECH_LEVEL = 0.02;

/**
 * Records from the microphone until the player stops talking (a short silence after speech),
 * after `maxMs`, after `waitMs` without speech, or when `stop` is called. Raw 16 kHz mono
 * samples straight from the audio graph (no encoding), so nothing waits on a file.
 */
export function recordSpeech(options: RecordOptions = {}): {
  done: Promise<Recording>;
  stop: () => void;
  /** When speech was last heard (performance.now()), 0 before any. */
  lastSpeech: () => number;
} {
  const { maxMs = 8_000, waitMs = 5_000, silenceMs = 700, pauseMs = 250, onPause } = options;
  let stopNow = () => {};
  let stopped = false;
  let lastLoud = 0;
  const stop = () => {
    stopped = true;
    stopNow();
  };
  const done = (async (): Promise<Recording> => {
    // The audio graph is ready before the microphone opens, so the first word is not lost.
    const [context, stream] = await Promise.all([
      audioGraph(),
      navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          // Whisper copes with noise itself; Chromium's noise suppression can cut soft words.
          noiseSuppression: false,
        },
      }),
    ]);
    await context.resume();
    try {
      const source = context.createMediaStreamSource(stream);
      const tap = new AudioWorkletNode(context, 'gl-mic-tap');
      const chunks: Float32Array[] = [];
      let length = 0;
      let speech = false;
      let pausedAt = -1;
      // Speech is judged on ~64 ms windows (the audio thread sends 8 ms blocks).
      let windowLength = 0;
      let windowSum = 0;
      const started = performance.now();
      const all = () => {
        const out = new Float32Array(length);
        let at = 0;
        for (const c of chunks) {
          out.set(c, at);
          at += c.length;
        }
        return out;
      };
      await new Promise<void>((resolve) => {
        stopNow = resolve;
        if (stopped) resolve();
        tap.port.onmessage = (event: MessageEvent<Float32Array>) => {
          const block = event.data;
          chunks.push(block);
          length += block.length;
          for (const v of block) windowSum += v * v;
          windowLength += block.length;
          if (windowLength < 1024) return;
          const loud = Math.sqrt(windowSum / windowLength) > SPEECH_LEVEL;
          windowLength = 0;
          windowSum = 0;
          const now = performance.now();
          if (loud) {
            speech = true;
            lastLoud = now;
          }
          const quiet = now - lastLoud;
          if (speech && onPause && quiet >= pauseMs && pausedAt !== lastLoud) {
            pausedAt = lastLoud;
            onPause(all());
          }
          if (
            now - started > maxMs ||
            (!speech && now - started > waitMs) ||
            (speech && quiet > silenceMs)
          ) {
            resolve();
          }
        };
        source.connect(tap);
      });
      tap.port.onmessage = null;
      tap.disconnect();
      source.disconnect();
      return { samples: all(), speech };
    } finally {
      for (const track of stream.getTracks()) track.stop();
      void context.suspend();
    }
  })();
  return { done, stop, lastSpeech: () => lastLoud };
}
