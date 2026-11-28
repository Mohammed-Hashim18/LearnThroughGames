# Live voice (talking companion): study and speed test

Goal: talk to the companion like Gemini Live. It asks a question (with or without pausing the game), you answer in your own words, it replies within about a second, and it can teach as you play. Every existing way to answer stays (buttons, 1-4, phone, local Whisper). Live voice is an extra option the player turns on.

Branch: `feature/voice-live`. Study background: the "talking tutor" section of [IDEAS.md](IDEAS.md).

## Options

| Option                  | How                                                                  | Key                                                                        |
| ----------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| **Gemini Live** (first) | One audio stream; the model hears and talks back, can be interrupted | Player's own key, or a short-lived token from our hosted Cloudflare Worker |
| Groq chain (later)      | Fast Whisper, then a fast open model, then a voice                   | Own key, or through the Worker                                             |
| Local (exists)          | Whisper on the PC + Windows voices                                   | None                                                                       |

The AI never grades. When the player answers, it calls `submit_answer(choice)` and the engine grades it, so rewards stay fair.

## Speed test (step 1)

Script: `packages/providers/bench/live-latency.ts`. It streams a spoken answer at real-time pace like a microphone, then measures the time from the end of speech to the `submit_answer` call and to the first reply audio. Test sentences are made with Gemini TTS. Results and reply audio go to `private/voice-live-bench/`.

```sh
SILENCE_MS=300 ROUNDS=2 pnpm --filter @game-learning/providers exec tsx bench/live-latency.ts [model ...]
```

Results, 28 Nov 2026, from home internet, Hollow Knight **not** running. Each figure is the median of 2 rounds, in ms after the player stops talking:

| Model                                | Silence wait   | EN answer: tool / voice | AR answer: tool / voice | EN "why?": voice |
| ------------------------------------ | -------------- | ----------------------- | ----------------------- | ---------------- |
| gemini-3.8-live                      | server default | 943 / 1527              | 1219 / 2217             | 1368             |
| gemini-3.1-flash-live-preview        | server default | 1069 / 1690             | 1255 / 1856             | 1065             |
| gemini-2.5-flash-native-audio-latest | server default | 1184 / 2835             | 1458 / 3987             | 3860             |
| gemini-3.8-live                      | **300 ms**     | 357 / 1072              | 735 / 1350              | 969              |
| gemini-3.1-flash-live-preview        | **300 ms**     | 385 / 988               | 584 / 1148              | 827              |
| gemini-3.8-live                      | 150 ms         | 360 / 1381              | 725 / 1417              | 887              |
| gemini-3.1-flash-live-preview        | 150 ms         | 379 / 970               | 633 / 1807              | 868              |

Findings:

- **The target (under 1.5 s) is met** with a 300 ms silence wait. Going to 150 ms brings no gain.
- Every model understood the Arabic ("أظن إنه قلب") and picked the right choice in all runs. Arabic is about 0.2-0.3 s slower.
- `gemini-3.1-flash-live-preview` is the fastest and its replies are short and casual (sometimes in dialect). `gemini-3.8-live` speaks more formally and added a "not medical advice" line, so the prompt needs to rule that out.
- `gemini-2.5-flash-native-audio` is too slow (3-4 s); we won't use it.
- About 0.5 s of each reply goes to the "tool first, then speak" step. If needed, the model can start a short reaction while the engine grades.
- The `@google/genai` SDK (3.6.1) connects Live to the wrong API version by default and gets a 404. Pass `httpOptions: { apiVersion: 'v1beta' }`.

Still to measure: with Hollow Knight running and a real microphone (game sound bleeding in), and the Groq chain (needs a Groq key).

## Plan

1. ✅ Speed test.
2. Voice session layer in the desktop app (one interface for every provider) + Gemini Live with the player's own key, in paused mode: the companion asks aloud, you answer, it calls `submit_answer`.
3. Cloudflare Worker that mints short-lived Live tokens with a daily limit per install (hosted free minutes), plus the opt-in screen (what is sent, to whom, parent approval).
4. No-pause mode: hold a controller button to talk; open mic only as a "headphones on" setting.
5. Teach along the way: short spoken lessons at benches, which you can interrupt with "why?".
6. Groq chain as the second provider.
