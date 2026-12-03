import type { LinkEvents, LiveLink, ToolResult } from './link.ts';

/**
 * The live models, best first: Gemini 4 Live, then 3.8 Live, then the older ones. A session that
 * cannot start on one model (not available, overloaded) starts on the next.
 */
export const LIVE_MODELS = ['gemini-4-live', 'gemini-3.8-live', 'gemini-3.1-flash-live-preview'];

/**
 * Which model to try next. A model that failed to start is skipped for the rest of this run, so
 * a missing model costs its time once, not at every question.
 */
export class LiveModels {
  readonly #order: string[];
  readonly #failed = new Set<string>();

  /** `preferred` (a setting) goes first, then the rest of LIVE_MODELS. */
  constructor(preferred?: string, all: readonly string[] = LIVE_MODELS) {
    const first = preferred?.replace(/^models\//, '');
    this.#order = [...new Set([...(first ? [first] : []), ...all])];
  }

  /** The models to try now, in order (failed ones last, so something is always tried). */
  get order(): string[] {
    const ok = this.#order.filter((m) => !this.#failed.has(m));
    return ok.length > 0 ? ok : [...this.#order];
  }

  failed(model: string): void {
    this.#failed.add(model);
  }
}

type Send =
  | { kind: 'text'; text: string }
  | { kind: 'audio'; data: string }
  | { kind: 'tools'; results: ToolResult[] };

/** Audio kept while a session starts: about 8 s of 40 ms chunks. */
const MAX_EARLY_AUDIO = 200;

/**
 * Opens a live session on the first model that starts. Until a session is set up, whatever the
 * conductor sends is kept; when a model fails to start, the next model's session gets it all, so
 * the player never notices. After a session is up, failures are passed on as usual.
 *
 * `open` makes one session for a model (with its own token). When it throws (no internet, free
 * minutes used up), no other model is tried: that would only waste the player's sessions.
 */
export async function openWithFallback(
  models: LiveModels,
  open: (model: string, events: LinkEvents) => Promise<LiveLink> | LiveLink,
  events: LinkEvents,
  log: (message: string) => void = () => {},
): Promise<LiveLink> {
  const order = models.order;
  let index = 0;
  let ready = false;
  let closed = false;
  let current: LiveLink | undefined;
  const early: Send[] = [];

  const replay = (link: LiveLink) => {
    for (const send of early) {
      if (send.kind === 'text') link.sendText(send.text);
      else if (send.kind === 'audio') link.sendAudio(send.data);
      else link.sendToolResults(send.results);
    }
  };

  const start = async (): Promise<LiveLink> => {
    const model = order[index] as string;
    const inner: LinkEvents = {
      ...events,
      onReady: () => {
        if (closed) return;
        ready = true;
        early.length = 0;
        events.onReady?.();
      },
      onClose: (reason, error) => {
        if (closed) return;
        if (!ready && error && index < order.length - 1) {
          models.failed(model);
          index += 1;
          log(`live: ${model} did not start (${reason}); trying ${order[index]}`);
          start().then(
            (next) => {
              current = next;
              replay(next);
            },
            (failure: unknown) => {
              closed = true;
              events.onClose?.(failure instanceof Error ? failure.message : String(failure), true);
            },
          );
          return;
        }
        closed = true;
        events.onClose?.(reason, error);
      },
    };
    return open(model, inner);
  };

  current = await start();
  const keep = (send: Send) => {
    if (ready) return;
    early.push(send);
    if (send.kind === 'audio') {
      const audio = early.filter((s) => s.kind === 'audio');
      if (audio.length > MAX_EARLY_AUDIO) early.splice(early.indexOf(audio[0] as Send), 1);
    }
  };
  return {
    sendText(text) {
      keep({ kind: 'text', text });
      current?.sendText(text);
    },
    sendAudio(data) {
      keep({ kind: 'audio', data });
      current?.sendAudio(data);
    },
    sendToolResults(results) {
      keep({ kind: 'tools', results });
      current?.sendToolResults(results);
    },
    close() {
      closed = true;
      current?.close();
    },
  };
}
