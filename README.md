# Game Learning

**English** · [العربية](README.ar.md)

[![CI](https://github.com/Mohammed-Hashim18/LearnThroughGames/actions/workflows/ci.yml/badge.svg)](https://github.com/Mohammed-Hashim18/LearnThroughGames/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Mohammed-Hashim18/LearnThroughGames?include_prereleases)](https://github.com/Mohammed-Hashim18/LearnThroughGames/releases)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

**Study inside the games you already play.** Keep playing your game (Hollow Knight first). At natural moments, such as after a death or at a bench, a short challenge from **your own study material** appears inside the game. Right answers help you play: Geo, soul, a short shield. A small companion character cheers you on.

**تعلّم وأنت تلعب:** تبقى في لعبتك المفضلة، وتظهر لك أسئلة ودروس قصيرة من مادتك الدراسية في لحظات طبيعية، والإجابة الصحيحة تساعدك في اللعب. يدعم العربية والإنجليزية.

> **Status:** early prototype (0.2, pre-release). Built in the open; feedback and contributions welcome.

## How it works

1. **Bring your material:** a book (PDF), your notes, or flashcards (Anki, Quizlet, CSV).
2. **AI makes a content pack:** facts, short lessons, questions of five types and a voice, each step checked by a second AI ([how](docs/CONTENT-FORMAT.md)).
3. **Play:** the app runs next to your game and brings the right question at the right moment. Spaced repetition decides what to review. Everything works offline during play ([privacy](docs/PRIVACY.md)).

## Features

✅ tried in real play · 🧪 built and tested automatically, waiting for a real play-test · 🗺️ planned ([details](docs/TESTING-STATUS.md))

| Area          | Feature                                                                                          | Status |
| ------------- | ------------------------------------------------------------------------------------------------ | ------ |
| **Moments**   | Question after a death, with an in-game reward                                                   | ✅     |
|               | At benches (with a short lesson), new areas, before bosses, every N minutes, warm-up             | 🧪     |
|               | "Did you know" facts while loading and when talking to characters                                | 🧪     |
|               | Study breaks: the game pauses until you answer enough                                            | 🧪     |
| **Questions** | Multiple choice, true/false                                                                      | ✅     |
|               | Typed answers, ordering, matching; hints; time limit                                             | 🧪     |
|               | "Why is that?" after a right answer: pick the reason, earn a bonus                               | 🧪     |
|               | Read aloud (Arabic and English voices)                                                           | ✅     |
|               | Answer by voice (experimental: slow, needs the exact words)                                      | 🧪     |
|               | Talk with the companion (live voice, online, opt-in): it asks, you answer naturally              | 🧪     |
| **Companion** | Drops in when a save loads, wears the game's costume, reacts and talks                           | 🧪     |
|               | Powers: soul and a short shield for right answers                                                | 🧪     |
|               | Fights beside you after a streak                                                                 | 🗺️     |
|               | Ask the companion: type a question, it answers from your notes (offline)                         | 🧪     |
| **Content**   | AI pipeline: book or notes → lessons, facts, questions, voice                                    | ✅     |
|               | Import Anki, Quizlet, CSV (no AI needed)                                                         | 🧪     |
|               | Example packs: Arabic (amazing animals), English (solar system, water cycle)                     | ✅     |
|               | Teacher review page (keep / edit / remove) and "Checked by a teacher" badge                      | 🧪     |
| **App**       | Windows installer, auto-update, Arabic / English switch                                          | ✅     |
|               | Questions drawn inside the game (full screen, controller, Arabic text)                           | 🧪     |
|               | Players, templates, parent PIN, progress report, weekly summary, phone as answer pad             | 🧪     |
|               | Question of the day and streak shields (phone and main window)                                   | 🧪     |
|               | Accessibility: text size, high contrast, readable font, less motion                              | 🧪     |
|               | Streamer mode: Twitch chat votes on each question (read-only, no login)                          | 🧪     |
|               | Knowledge map: your pack as a game map; practise one area                                        | 🧪     |
| **Games**     | Hollow Knight (mod)                                                                              | ✅     |
|               | Luanti (free, open source): mod with questions in game windows                                   | 🧪     |
|               | More games                                                                                       | 🗺️     |
| Area          | Feature                                                                                          | Status |
| ------------- | --------------------------------------------------------------------------------------------     | ------ |
| **Moments**   | Question after a death, with an in-game reward                                                   | ✅     |
|               | At benches (with a short lesson), new areas, before bosses, every N minutes, warm-up             | 🧪     |
|               | Calm moments: never in the middle of a fight; a gentle hourly limit; backs off after "Later"     | 🧪     |
|               | "Did you know" facts while loading and when talking to characters                                | 🧪     |
|               | Study breaks: the game pauses until you answer enough                                            | 🧪     |
| **Questions** | Multiple choice, true/false                                                                      | ✅     |
|               | Typed answers, ordering, matching; hints; time limit                                             | 🧪     |
|               | Read aloud (Arabic and English voices)                                                           | ✅     |
|               | Answer by voice (experimental: slow, needs the exact words)                                      | 🧪     |
| **Companion** | Drops in when a save loads, wears the game's costume, reacts and talks                           | 🧪     |
|               | Powers: soul and a short shield for right answers                                                | 🧪     |
|               | Fights beside you after a streak                                                                 | 🗺️     |
| **Content**   | AI pipeline: book or notes → lessons, facts, questions, voice                                    | ✅     |
|               | Import Anki, Quizlet, CSV (no AI needed)                                                         | 🧪     |
|               | Example packs: Arabic (amazing animals), English (solar system, water cycle)                     | ✅     |
| **App**       | Windows installer, auto-update, Arabic / English switch                                          | ✅     |
|               | Questions drawn inside the game (full screen, controller, Arabic text)                           | 🧪     |
|               | Players, templates, parent PIN, progress report, weekly summary, phone as answer pad             | 🧪     |
|               | Accessibility: text size, high contrast, readable font, less motion                              | 🧪     |
| **Games**     | Hollow Knight (mod)                                                                              | ✅     |
|               | A free game anyone can try, more games                                                           | 🗺️     |
| Area          | Feature                                                                                          | Status |
| ------------- | ------------------------------------------------------------------------------------------------ | ------ |
| **Moments**   | Question after a death, with an in-game reward                                                   | ✅     |
|               | At benches (with a short lesson), new areas, before bosses, every N minutes, warm-up             | 🧪     |
|               | "Did you know" facts while loading and when talking to characters                                | 🧪     |
|               | Study breaks: the game pauses until you answer enough                                            | 🧪     |
| **Questions** | Multiple choice, true/false                                                                      | ✅     |
|               | Typed answers, ordering, matching; hints; time limit                                             | 🧪     |
|               | Read aloud (Arabic and English voices)                                                           | ✅     |
|               | Answer by voice (experimental: slow, needs the exact words)                                      | 🧪     |
| **Companion** | Drops in when a save loads, wears the game's costume, reacts and talks                           | 🧪     |
|               | Powers: soul and a short shield for right answers                                                | 🧪     |
|               | Fights beside you after a streak                                                                 | 🗺️     |
| **Content**   | AI pipeline: book or notes → lessons, facts, questions, voice                                    | ✅     |
|               | Import Anki, Quizlet, CSV (no AI needed)                                                         | 🧪     |
|               | Example packs: Arabic (amazing animals), English (solar system, water cycle)                     | ✅     |
| **App**       | Windows installer, auto-update, Arabic / English switch                                          | ✅     |
|               | Questions drawn inside the game (full screen, controller, Arabic text)                           | 🧪     |
|               | Players, templates, parent PIN, progress report, weekly summary, phone as answer pad             | 🧪     |
|               | Accessibility: text size, high contrast, readable font, less motion                              | 🧪     |
| **Friends**   | Study race with friends: power cards, sabotages, answer to defend (same network, VPN, or online) | 🧪     |
| **Games**     | Hollow Knight (mod)                                                                              | ✅     |
|               | A free game anyone can try, more games                                                           | 🗺️     |
|               | Terraria (tModLoader mod): deaths, bosses, beds, new biomes; coins, life, buffs                  | 🧪     |
|               | A free game anyone can try, more games                                                           | 🗺️     |

## Try it

1. Download **`GameLearning-Setup-<version>.exe`** from [Releases](https://github.com/Mohammed-Hashim18/LearnThroughGames/releases) and run it. Windows may say "unknown publisher" (not code-signed yet): **More info → Run anyway**.
2. The main window opens with an example pack. Pick **العربية** or **English** at the top.
3. **Hollow Knight:** also download `GameLearning-HollowKnight-<version>.zip` and follow the [mod guide](integrations/hollow-knight/README.md). Use **borderless window** mode to see the companion.
4. **No Hollow Knight? Luanti** (free): follow the [Luanti mod guide](integrations/luanti/README.md) (🧪 not yet tried in the real game).
5. Your own material: **Choose content pack** in the main window. Everything else is in the [user guide](docs/USER-GUIDE.md).

Testing for us? Follow the [play-test guide](docs/PLAYTEST-GUIDE.md) and fill in the [feedback form](https://github.com/Mohammed-Hashim18/LearnThroughGames/issues/new?template=playtest.yml).

## For developers

Needs Node 24+, pnpm 10; for the Hollow Knight mod, the .NET SDK and the Hollow Knight Modding API (e.g. via Lumafly).

```sh
pnpm install
pnpm test          # unit and end-to-end tests
pnpm app           # start the app (it starts the hub)
pnpm sim           # no game? a fake one: press d to "die"
pnpm demo          # the browser demo (a tiny platformer, no game needed)
pnpm mod:install   # build the Hollow Knight mod into the game's Mods folder
pnpm pipeline all -p <pack>   # book or notes → content pack (needs a Gemini key in .env)
```

```
Hollow Knight mod (C#) ──┐                       ┌── App window and overlay (Electron)
Simulator (fake game) ───┼── Game Protocol ── Hub ┤
Luanti mod (Lua) ────────┘ (WebSocket or HTTP)    └── Phone (answer pad)
```

| Folder                       | What                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------ |
| `packages/protocol`          | The wire protocol (zod schemas + JSON Schema). The public contract for integrations. |
| `packages/core`              | The engine, no IO: when to ask, which question (FSRS), grading, rewards.             |
| `packages/hub`               | Local WebSocket service that runs the engine.                                        |
| `packages/locales`           | All player-facing text: `ar.json`, `en.json`.                                        |
| `packages/content`           | Content pack format: facts, lessons, questions.                                      |
| `apps/desktop`               | Electron app: main window, overlay, companion, settings.                             |
| `apps/pipeline`              | CLI that turns a book or notes into a content pack.                                  |
| `apps/web-demo`              | Browser demo: a tiny platformer driven by the real engine.                           |
| `integrations/hollow-knight` | Hollow Knight Modding API mod.                                                       |
| `integrations/luanti`        | Luanti (Minetest) mod in Lua, over the hub's HTTP bridge.                            |
| `integrations/simulator`     | A fake game, to develop without owning one.                                          |

Start with [CONTRIBUTING.md](CONTRIBUTING.md) and the [good first issues](https://github.com/Mohammed-Hashim18/LearnThroughGames/labels/good%20first%20issue). Build the installer: `pnpm --filter @game-learning/desktop dist` ([releasing](docs/RELEASING.md)).

## Docs

| Doc                                                                  | What it covers                                              |
| -------------------------------------------------------------------- | ----------------------------------------------------------- |
| [Website](https://mohammed-hashim18.github.io/LearnThroughGames/)    | All the docs below as a website, in English and Arabic      |
| [User guide](docs/USER-GUIDE.md)                                     | Every feature and setting                                   |
| [Roadmap](docs/ROADMAP.md)                                           | V1, V2, V3 and their phases                                 |
| [Architecture](docs/ARCHITECTURE.md) · [Protocol](docs/PROTOCOL.md)  | How the parts fit; how a game mod talks to the hub          |
| [Content format](docs/CONTENT-FORMAT.md)                             | How study material is stored, and making a pack from notes  |
| [Your first pack](docs/tutorial-first-pack.md)                       | Write a small pack by hand in 15 minutes, check it, play it |
| [Companion](docs/COMPANION.md)                                       | The character: personality, looks, costumes                 |
| [Ideas](docs/IDEAS.md) · [Brief](docs/BRIEF.md)                      | Every idea, scored; the original concept                    |
| [Privacy](docs/PRIVACY.md) · [Platforms](docs/PLATFORMS.md)          | What stays on the PC; consoles and phones later             |
| [Testing status](docs/TESTING-STATUS.md) · [Changelog](CHANGELOG.md) | What was tried for real; what changed                       |
| [Decisions (ADR)](docs/adr/)                                         | Big decisions and why                                       |

## License

Code: [Apache-2.0](LICENSE). Content packs carry their own license (the examples: CC BY-SA 4.0); copyrighted textbooks stay private (`content/private/` is gitignored). Third-party notices: [THIRD-PARTY.md](THIRD-PARTY.md).
