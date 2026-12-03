/** A chosen voice and Arabic dialect with a free-minutes token.  npx tsx bench/voice.ts Kore gulf */
import { GeminiLiveLink, systemPrompt } from '../src/index.ts';

const voice = process.argv[2] ?? 'Kore';
const dialect = (process.argv[3] ?? 'gulf') as 'gulf';
const res = await fetch('https://game-learning-live.mohammed-web.workers.dev/token', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ install: 'bench-voice-0001' }),
});
const t = (await res.json()) as { token: string; model: string };
let said = '';
let audio = 0;
await new Promise<void>((done, fail) => {
  const link = new GeminiLiveLink(
    {
      auth: { kind: 'token', token: t.token },
      model: t.model,
      voice,
      systemInstruction: systemPrompt({ language: 'ar', dialect }),
      tools: [],
    },
    {
      onReady: () =>
        link.sendText('[GAME] Greet the player in one short sentence and ask how they are.'),
      onAudio: () => audio++,
      onOutputText: (w) => {
        said += w;
      },
      onTurnComplete: () => {
        link.close();
        done();
      },
      onClose: (reason, error) => error && fail(new Error(reason)),
    },
  );
});
console.log(`voice ${voice}, dialect ${dialect}: ${audio} audio chunks: ${said}`);
