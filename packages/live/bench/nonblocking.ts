/** Does the Live model accept NON_BLOCKING tools, and keep talking while one runs? */
import { readFileSync } from 'node:fs';
import { GeminiLiveLink } from '../src/gemini-live.ts';
import { mintLiveToken } from '../src/token.ts';

const key =
  /GEMINI_API_KEY1=(.*)/
    .exec(readFileSync(new URL('../../../.env', import.meta.url), 'utf8'))?.[1]
    ?.trim() ?? '';
const model = process.argv[2] ?? 'gemini-3.1-flash-live-preview';
const t0 = performance.now();
const at = () => `${Math.round(performance.now() - t0)} ms`;
const token = await mintLiveToken({ apiKey: key, model });
await new Promise<void>((done) => {
  let said = '';
  let turns = 0;
  const link: GeminiLiveLink = new GeminiLiveLink(
    {
      auth: { kind: 'token', token: token.token },
      model,
      systemInstruction:
        'You are a study buddy. When the player asks about their notes, say a short filler like "let me check my notes" and call look_up. Keep talking briefly while it works; when the result comes, answer from it in one sentence.',
      tools: [
        {
          name: 'look_up',
          description: "Search the player's study notes.",
          parameters: {
            type: 'OBJECT',
            properties: { topic: { type: 'STRING' } },
            required: ['topic'],
          },
          ...(process.env.BLOCKING ? {} : { behavior: 'NON_BLOCKING' as const }),
        },
      ],
    },
    {
      onReady: () => {
        console.log(at(), 'setup accepted');
        link.sendText('What do my notes say about where rain comes from?');
      },
      onOutputText: (text) => (said += text),
      onToolCall: (call) => {
        console.log(
          at(),
          'tool call',
          call.name,
          JSON.stringify(call.args),
          '| said so far:',
          said,
        );
        setTimeout(() => {
          console.log(at(), 'sending result (2 s later)');
          link.sendToolResults([
            {
              id: call.id,
              name: call.name,
              response: {
                found: ['Rain falls when tiny water drops in clouds join and get too heavy.'],
                scheduling: 'WHEN_IDLE',
              },
            },
          ]);
        }, 2000);
      },
      onTurnComplete: () => {
        turns++;
        console.log(at(), `turn ${turns} done: "${said.trim()}"`);
        said = '';
        if (turns >= 2) link.close();
      },
      onClose: (reason, error) => {
        console.log(at(), 'closed', reason, error);
        done();
      },
    },
  );
  setTimeout(() => link.close(), 25_000);
});
