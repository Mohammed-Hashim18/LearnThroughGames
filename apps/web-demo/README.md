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

## Deploy

`.github/workflows/pages.yml` builds the demo and publishes `apps/web-demo/dist` on GitHub Pages on every push to `main` that touches it. One-time setup: **Settings → Pages → Source: GitHub Actions**.
