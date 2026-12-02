/**
 * Session resumption with a free-minutes token: say something, close, open a new session with
 * a new token and the handle, ask about it.  npx tsx bench/resume.ts
 */
import { GeminiLiveLink } from '../src/index.ts';

const SERVER = 'https://game-learning-live.mohammed-web.workers.dev';
async function token() {
  const res = await fetch(`${SERVER}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ install: 'bench-resume-0001' }),
  });
  return (await res.json()) as { token: string; model: string };
}

async function session(text: string, resumeHandle?: string) {
  const t = await token();
  return new Promise<{ said: string; handle?: string | undefined }>((done, fail) => {
    let said = '';
    let handle: string | undefined;
    const link = new GeminiLiveLink(
      {
        auth: { kind: 'token', token: t.token },
        model: t.model,
        systemInstruction: 'You are a friendly study buddy. Answer in one short sentence.',
        tools: [],
        ...(resumeHandle ? { resumeHandle } : {}),
      },
      {
        onReady: () => link.sendText(text),
        onOutputText: (w) => {
          said += w;
        },
        onResumable: (h) => {
          handle = h;
        },
        onTurnComplete: () =>
          setTimeout(() => {
            link.close();
            done({ said, handle });
          }, 800),
        onClose: (reason, error) => error && fail(new Error(reason)),
      },
    );
  });
}

const first = await session('Remember this: my favourite planet is Neptune. Just say okay.');
console.log('first:', first.said, '| handle:', first.handle ? 'yes' : 'no');
if (!first.handle) process.exit(1);
const second = await session('What is my favourite planet?', first.handle);
console.log('resumed:', second.said);
console.log(/neptune/i.test(second.said) ? 'RESUMPTION WORKS' : 'resumption did not keep it');
