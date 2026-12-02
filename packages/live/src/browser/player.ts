import { base64ToPcm16, pcm16ToFloat } from '../audio.ts';

/**
 * Plays the companion's voice as it arrives (Gemini Live sends small PCM chunks), back to back
 * without gaps, and stops at once when the player talks over it.
 */
export class VoicePlayer {
  #context: AudioContext | undefined;
  #nextAt = 0;
  readonly #sources = new Set<AudioBufferSourceNode>();

  play(pcm16Base64: string, sampleRate: number): void {
    this.#context ??= new AudioContext({ sampleRate: 24000 });
    const context = this.#context;
    const samples = pcm16ToFloat(base64ToPcm16(pcm16Base64));
    if (samples.length === 0) return;
    const buffer = context.createBuffer(1, samples.length, sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    // A small lead so the first chunks do not stutter.
    const start = Math.max(context.currentTime + 0.05, this.#nextAt);
    source.start(start);
    this.#nextAt = start + buffer.duration;
    this.#sources.add(source);
    source.onended = () => this.#sources.delete(source);
  }

  /** The player talked over the companion: silence now. */
  stop(): void {
    for (const source of this.#sources) {
      try {
        source.stop();
      } catch {
        // already ended
      }
    }
    this.#sources.clear();
    this.#nextAt = 0;
  }

  /** Voice is still playing (replies arrive faster than they play). */
  get speaking(): boolean {
    return this.#context !== undefined && this.#context.currentTime < this.#nextAt;
  }

  close(): void {
    this.stop();
    void this.#context?.close();
    this.#context = undefined;
  }
}
