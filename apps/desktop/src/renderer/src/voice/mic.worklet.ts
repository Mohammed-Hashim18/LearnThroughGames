/**
 * Microphone tap on the audio thread: passes every block of samples to the page, so none are
 * lost when the page is busy (a ScriptProcessor on the main thread can drop audio).
 */
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: unknown): void;

class MicTap extends AudioWorkletProcessor {
  process(inputs: Float32Array[][]): boolean {
    const channel = inputs[0]?.[0];
    if (channel) this.port.postMessage(channel.slice());
    return true;
  }
}

registerProcessor('gl-mic-tap', MicTap);
