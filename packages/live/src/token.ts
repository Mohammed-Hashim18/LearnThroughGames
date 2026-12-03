/**
 * Short-lived Gemini Live tokens. The API key never reaches the overlay: the main process (own
 * key) or our Cloudflare Worker (hosted free minutes) mints a token that opens one session.
 * Uses only fetch, so it runs in Node, Electron and Workers.
 */

export interface LiveToken {
  token: string;
  /** ISO time after which no new session can start with it. */
  startBy: string;
  /** ISO time the session ends at the latest. */
  expiresAt: string;
  model: string;
}

export interface MintOptions {
  apiKey: string;
  model: string;
  /** How long a session may last (default 15 minutes, the Live audio limit). */
  sessionMinutes?: number;
  /** How long the token can wait before the session starts (default 1 minute). */
  startWithinSeconds?: number;
  fetch?: typeof fetch;
  now?: () => number;
}

const API = 'https://generativelanguage.googleapis.com/v1alpha/auth_tokens';

export async function mintLiveToken(options: MintOptions): Promise<LiveToken> {
  const now = options.now?.() ?? Date.now();
  const expiresAt = new Date(now + (options.sessionMinutes ?? 15) * 60_000).toISOString();
  const startBy = new Date(now + (options.startWithinSeconds ?? 60) * 1000).toISOString();
  const model = options.model.replace(/^models\//, '');
  const doFetch = options.fetch ?? fetch;
  const response = await doFetch(API, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': options.apiKey },
    body: JSON.stringify({
      uses: 1,
      expireTime: expiresAt,
      newSessionExpireTime: startBy,
      // Locks the model and audio replies. The field mask matters: without it the whole setup
      // is locked and the app's prompt, tools and transcripts are ignored (and replies become
      // text, which Live audio models refuse).
      bidiGenerateContentSetup: {
        model: `models/${model}`,
        generationConfig: { responseModalities: ['AUDIO'] },
      },
      fieldMask: 'model,generationConfig.responseModalities',
    }),
  });
  const text = await response.text();
  if (!response.ok) {
    let message = text.slice(0, 300);
    try {
      message = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? message;
    } catch {
      // not JSON
    }
    throw new Error(`Gemini token: ${response.status} ${message}`);
  }
  const name = (JSON.parse(text) as { name?: string }).name;
  if (!name) throw new Error('Gemini token: no token in the reply');
  return { token: name, startBy, expiresAt, model };
}
