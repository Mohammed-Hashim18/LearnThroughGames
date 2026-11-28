/**
 * Short feedback sounds (issue #8). Right and wrong answers play two bundled clips from Kenney's
 * Interface Sounds (CC0, see sounds/README.md), so they work offline. The reward sparkle is made
 * with the Web Audio API: a few soft notes with a smooth start and end, so it never clicks.
 */
export type SoundKind = 'correct' | 'wrong' | 'reward' | 'redeem';

const CLIPS: Partial<Record<SoundKind, string>> = {
  correct: new URL('./sounds/confirmation_001.ogg?no-inline', import.meta.url).href,
  wrong: new URL('./sounds/error_002.ogg?no-inline', import.meta.url).href,
};

/** Notes: frequency (Hz), start and length (seconds). */
const SOUNDS: Partial<
  Record<SoundKind, { wave: OscillatorType; notes: [number, number, number][] }>
> = {
  // A quick sparkle (C6 E6 G6) when an in-game reward arrives.
  reward: {
    wave: 'triangle',
    notes: [
      [1046.5, 0, 0.07],
      [1318.51, 0.06, 0.07],
      [1567.98, 0.12, 0.14],
    ],
  },
  // A held reward won back: a longer rising chime (G5 C6 E6 G6 C7).
  redeem: {
    wave: 'sine',
    notes: [
      [783.99, 0, 0.1],
      [1046.5, 0.08, 0.1],
      [1318.51, 0.16, 0.1],
      [1567.98, 0.24, 0.12],
      [2093.0, 0.34, 0.3],
    ],
  },
};

let context: AudioContext | undefined;

/** Plays a sound at `volume` (0 to 1). Does nothing when sound is not available. */
export function playSound(kind: SoundKind, volume: number): void {
  if (volume <= 0) return;
  try {
    const clip = CLIPS[kind];
    if (clip) {
      const audio = new Audio(clip);
      audio.volume = Math.min(volume, 1);
      void audio.play().catch(() => {});
      return;
    }
    const sound = SOUNDS[kind];
    if (!sound) return;
    context ??= new AudioContext();
    const ctx = context;
    const start = ctx.currentTime + 0.01;
    for (const [frequency, at, length] of sound.notes) {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = sound.wave;
      oscillator.frequency.value = frequency;
      const peak = 0.25 * Math.min(volume, 1);
      gain.gain.setValueAtTime(0, start + at);
      gain.gain.linearRampToValueAtTime(peak, start + at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + at + length);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(start + at);
      oscillator.stop(start + at + length + 0.02);
    }
  } catch {
    // No audio device: sounds are optional.
  }
}
