/// <reference lib="webworker" />
import { type AutomaticSpeechRecognitionPipeline, env, pipeline } from '@huggingface/transformers';
// The ONNX runtime ships with the app (no CDN): Vite copies these two files next to the worker.
import ortMjs from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';

/**
 * Speech recognition (Whisper) in a worker, so the overlay never stutters. Everything runs on
 * this PC. Model files come from glvoice://models/ (the main process keeps them in the app's
 * config folder and downloads them once, see main/voice-models.ts); this worker cannot reach
 * the internet.
 */
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = 'glvoice://models/';
env.useBrowserCache = false;
env.useWasmCache = false;
const onnx = env.backends.onnx as { wasm?: { wasmPaths?: unknown; numThreads?: number } };
if (onnx.wasm) {
  onnx.wasm.wasmPaths = {
    mjs: new URL(ortMjs, self.location.href).href,
    wasm: new URL(ortWasm, self.location.href).href,
  };
  // Threads need SharedArrayBuffer (the main process turns it on); otherwise one thread.
  onnx.wasm.numThreads =
    typeof SharedArrayBuffer === 'function'
      ? Math.max(1, Math.min(8, Math.floor((navigator.hardwareConcurrency || 2) / 2)))
      : 1;
}

/** Where the model runs: the graphics card when there is one (much faster), else the CPU. */
export type VoiceDevice = 'webgpu' | 'wasm';

async function hasWebGpu(): Promise<boolean> {
  try {
    const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    return Boolean(gpu && (await gpu.requestAdapter()));
  } catch {
    return false;
  }
}

/** Per device: the GPU wants the full encoder (fast and exact), the CPU the small q8 files. */
const DTYPES = {
  webgpu: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
  wasm: 'q8',
} as const;

/** One second of silence, run once after loading so the first real answer is not slow. */
const SILENCE = new Float32Array(16_000);

export type WorkerRequest =
  | { type: 'load'; model: string; device?: VoiceDevice | 'auto' }
  | { type: 'transcribe'; id: number; model: string; samples: Float32Array; language: string };

export type WorkerReply =
  | { type: 'loaded'; model: string; ms: number; device: VoiceDevice }
  | { type: 'text'; id: number; text: string; ms: number }
  | { type: 'error'; id?: number; message: string };

interface Loaded {
  asr: AutomaticSpeechRecognitionPipeline;
  device: VoiceDevice;
}
let current: { model: string; ready: Promise<Loaded> } | undefined;

async function open(model: string, device: VoiceDevice): Promise<Loaded> {
  const asr = (await pipeline('automatic-speech-recognition', model, {
    device,
    dtype: DTYPES[device],
  })) as AutomaticSpeechRecognitionPipeline;
  await asr(SILENCE, { max_new_tokens: 4 });
  return { asr, device };
}

function load(model: string, wanted: VoiceDevice | 'auto' = 'auto'): Promise<Loaded> {
  if (current?.model !== model) {
    const ready = (async () => {
      // The CPU by default: on tested PCs it was as fast, and the graphics card belongs to the game.
      if (wanted !== 'webgpu' || !(await hasWebGpu())) return open(model, 'wasm');
      try {
        return await open(model, 'webgpu');
      } catch (error) {
        if (wanted === 'webgpu') throw error;
        console.warn('voice: graphics card not usable, using the CPU', error);
        return open(model, 'wasm');
      }
    })();
    current = { model, ready };
    ready.catch(() => {
      if (current?.ready === ready) current = undefined;
    });
  }
  return current.ready;
}

const post = (reply: WorkerReply) => (self as unknown as Worker).postMessage(reply);

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  const started = performance.now();
  try {
    if (request.type === 'load') {
      const { device } = await load(request.model, request.device);
      post({
        type: 'loaded',
        model: request.model,
        device,
        ms: Math.round(performance.now() - started),
      });
      return;
    }
    const { asr } = await load(request.model);
    const output = await asr(request.samples, {
      language: request.language,
      task: 'transcribe',
      max_new_tokens: 64,
    });
    const text = (Array.isArray(output) ? output[0]?.text : output.text) ?? '';
    post({ type: 'text', id: request.id, text, ms: Math.round(performance.now() - started) });
  } catch (error) {
    post({
      type: 'error',
      ...(request.type === 'transcribe' ? { id: request.id } : {}),
      message: String(error),
    });
  }
};
