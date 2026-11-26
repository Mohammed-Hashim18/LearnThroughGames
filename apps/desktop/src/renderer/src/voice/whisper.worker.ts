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
  // No SharedArrayBuffer in the overlay (not cross-origin isolated): one thread.
  onnx.wasm.numThreads = 1;
}

export type WorkerRequest =
  | { type: 'load'; model: string }
  | { type: 'transcribe'; id: number; model: string; samples: Float32Array; language: string };

export type WorkerReply =
  | { type: 'loaded'; model: string; ms: number }
  | { type: 'text'; id: number; text: string; ms: number }
  | { type: 'error'; id?: number; message: string };

let current: { model: string; asr: Promise<AutomaticSpeechRecognitionPipeline> } | undefined;

function load(model: string): Promise<AutomaticSpeechRecognitionPipeline> {
  if (current?.model !== model) {
    const asr = pipeline('automatic-speech-recognition', model, {
      device: 'wasm',
      dtype: 'q8',
    }) as Promise<AutomaticSpeechRecognitionPipeline>;
    current = { model, asr };
    asr.catch(() => {
      if (current?.asr === asr) current = undefined;
    });
  }
  return current.asr;
}

const post = (reply: WorkerReply) => (self as unknown as Worker).postMessage(reply);

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  const started = performance.now();
  try {
    if (request.type === 'load') {
      await load(request.model);
      post({ type: 'loaded', model: request.model, ms: Math.round(performance.now() - started) });
      return;
    }
    const asr = await load(request.model);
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
