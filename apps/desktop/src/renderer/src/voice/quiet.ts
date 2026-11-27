/**
 * The overlay's own sounds (questions read aloud, feedback voices). The microphone must not hear
 * them, or the app could "answer" with its own voice: listening stops them first and keeps new
 * ones from starting until it is done.
 */
const sounds = new Set<HTMLAudioElement>();
let listening = false;

/** Plays a sound unless the microphone is listening. */
export function playVoice(audio: HTMLAudioElement) {
  sounds.add(audio);
  audio.addEventListener('ended', () => sounds.delete(audio), { once: true });
  if (!listening) audio.play().catch(() => {});
}

/** Gap after stopping a sound, so its last echo has left the room before recording starts. */
const ECHO_MS = 150;

/** Stops every sound and keeps them off while listening. Resolves when it is quiet. */
export async function hush(): Promise<void> {
  listening = true;
  let stopped = false;
  for (const audio of sounds) {
    if (!audio.paused) {
      audio.pause();
      stopped = true;
    }
  }
  sounds.clear();
  if (stopped) await new Promise((resolve) => setTimeout(resolve, ECHO_MS));
}

/** Listening is over: sounds may play again. */
export function unhush() {
  listening = false;
}
