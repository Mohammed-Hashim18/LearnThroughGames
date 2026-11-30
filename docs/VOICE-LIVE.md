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

## How it is built

| Part         | Where                                 | What it does                                                                                                                                                                                                                                                                                                                                                                             |
| ------------ | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Conductor    | `packages/live/src/conductor.ts`      | Turns hub messages into short `[GAME]` notes for the model (question opened, answered with a button, lesson to teach…). Turns the model's tool calls (`submit_answer`, `get_hint`, `lesson_done`) into hub messages and sends back the engine's grade. Opens a session when there is something to talk about and closes it after 90 s of quiet. Says when the microphone should be open. |
| Links        | `gemini-live.ts`, `chain.ts`          | Gemini Live over one WebSocket. The chain (Groq): sentence detection, speech-to-text, then a text model with the same tools, spoken with the Windows voices.                                                                                                                                                                                                                             |
| Prompt       | `prompt.ts`                           | The companion's personality and rules: short spoken turns, fillers, silent tools, no answer before grading, grounded in the pack, no disclaimers.                                                                                                                                                                                                                                        |
| Tokens       | `token.ts`                            | One-session Gemini Live tokens. Only the model and audio replies are locked (`fieldMask`); without the mask, the app's prompt and tools are ignored.                                                                                                                                                                                                                                     |
| Main process | `apps/desktop/src/main/live.ts`       | Holds the keys and mints tokens (keeping one spare, so a session opens about 1 s sooner), asks the Worker for free minutes, and runs the Groq chain.                                                                                                                                                                                                                                     |
| Overlay      | `apps/desktop/src/renderer/src/live/` | Microphone (16 kHz, echo cancelling), gapless playback that stops when interrupted, and the caption.                                                                                                                                                                                                                                                                                     |
| Worker       | `apps/live-worker`                    | Free minutes: daily limits per install, per network and in total. The voice never passes through it.                                                                                                                                                                                                                                                                                     |

Safety nets found in real tests:

- **Submit reminder:** `gemini-3.1-flash-live-preview` sometimes says "got it, sending that in" and forgets the tool call. When the player's words clearly name an answer (the offline matcher from voice answers) and the turn ends without `submit_answer`, the conductor reminds the model once. In every real run since, the answer reached the game.
- **Silent tools:** without a rule, the model sometimes read the call aloud ("submit answer one!").

## Listening: when asked, wake word, or always

Streaming the microphone all the time costs: Gemini Live counts every second of audio sent, and with "our free minutes" it would use up the daily sessions. So there are three choices (`liveVoiceListen`):

| Choice                 | What is sent                                                                                                                                                                                                                                                                                                                | Cost                                                         |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `when-asked` (default) | Only while a question or lesson is open, right after the companion speaks, and in the hotkey window                                                                                                                                                                                                                         | Least                                                        |
| `wake-word`            | The same, plus after "hey buddy" / «يا رفيق». The wake word is heard on the PC (energy detection cuts speech into short bits, Whisper tiny transcribes each bit locally, then a fuzzy match; `packages/live/src/wake.ts`). Words said after the wake word are passed on, so "hey buddy, why…?" gets an answer straight away | Same as when-asked, plus local CPU only while someone speaks |
| `always`               | Everything said during play (best with headphones)                                                                                                                                                                                                                                                                          | Most                                                         |

Real test: "Hey buddy, which planet is the biggest?" → heard locally → session opened → "I know this! Jupiter". About 4-5 s from the end of the sentence to the answer: about 1-2 s for local Whisper tiny, then connecting and replying. To make it faster later: detect the wake word on the first second of speech while the rest streams.

## Real end-to-end tests

`GL_LIVE_REAL=1 npx playwright test live-real` (in `apps/desktop`, after a build). These run the real app against the real Gemini Live. Chromium's fake microphone plays a sentence spoken by Windows. Results, 28 Nov:

| Test                             | Result                                                                                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Paused mode, 3.1-flash-live (×4) | 4/4 graded; the companion asks, hears "my answer is the first one", says a filler ("Hmm… one sec…"), submits                                |
| Paused mode, 3.8-live (×2)       | 2/2 graded, submitted without a reminder                                                                                                    |
| Keep playing (×3)                | 3/3 graded after the fix above (1 failure before it)                                                                                        |
| Bench lesson                     | Teaches the lesson out loud, asks "questions at all?", and calls `lesson_done` on "I'm ready"; the question follows                         |
| Wake word (×2)                   | 2/2 after the first-time model download (the first run timed out while downloading)                                                         |
| Paused, repeated (×5)            | 4/5; the miss heard Windows' voice as "series of first one" and the companion asked again, which the one-shot fake microphone cannot answer |

Without the app: `packages/live/bench/conductor-live.ts [en|ar|why]` (conductor + real Live) and `apps/live-worker/bench/real.ts` (a Worker token opens a session).

**Not tested yet:** a real microphone with Hollow Knight running (game sound), the Groq chain against the real Groq API (no key here; unit tests only), and Arabic speech in the app (the Arabic bench passed without the app).

## Plan

1. ✅ Speed test.
2. ✅ Voice session layer + Gemini Live in the app (own key, paused mode).
3. ✅ Free-minutes Worker + agreement screen. Deployed 28 Nov at https://game-learning-live.mohammed-web.workers.dev (the default `liveVoiceServer`); a token from it opens a real Live session.
4. ✅ Keep-playing mode: voice hotkey, a short answer window after the companion asks, listening when asked, by wake word, or always.
5. ✅ Teach along the way: spoken bench lessons; "why?" and hints during questions; the reason after a wrong answer.
6. ✅ Groq chain (unit-tested; needs a real Groq run).

## Second round (28 Nov, issues #109-#115)

| Issue | What                                                                                                                                                                                                                                      | Real test                                                                                                                                    |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| #115  | Arabic in the app                                                                                                                                                                                                                         | Asked in Arabic, heard «أظن أن الجواب هو الخيار الأول», filler «ثواني أشوف النتيجة», graded                                                  |
| #109  | Faster wake word: checked on the first 1.5 s of speech; on a match the player's own audio goes to the live model (buffered while it connects), not the PC's transcript. Arabic packs use Whisper base (tiny heard «يا رفيق» as «يرى فيه») | «يا رفيق، ما هو أكبر حيوان؟» → «يا هلا! الحوت…»; "hey buddy, which planet is the biggest?" → "Jupiter is…" about 0.6 s after Gemini heard it |
| #110  | `look_up` (NON_BLOCKING): searches the pack's lessons, key words and facts in the main process while the companion keeps talking                                                                                                          | "what do my notes say about rain?" → look_up("rain")                                                                                         |
| #111  | Voice menu: `quiz_me`, `teach_me` (a new `request` message to the hub), `my_progress`                                                                                                                                                     | "how am I doing today?" → my_progress; "quiz me" → a question opens                                                                          |
| #112  | `my_mistakes`: this session's wrong answers with the right answer and why                                                                                                                                                                 | unit tests                                                                                                                                   |
| #113  | Hollow Knight: right stick (R3) = talk (`voice.talk` → `talk`)                                                                                                                                                                            | e2e with a simulated game event; needs a play-test with a real controller                                                                    |
| #114  | Mouth moves while the voice plays: overlay companion, and the mod via `companion.voice`                                                                                                                                                   | e2e checks the game receives it; mod unit tests; needs a play-test                                                                           |

**Model change:** `gemini-3.1-flash-live-preview` pretends to check the notes ("let me check… your notes say…") without calling `look_up`, so it made up answers. `gemini-3.8-live` calls tools reliably (it never needed the submit reminder), so it is the default now (about 0.1-0.2 s slower). The Worker hands out 3.8 first.

**Stall watchdog:** once, the model heard the answer and never replied. If the player's words came in and nothing comes back within 5 s, the conductor passes the words on (or reminds it to submit).

All 6 real tests passed in one run (paused answer + talk button + companion voice, bench lesson, English wake word, Arabic answer, Arabic wake word, voice menu).

## Third round (28 Nov, issues #116-#119)

| Issue | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Real test                                                                                                                                                   |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #116  | Live voice in the **web demo**: the page asks the Worker for a one-session token (the Worker now sends CORS headers for the site and localhost only) and talks to Gemini Live with the same conductor. Opt-in panel first; **Talk** button or `T`; the answer card closes by itself after the companion has spoken. Turned on with a question already open, the companion asks that one. Microphone and player moved to `@game-learning/live/browser` (shared with the overlay). | `apps/web-demo/e2e/live-real.spec.ts` via the deployed Worker: "It is true." → submit_answer(true) → graded, in about 20 s                                  |
| #117  | Hollow Knight fades its own sound (`AudioListener.volume`) to `liveVoiceDuck` % (default 30) while the companion talks or the microphone is open, and back after (60 s safety). The overlay sends `companion.voice` with `listening`.                                                                                                                                                                                                                                            | e2e checks the game receives `listening`; 17 mod unit tests; needs a play-test                                                                              |
| #118  | Listening sign in the game (top centre, "● Listening…" / «● أسمعك…»), shown even in full screen with a card up                                                                                                                                                                                                                                                                                                                                                                   | mod unit tests; needs a play-test                                                                                                                           |
| #119  | **Memory between sessions** (`CompanionMemory`): notes the model keeps with the silent `remember` tool (NON_BLOCKING, result SILENT) and wrong answers until answered right; added to the system instruction, and `my_mistakes` lists earlier ones too. Desktop: `companion-memory.json` in the profile folder; web demo: `localStorage`. Setting **Remember me** (on) and **Forget everything** in Settings                                                                     | `apps/web-demo/e2e/live-real-memory.spec.ts`: "What did I get wrong last time?" → "Last time you missed the one about the Great Red Spot. It's on Jupiter!" |

## Fourth round (28 Nov): ready, free minutes, retry, reactions

| What                        | How                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Real test                                                                                                                           |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Ready before the question   | The question already arrives at the death itself (same tick), so connecting earlier gains nothing. What helps: while a game is played the session stays open 4 minutes between questions (was 90 s), so the next question is asked with no "Connecting…". Nothing is sent while it waits; with our free minutes, fewer sessions are used. Also: a setup that hangs gives up after 10 s and tries once more (it used to show "Connecting…" forever). | unit tests; desktop and web real tests pass                                                                                         |
| Free minutes left           | Worker `POST /left` (reads only). Settings → Live voice shows "Free voice sessions left today: N of 20"; each token reply carries the count and the caption says "N free voice sessions left today" when 3 or fewer are left (overlay and web demo). Worker redeployed.                                                                                                                                                                             | Worker tests; `/left` checked on the deployed Worker                                                                                |
| Retry old mistakes by voice | `retry_mistake` tool (with memory): `request` now takes the question's words (`prompt`), and the engine asks that question again (reason `player.retry`).                                                                                                                                                                                                                                                                                           | `live-real-retry.spec.ts`: "Quiz me on a question I got wrong before" → retry_mistake → "Which planet is third from the Sun?" opens |
| Reacts to the game          | New `moment` message (hub → screens) for player.died, player.rested, boss.started, boss.ended, area.entered, play.started/stopped. With a session open and nothing else going on, at most once per 45 s, the companion says one short line ("a boss! you've got this"). A death or bench that opens a question is not reacted to. Never opens a session just to react. Setting `liveVoiceReact` (on).                                               | unit tests; needs a play-test in Hollow Knight                                                                                      |

## Fifth round (28 Nov): ordering and matching, long talks, voice and dialect

| What                            | How                                                                                                                                                                                                                                                                                                                                                                                                                                      | Real test                                                                                                                                           |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ordering and matching by voice  | No more "use the buttons": the companion reads the items, and `submit_answer` takes `order` (all items in the said order) or `matches` (one right item per left item). Spoken words are matched to the items' own words, a part of them, or their number; a missing, repeated or unknown item is sent back to the model to ask again.                                                                                                    | `bench/ordering.ts`: "Mercury first, then Venus, then Earth" → `order: [Mercury, Venus, Earth]` → graded                                            |
| Long talks (session resumption) | Setup asks for `sessionResumption` and `contextWindowCompression` (sliding window). The conductor keeps the last handle and the next session goes on with it for 90 minutes, so the companion remembers the talk after a quiet close, a goAway or the 10-minute token limit. A resumed session that fails to start drops the handle and starts fresh. Works with free-minutes tokens (the token only locks the model and audio replies). | `bench/resume.ts`: "my favourite planet is Neptune", close, new token + handle, "what is my favourite planet?" → "Your favorite planet is Neptune!" |
| Voice and dialect               | Settings: **The companion's voice** (Puck, Kore, Aoede, Charon, Fenrir, Leda, Orus, Zephyr, or its own) and **Which Arabic it speaks** (its choice, standard, Gulf, Yemeni, Egyptian, Levantine).                                                                                                                                                                                                                                        | `bench/voice.ts`: Kore + Gulf → «هلا والله، كيف حالك اليوم؟»; Puck + Yemeni → «يا هلا بيك يا صديقي!»                                                |

The live e2e tests now close the app with `stopApp` (ask for 10 s, then end the process tree), like the other e2e tests: `app.close()` sometimes hung after every check had passed.

## Offline fallback (28 Nov)

When live voice cannot be reached (no internet, the service down, the free minutes used up), the overlay turns on voice answers for the open question: the card shows the microphone button, the hotkey answers it, and the caption adds "Answer by voice on this PC: press Ctrl+Shift+V". The speech model (the voice-answer setting's model) may now be downloaded while live voice is on, so this works offline once it has been used. The next question tries live voice again by itself. The web demo has no speech model of its own: there the buttons stay. Test: `app.spec.ts` "live voice cannot be reached" (an unreachable server, the answer said through the test seam, graded).

## Next ideas (parking lot)

- Done (fourth round above): ready before the question, free minutes left, retry old mistakes by voice, react to the game.
- Done (fifth round above): session resumption, voice and dialect choice, ordering and matching by voice.
- Done: offline fallback (above).
- Later: the companion sees the game, voice summary for parents.
- Full table with value and effort: [IDEAS.md](IDEAS.md#live-voice-ideas-28-nov).
