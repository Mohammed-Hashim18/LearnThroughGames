/** The free-minutes server (apps/live-worker); it lets this site ask from the browser. */
export const LIVE_SERVER: string =
  import.meta.env.VITE_LIVE_SERVER ?? 'https://game-learning-live.mohammed-web.workers.dev';
