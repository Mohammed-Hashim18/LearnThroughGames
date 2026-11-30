# Web demo

A small browser demo of Game Learning that anyone can play from a link: no install and no other game needed. You play a short original platformer (about two minutes). At natural moments a challenge from an example content pack appears, right answers help you play, and the companion cheers you on. Arabic and English.

It runs the **real engine** from `@game-learning/core`, with the same mechanics as the desktop app. The page plays both parts that the desktop app keeps apart: it is the _game_ (it reports events and applies rewards) and the _screen_ (it shows questions, lessons and facts). Messages pass in memory, with no hub and no network.

| In the game                     | Mechanic (core) | What you see                                                          |
| ------------------------------- | --------------- | --------------------------------------------------------------------- |
| Falling into a pit, getting hit | `DeathRecovery` | A question; the game pauses                                           |
| Sitting at a bench (checkpoint) | `BenchLesson`   | A short lesson, then a question about it                              |
| Walking through a door          | `LoadingFacts`  | A "did you know" fact in the companion's bubble                       |
| A right answer                  | engine rewards  | +10 XP, +10 coins, +1 heart, 6 s of shield                            |
| A wrong answer                  | engine feedback | The right answer, a kind explanation, the lesson part that teaches it |

- **Question types:** all five (multiple choice, true/false, typed, ordering, matching), with hints. Keys `1`–`9`, `H` for a hint, `Enter` to continue; mouse and touch work too.
- **Packs:** `content/examples/arabic-animals` (Arabic) and `content/examples/solar-system` (English), bundled at build time, one chunk per language. The solar-system sample has no written lessons, so its bench lessons are its own facts, one per lesson part.
- **Your own notes (AI, live):** on the start screen, **Use my own notes** turns a few lines of the visitor's notes (any topic, Arabic or English, up to 3000 characters) into facts, one short lesson and 8–15 questions of at least four types, in the browser, then starts the game with them. See [Make your own pack](#make-your-own-pack).
- **Live voice (opt-in, online):** **Talk to the companion** (after an agreement panel) uses the same `@game-learning/live` conductor as the desktop app: the page gets a one-session Gemini Live token from the free-minutes Worker (`apps/live-worker`, `VITE_LIVE_SERVER` to point elsewhere) and talks to Google directly. The companion asks the question out loud and hands the spoken answer to the engine; **Talk** / `T` to ask anything. Memory between visits is in `localStorage`. Real tests (use the day's free minutes; run **one file at a time**, because Chromium's fake microphone file is set per browser launch and gets mixed up when several files run in one go): `GL_LIVE_REAL=1 npx playwright test e2e/live-real.spec.ts`, then `live-real-memory.spec.ts`, then `live-real-retry.spec.ts`.
- **Progress:** spaced repetition (FSRS) is kept in `localStorage` (`src/store.ts` implements the core `ProgressStore`). Nothing leaves the browser.
- **Text:** question cards and the companion use `packages/locales`; the few demo-only lines are in `src/text.ts`. Arabic uses the bundled Noto Sans Arabic font and a right-to-left layout.
- **Art:** everything is drawn in code (canvas shapes and the companion's SVG). No images, no copyrighted art.
- **Copied from the desktop overlay:** `src/ui/Companion.tsx`, `useCompanion.ts`, `companion.css`, `sounds.ts` and the card styles. Keep them in step.

## Run

```sh
pnpm --filter @game-learning/web-demo dev       # http://localhost:5173
pnpm --filter @game-learning/web-demo build     # → apps/web-demo/dist (static files)
pnpm --filter @game-learning/web-demo test      # unit tests (store, game ↔ engine)
pnpm --filter @game-learning/web-demo exec playwright install chromium   # once
pnpm --filter @game-learning/web-demo e2e       # build, then a Playwright smoke test
SCREENSHOTS=1 pnpm --filter @game-learning/web-demo e2e   # also saves screenshots/
```

Add `?lang=ar` or `?lang=en` to the address to choose the language.

- **Base path:** the build uses relative paths (`base: './'`), so `dist/` works at any address. Set `DEMO_BASE=/some/path/` to use an absolute one.
- **Voice (optional):** the packs' audio is generated and not in git. With `DEMO_AUDIO=1`, the build copies any `content/examples/<pack>/audio/<id>.wav` files and reads the questions aloud. Without it, the demo has no voice and stays small.

## Judge mode

A guided tour of every learning moment in about a minute, for someone with no time to play (a hackathon judge, a teacher): the **Judge mode** button on the start screen, or a link with `?tour=1` (e.g. `…/play/?tour=1&lang=ar`). It drives the real game and engine: the knight falls and a question comes (answered right: the reward), it sits at a bench (a lesson, then a question answered wrong: the explanation), and it walks through a door (the companion tells a fact). A caption explains each step; it can be stopped at any time. Code: `src/tour.ts`.

## Make your own pack

The visitor pastes notes, picks the language and pastes **their own** Gemini API key (free from [Google AI Studio](https://aistudio.google.com/apikey)). The page then calls Google's Gemini API directly (REST `generateContent`, JSON with a response schema) three times, and shows each step as it happens:

1. **Facts and a short lesson** (one call): the pipeline's `FACTS_SYSTEM` and `REWORK_SYSTEM` rules, adapted to pasted notes.
2. **Questions:** the pipeline's `QUESTIONS_SYSTEM`, asking for 10–14 questions of at least four types.
3. **Review:** the pipeline's `REVIEW_SYSTEM` checks every question against the facts; questions flagged as wrong (or with two right answers, or not answerable) are dropped. If the review call fails, the questions are kept unchecked and the page says so.

Every fact, lesson part and question is checked with the `@game-learning/content` schemas; bad items are dropped, not fixed. The right answers are spread over the positions with the pipeline's `balanceAnswers`. Fewer than 4 good questions: a friendly message and a retry. The prompts, the question converter and the balancing come from `apps/pipeline` (`@game-learning/pipeline/prompts`, `/draft-question`, `/balance`), so both follow the same rules.

- **Models:** the pipeline's fast ladder (`gemini-3.6-flash` → `gemini-3.5-flash` → `gemini-3.5-flash-lite`). A busy model (503) gets one retry and then the next model takes over; a model that times out (60 s), is out of daily quota or does not exist for the key is skipped for the rest of the pack; when every model is busy, one more pass follows after 5 s.
- **Errors** have their own message in both languages: no key, a key Google refuses (400 API_KEY_INVALID, 401, 403), quota (429), busy, network, unreadable answers, blocked notes, too few questions. The key never appears in an error.
- **Privacy:** the notes and the key go straight from the browser to `generativelanguage.googleapis.com` (the key in the `x-goog-api-key` header, not in the address). The key is kept only in `sessionStorage` (forgotten when the tab closes). The generated pack is kept in `localStorage` so a reload offers **Play my last pack**. There is no server.
- **Code:** `src/own/` (`gemini.ts` the browser client, `generate.ts` the steps and checks, `prompts.ts`, `saved.ts`, `OwnNotes.tsx` the panel). It is its own chunk, loaded when opened.
- **Tests:** unit tests use a mocked `fetch`; the Playwright smoke test answers Google's address with canned JSON (`e2e/gemini-fixtures.ts`), so CI needs no key. A real run for a manual check (never in CI; the key comes from the environment and is masked in screenshots):

```sh
GEMINI_API_KEY=… REAL_GEMINI=1 pnpm --filter @game-learning/web-demo exec playwright test real-gemini
```

## Deploy

`.github/workflows/pages.yml` builds the demo and publishes `apps/web-demo/dist` on GitHub Pages on every push to `main` that touches it. One-time setup: **Settings → Pages → Source: GitHub Actions**.
