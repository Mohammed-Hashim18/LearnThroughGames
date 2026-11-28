import { floatToPcm16 } from '@game-learning/live';

/**
 * The microphone for live voice: 16 kHz 16-bit chunks of about 40 ms, with the browser's echo
 * cancelling (so the companion's own voice is not heard back), noise suppression and gain.
 * Every chunk goes to `onChunk`; the caller decides where it goes (live session, wake word, or
 * nowhere), so switching is instant.
 */
export class Microphone {
  /** Loudness of the last chunk (0-1), to notice the player starting to talk. */
  level = 0;
  readonly #stream: MediaStream;
  readonly #context: AudioContext;

  private constructor(stream: MediaStream, onChunk: (pcm: Int16Array) => void) {
    this.#stream = stream;
    this.#context = new AudioContext();
    const source = this.#context.createMediaStreamSource(stream);
    // ScriptProcessor is old but needs no separate worklet file (the page's CSP stays strict).
    const size = this.#context.sampleRate >= 44100 ? 2048 : 1024;
    const processor = this.#context.createScriptProcessor(size, 1, 1);
    const mute = this.#context.createGain();
    mute.gain.value = 0;
    processor.onaudioprocess = (event) => {
      const samples = event.inputBuffer.getChannelData(0);
      let sum = 0;
      for (const v of samples) sum += v * v;
      this.level = Math.sqrt(sum / samples.length);
      onChunk(floatToPcm16(samples, this.#context.sampleRate));
    };
    source.connect(processor);
    processor.connect(mute);
    mute.connect(this.#context.destination);
  }

  static async open(onChunk: (pcm: Int16Array) => void): Promise<Microphone> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    return new Microphone(stream, onChunk);
  }

  close(): void {
    for (const track of this.#stream.getTracks()) track.stop();
    void this.#context.close();
  }
}
