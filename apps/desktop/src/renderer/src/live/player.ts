import { base64ToPcm16, pcm16ToFloat } from '@game-learning/live';

/**
 * Plays the companion's voice as it arrives (Gemini Live sends small PCM chunks), back to back
 * without gaps, and stops at once when the player talks over it. The chain engine has no voice
 * of its own: it speaks with the system voices (Windows) instead.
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

  speak(text: string, language: string): void {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language;
    const voice = speechSynthesis
      .getVoices()
      .find((v) => v.lang.toLowerCase().startsWith(language.toLowerCase().split('-')[0] ?? ''));
    if (voice) utterance.voice = voice;
    speechSynthesis.speak(utterance);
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
    speechSynthesis.cancel();
  }

  get speaking(): boolean {
    const playing = this.#context !== undefined && this.#context.currentTime < this.#nextAt;
    return playing || speechSynthesis.speaking;
  }

  close(): void {
    this.stop();
    void this.#context?.close();
    this.#context = undefined;
  }
}
