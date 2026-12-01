/** Runs the Worker's logic in Node against the real Gemini API: token → one Live session opens. */
import { readFileSync } from 'node:fs';
import { GeminiLiveLink } from '@game-learning/live';
import { DailyLimits, handle, type LimitsNamespace } from '../src/index.ts';

const env = Object.fromEntries(
  readFileSync(new URL('../../../.env', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .map((l) => /^([A-Z0-9_]+)=(.*)$/.exec(l.trim()))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => [m[1], m[2]]),
);
const store = new Map<string, unknown>();
const day = new DailyLimits({
  storage: {
    get: async <T>(k: string) => store.get(k) as T | undefined,
    put: async (k, v) => void store.set(k, v),
    deleteAll: async () => store.clear(),
    setAlarm: async () => {},
    getAlarm: async () => null,
  },
});
const limits: LimitsNamespace = { idFromName: (n) => n, get: () => day };
const res = await handle(
  new Request('https://w/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ install: 'bench-install-1', model: 'gemini-3.1-flash-live-preview' }),
  }),
  { GEMINI_API_KEY: env.GEMINI_API_KEY1 ?? '', DAY_LIMITS: limits },
);
const body = (await res.json()) as { token?: string; model?: string };
console.log('worker:', res.status, { ...body, token: body.token?.slice(0, 16) });
await new Promise<void>((done) => {
  const link = new GeminiLiveLink(
    {
      auth: { kind: 'token', token: body.token ?? '' },
      model: body.model ?? '',
      systemInstruction: 'Answer in three words.',
      tools: [],
    },
    {
      onReady: () => {
        console.log('live session open with the worker token');
        link.sendText('Say hello.');
      },
      onOutputText: (t) => process.stdout.write(t),
      onTurnComplete: () => {
        console.log('\nturn complete');
        link.close();
      },
      onClose: (r, e) => {
        console.log('closed', r, e);
        done();
      },
    },
  );
});
