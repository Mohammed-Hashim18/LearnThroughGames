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

/**
 * Records from the microphone until the player stops talking (a short silence after speech),
 * after `maxMs`, after `waitMs` without speech, or when `stop` is called. 16 kHz mono.
 */
export function recordSpeech(
  options: { maxMs?: number; waitMs?: number; silenceMs?: number; onPause?: unknown } = {},
): { done: Promise<Recording>; stop: () => void; lastSpeech: () => number } {
  const { maxMs = 8_000, waitMs = 5_000, silenceMs = 900 } = options;
  let stopNow = () => {};
  const done = (async (): Promise<Recording> => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        // Whisper copes with noise; Chromium's noise suppression and gain control cut words.
        echoCancellation: true,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    const context = new AudioContext();
    try {
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      context.createMediaStreamSource(stream).connect(analyser);
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => chunks.push(e.data);
      const stopped = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
      });
      recorder.start();

      let speech = false;
      const level = new Float32Array(analyser.fftSize);
      const started = performance.now();
      let lastLoud = started;
      await new Promise<void>((resolve) => {
        const timer = setInterval(() => {
          analyser.getFloatTimeDomainData(level);
          let sum = 0;
          for (const v of level) sum += v * v;
          const now = performance.now();
          if (Math.sqrt(sum / level.length) > 0.02) {
            speech = true;
            lastLoud = now;
          }
          const finished =
            now - started > maxMs ||
            (!speech && now - started > waitMs) ||
            (speech && now - lastLoud > silenceMs);
          if (finished) stopNow();
        }, 50);
        stopNow = () => {
          clearInterval(timer);
          resolve();
        };
      });
      recorder.stop();
      await stopped;
      const encoded = await new Blob(chunks, { type: recorder.mimeType }).arrayBuffer();
      // Decoding in a 16 kHz context resamples to what Whisper expects.
      const audio = await new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(encoded);
      return { samples: audio.getChannelData(0), speech };
    } finally {
      for (const track of stream.getTracks()) track.stop();
      void context.close();
    }
  })();
  return { done, stop: () => stopNow(), lastSpeech: () => -1 };
}

export const audioGraph = () => Promise.resolve();
