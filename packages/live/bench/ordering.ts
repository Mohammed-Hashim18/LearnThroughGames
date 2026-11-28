/** Ordering by voice with the real model: it should submit the spoken order.  npx tsx bench/ordering.ts */
import { GeminiLiveLink, LiveConductor, systemPrompt, toolDeclarations } from '../src/index.ts';

const res = await fetch('https://game-learning-live.mohammed-web.workers.dev/token', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ install: 'bench-order-0001' }),
});
const t = (await res.json()) as { token: string; model: string };
let link: GeminiLiveLink | undefined;
const result = await new Promise<string>((done) => {
  const conductor = new LiveConductor({
    connect: (prompt, events) => {
      link = new GeminiLiveLink(
        {
          auth: { kind: 'token', token: t.token },
          model: t.model,
          systemInstruction: systemPrompt(prompt),
          tools: toolDeclarations(),
        },
        {
          ...events,
          onTurnComplete: () => {
            events.onTurnComplete?.();
            if (!asked) {
              asked = true;
              // The player answers (as text: what they would have said).
              link?.sendText('Mercury first, then Venus, then Earth.');
            }
          },
        },
      );
      return link;
    },
    answer: (_id, answer) => done(JSON.stringify(answer)),
    hint: () => {},
    lessonDone: () => {},
    teachLessons: false,
    speakFacts: false,
    keepPlaying: false,
    log: (m) => console.log(m),
  });
  let asked = false;
  conductor.hub({
    type: 'challenge',
    id: 'q1',
    reason: 'player.died',
    language: 'en',
    view: {
      kind: 'ordering',
      prompt: 'Put these planets in order from the Sun.',
      items: ['Earth', 'Venus', 'Mercury'],
    },
    offer: [],
  });
  setTimeout(() => done('no answer in 40 s'), 40_000);
});
console.log('answer:', result);
link?.close();
process.exit(0);
