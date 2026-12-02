/**
 * Judge access: hackathon judges get a link with `?judge=CODE`. The code is kept in this
 * browser and sent to our Worker, which then gives live voice without the daily limit and makes
 * packs with the project's own Gemini key (the key never reaches the browser).
 */
import { LIVE_SERVER } from './live/server.ts';

const KEY = 'game-learning:judge';

export function judgeCode(): string {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveJudgeCode(code: string): void {
  try {
    if (code) localStorage.setItem(KEY, code);
    else localStorage.removeItem(KEY);
  } catch {
    // private window: the code lasts for this page only
  }
}

/** Takes `?judge=CODE` from the address (and removes it, so it is not shared by accident). */
export function judgeFromUrl(): string | undefined {
  try {
    const url = new URL(window.location.href);
    const code = url.searchParams.get('judge')?.trim();
    if (!code) return undefined;
    url.searchParams.delete('judge');
    window.history.replaceState(null, '', url.toString());
    return code;
  } catch {
    return undefined;
  }
}

/** Whether the Worker knows this code. */
export async function checkJudge(code: string, doFetch: typeof fetch = fetch): Promise<boolean> {
  try {
    const response = await doFetch(`${LIVE_SERVER.replace(/\/$/, '')}/judge`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ judge: code }),
    });
    return response.ok;
  } catch {
    return false;
  }
}
