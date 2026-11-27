/// <reference types="vite/client" />

/** Voice files found in content/examples/<pack>/audio at build time (only with DEMO_AUDIO=1). */
declare module 'virtual:demo-audio' {
  /** Question ids with a voice file, per pack folder. */
  export const audio: Record<string, string[]>;
}
