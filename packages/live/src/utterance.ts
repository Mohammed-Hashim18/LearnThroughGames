/**
 * Finds where speech starts and ends in the microphone stream, by loudness. Used on the PC for
 * the wake word ("hey buddy"): each short bit of speech is checked locally before anything is
 * sent.
 */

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
  /**
   * Follow the room's noise: speech is about 3x louder than the quiet between sentences, so a
   * quiet microphone still works (a fixed 0.02 missed it) and a noisy room does not count as
   * speech. `threshold` is then only the starting point.
   */
  adaptive?: boolean;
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
  #floor = -1;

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
      adaptive: false,
      ...options,
    };
  }

  /** The loudness that counts as speech now. */
  get threshold(): number {
    if (!this.#o.adaptive || this.#floor < 0) return this.#o.threshold;
    return Math.min(0.05, Math.max(0.006, this.#floor * 3));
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
    const rms = Math.sqrt(sum / Math.max(1, pcm.length));
    const loud = rms >= this.threshold;
    // Learn the room's noise from quiet moments between sentences only.
    if (this.#o.adaptive && !this.#speaking && !loud) {
      this.#floor = this.#floor < 0 ? rms : this.#floor * 0.95 + rms * 0.05;
    }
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
