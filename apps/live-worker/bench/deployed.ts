/** Checks the deployed Worker: a token from it opens a real Gemini Live session. */
import { GeminiLiveLink } from '@game-learning/live';

const url = process.argv[2] ?? 'https://game-learning-live.mohammed-web.workers.dev';
const res = await fetch(`${url}/token`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ install: 'bench-check-0001', model: 'gemini-3.1-flash-live-preview' }),
});
const body = (await res.json()) as {
  token?: string;
  model?: string;
  sessionsLeftToday?: number;
  error?: string;
};
console.log(
  'worker:',
  res.status,
  body.error ?? `model ${body.model}, sessions left today ${body.sessionsLeftToday}`,
);
if (!body.token) process.exit(1);
await new Promise<void>((done) => {
  const link = new GeminiLiveLink(
    {
      auth: { kind: 'token', token: body.token ?? '' },
      model: body.model ?? '',
      systemInstruction: 'Answer in three words.',
      tools: [],
    },
    {
      onReady: () => link.sendText('Say hello.'),
      onOutputText: (t) => process.stdout.write(t),
      onTurnComplete: () => {
        console.log('\nlive session works');
        link.close();
      },
      onClose: (r, e) => {
        if (e) console.log('closed with error', r);
        done();
      },
    },
  );
});
