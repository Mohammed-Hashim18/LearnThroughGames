// Copied from apps/desktop/src/renderer/src/sounds.ts (keep the two in step).
/**
 * Short feedback sounds, made with the Web Audio API (issue #8). No sound files: nothing to
 * download or license, and they work offline. Each sound is a few soft notes with a smooth
 * start and end, so they never click or startle.
 */
export type SoundKind = 'correct' | 'wrong' | 'reward';

/** Notes: frequency (Hz), start and length (seconds). */
const SOUNDS: Record<SoundKind, { wave: OscillatorType; notes: [number, number, number][] }> = {
  // Two rising notes (C5 → G5): "well done".
  correct: {
    wave: 'triangle',
    notes: [
      [523.25, 0, 0.12],
      [783.99, 0.1, 0.22],
    ],
  },
  // Two soft falling low notes: "not this time", gentle on purpose.
  wrong: {
    wave: 'sine',
    notes: [
      [329.63, 0, 0.16],
      [261.63, 0.14, 0.26],
    ],
  },
  // A quick sparkle (C6 E6 G6) when an in-game reward arrives.
  reward: {
    wave: 'triangle',
    notes: [
      [1046.5, 0, 0.07],
      [1318.51, 0.06, 0.07],
      [1567.98, 0.12, 0.14],
    ],
  },
};

let context: AudioContext | undefined;

/** Plays a sound at `volume` (0 to 1). Does nothing when sound is not available. */
export function playSound(kind: SoundKind, volume: number): void {
  if (volume <= 0) return;
  try {
    context ??= new AudioContext();
    const ctx = context;
    const sound = SOUNDS[kind];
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
