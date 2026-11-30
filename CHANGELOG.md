# Changelog

What changed in each release, for players and contributors. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/) (0.x: anything may still change).

## [Unreleased]

### Added

- **Memory tips:** after a wrong answer, the companion gives a short, friendly trick to remember the right answer next time (a mnemonic, a rhyme, a vivid comparison), not just the explanation. It shows on the answer card (overlay, phone, web demo, inside Hollow Knight) and the companion says it a moment after its comforting line. Tips are written ahead of time by the new pipeline step `tips` and checked by a second model, so play stays offline; the example packs ship with them. Optional `tip` in questions.json and in the `feedback` message; setting `memoryTips` (on by default).
- **Make a pack from my notes** (desktop app, «اصنع حزمة من ملاحظاتي»): paste notes or pick a `.md`, `.txt` or `.pdf` file, enter your own Gemini key once (saved encrypted with Electron safeStorage), and the app runs the real pipeline steps (read → facts → rework → verify → questions → balance → review → check) with visible progress and Cancel, then shows the counts and what the checks found. Questions the review marks as serious are taken out. **Study this pack now** switches to it; packs you made appear under **My packs** in the main window. Locked by the parent PIN. Pipeline: new `makePack()` (`@game-learning/pipeline/make-pack`) and a fake AI for tests (`GL_FAKE_LLM=1`).
- **Learning check** in the main window: the same 5 questions before and after playing, the score each time and the change (e.g. 2/5 → 4/5), and anonymous results to copy. Saved per player.
- **Second chance (the Shade keeps your mistake):** a question answered wrong (or put off) at a death comes back when the player gets back what they lost; in Hollow Knight, when they beat their Shade. New standard event `player.recovered`. Needs a real play-test.
- **Web demo: judge mode.** A button (or `?tour=1`) runs a one-minute guided tour of every learning moment, with captions in Arabic and English, driving the real game and engine.
- **One-file packs (`.glpack`):** share the pack you study as one file and open one with a double click (checked before anything is written: safe paths, allowed file types, size limits, a valid manifest). `@game-learning/content/bundle`.
- **Quiet hours** (settings `quietFrom`, `quietUntil`, whole hours): no questions, lessons, facts or study breaks in that time, e.g. 21 → 7 for the night. Applied at once.
- **Certificates:** "My progress" shows a certificate for each lesson the player has mastered (80% of its facts strong), with the player's name, the lesson and the date; Ctrl+P prints only the certificates (or saves them as a PDF).
- **Mistake notebook** in "My progress": the questions answered wrong last time, newest first, with the right answer and the explanation.
- **Focus (tomorrow's test):** choose a lesson in the main window and every question comes from it, until "All lessons" is chosen again (setting `focusLesson`, applied at once).
- **Exam countdown** (setting `examDate`): in the last two weeks before the exam every question gets its turn, never-asked and oldest reviews first, so everything is fresh on the day.
- **"I'm sure"** on the question card (app and web demo; S in the demo): sure and right doubles the reward, sure and wrong says it is worth a second look, and "My progress" shows how often you are right when you are sure. Right 9 times in 10 over 20 "sure" answers earns the badge **"You know what you know!"**. Protocol: optional `sure` on `answer` and `feedback`. On the Hollow Knight card: **S** or Quick Cast before answering.
- **Word check** in the pipeline's `check` step: words in lessons, questions and facts that look misspelt (not in the source, but one letter from a word that is), with where they are. It finds the typos that were fixed by hand in the Arabic tester packs and stays quiet on Arabic plurals and verb forms.
- **Homework first** (setting `homeworkMinutes`, 0 = off; 10 in the "Serious study" template): the first minutes of play ask a question every 2 minutes, then this stops and play gets lighter. Only time in actual play counts.
- **Mistakes at the bench:** resting at a bench asks a question you got wrong the last time you saw it (also from an earlier day) when there is one, so benches become a calm review of your mistakes. Other moments keep the usual spaced-repetition order.
- **Make a pack from photos, with your own AI:** tick "My notes are photos", copy the prompt and attach photos of the book pages (or handwriting) in the AI chat. The chat writes down their text first; the app keeps it as the pack's source and checks against it. Typed notes are optional. With a real Gemini run on a photo of an Arabic page: 168 of 170 words read exactly, 17 facts and 39 questions.
- **Make a pack with your own AI: a second opinion** (optional step 3): **Copy the check prompt** (the notes, the questions and their answer keys, and the pipeline's own review rules) into another AI chat, and paste its answer back. Questions with a serious problem (wrong answer key, two right answers, not answerable from the notes) are taken out; small notes are kept in the pack's checks. In tests with real Gemini it found both planted wrong answers in Arabic and in English, plus one real problem each time.
- **A message for parents** in the weekly summary: a short ready-to-send text (answers, % right, minutes played, up to 3 facts learned and 2 to practise), in the app's language, with no name in it, to copy into WhatsApp or an e-mail.
- **Live voice (experimental, off by default):** talk with the companion like a voice chat. It asks the question out loud, you answer in your own words, and it replies in about a second (Gemini Live; you can interrupt it, ask "why?" or ask for a hint). It teaches bench lessons out loud and uses natural fillers ("hmm, let me see…"). The engine still grades: the companion hands your answer over with a tool call. Modes: pause the game, or keep playing (it listens when it asks or with the hotkey, also after a wake word, "hey buddy" / «يا رفيق», heard on the PC only, or always). Services: your own Gemini key, our free minutes (a Cloudflare Worker that hands out one-session tokens with daily limits, `apps/live-worker`), or Groq (open models with Windows voices). An agreement screen comes first; keys are stored encrypted, and the overlay only ever gets short-lived tokens. New package `@game-learning/live`. Also: "what do my notes say about…" looks things up in your own pack in the background while it talks; "quiz me", "teach me", "how am I doing?" and "what did I get wrong?" by voice; the right stick talks in Hollow Knight and the companion's mouth moves with its voice. Then: live voice in the **web demo** too (no install; our free minutes), the companion **remembers you** between sessions (notes and old mistakes, on your device, with a Forget button), and in Hollow Knight the game's sound fades down and a **Listening…** sign shows while it listens. It also stays connected between questions while you play, reacts in a few words to game moments (a boss, a new area), retries old mistakes by voice ("quiz me on what I got wrong"), and shows the free sessions left today. Ordering and matching questions can be answered out loud, long talks keep their context across reconnects (session resumption), and you can pick its voice and Arabic dialect (Gulf, Yemeni, Egyptian, Levantine or standard). When live voice cannot be reached, answers by voice fall back to the speech model on the PC. Default model gemini-3.8-live. Study, speed test and real end-to-end tests: [docs/VOICE-LIVE.md](docs/VOICE-LIVE.md).
- **Web demo: "Your own AI (no key)"**, now the default in "Use my own notes": copy the prompt into any AI chat, paste its answer, and play. The answer is checked as it is pasted; the page sends nothing. The Gemini key way is still there.

### Changed

- **The Hollow Knight companion's entrance:** it now arrives in its own look, flying in from the edge of the screen, and changes into the game's style in a burst of soul light when it reaches the Knight, then follows him (play-test idea). Needs a real play-test.

## [0.2.1] - 2026-11-27 (the hackathon prototype)

Everything since 0.1.0. 0.2.0 (26 Nov) was an early build of this list; 0.2.1 adds the companion that lives in Hollow Knight's world, the game-style question card, questions that no longer repeat too soon, the browser demo and settings that apply at once. Voice answers are experimental (off by default; slow and weak in Arabic while a game runs). What was tried in real play: see [docs/TESTING-STATUS.md](docs/TESTING-STATUS.md).

### Added

- **Make a pack: "Your own AI (no key)"**, now the default: **Copy the prompt** (the notes plus the exact answer format), paste it into any AI chat you already use (ChatGPT, Gemini, Claude…), and paste its answer back. The answer is checked as you paste it (what was found, what will be left out, or what to ask the AI to fix), then the app writes the pack and runs the offline checks (answer balance, coverage, word check). No key, no account, and the app sends nothing. Notes up to about 3000 words; a PDF still needs a Gemini key. Pipeline: `@game-learning/pipeline/own-ai` and `packFromAnswer()`.
- **Voice answers (experimental, off by default):** say the answer in Arabic or English (multiple choice: the choice or its number/letter; true/false; typed). Mic button on the card and Ctrl+Shift+V, also when the game draws the question. Speech is recognised on the PC by Whisper (Transformers.js); the model is downloaded once, then it works offline. When unsure, nothing is sent. Settings `voiceAnswers`, `voiceModel`, `voiceHotkey`.
- **Web demo** (`apps/web-demo`): play in the browser, no install and no other game. A short original platformer where deaths, benches and doors bring questions, lessons and facts from the example packs (Arabic and English), driven by the real engine; progress stays in the browser. Published on GitHub Pages.
- **Web demo: make your own pack.** Paste a few lines of your own notes (Arabic or English) and your own free Gemini key: the AI finds the facts, writes a short lesson and questions of several types, checks them, and you play with them at once. It runs in the browser with the pipeline's own prompts and checks; the notes and key go only to Google.
- **The companion:** a small character in the overlay that drops in when a save loads, changes into a Hollow Knight-style costume, and reacts with moods and short lines (Arabic and English). Placeholder art.
- **The companion inside Hollow Knight** (#93): the mod draws the companion next to the Knight, so it shows in exclusive full screen too. It follows the Knight with a gentle float, drops in at save load and changes into its costume, thinks during a question, cheers or comforts after the answer, cheers with sparkles for rewards and says "Did you know?" for facts, with a short speech bubble (Arabic and English). The art is the overlay's drawing rendered to PNGs (`pnpm --filter @game-learning/desktop render:companion`). New setting `companionInGame` (on by default, also in the game's menu); the overlay hides its own companion while the game draws one (protocol: `capabilities.companion`, `state.games[].drawsCompanion`).
- **The Hollow Knight companion feels like part of the game** (first play-test feedback): it is now a sprite in the game's world (layered just behind the Knight, through the game's camera) with a faint soul glow; it looks the way the Knight looks and turns with a quick squash; it follows like the game's pets (a spring with a little lag, hurries when far, hover bob, a lean, a faint trail, a puff on a respawn); it flinches when the Knight is hit, glows while focusing, moves toward an open question card and looks at it, glances around when idle, and sparkles when it cheers (with a soft sound from the game's own menu). Mod pictures in a three-quarter view with a heavier ink outline. New setting `companionPlace`: `follow` (default), `corner` (small, bottom-left) or `hidden` (no companion at all), also in the game's menu, applied at once.
- **Arabic example pack** "عالم الحيوان المدهش": notes written for the project, turned into lessons, facts, questions and Arabic voice by the AI pipeline. New players on an Arabic Windows start with it.
- **Companion powers** (#94): a right answer also refills soul and gives a 5-second shield in Hollow Knight (setting `companionPowers`).
- **Language switch** in the main window (العربية / English): the app's windows change language, and example packs follow. Also in Settings as "App language".
- **Sounds** for right and wrong answers and rewards; **auto-update** from GitHub Releases.
- **Questions inside Hollow Knight:** the game pauses and shows the question; keyboard and controller; Arabic shaped right to left.
- **Main window:** status, player, template and every action; opens at start, from the Start menu and with a left-click on the tray star.
- **Settings:** a settings window generated from the schema, templates by goal (and your own), players (profiles), a parent PIN lock, per-game settings, and the most-used settings inside Hollow Knight (Options → Mods → Game Learning).
- **More moments to learn:** benches, new areas, bosses, every N minutes, a warm-up, a short lesson at benches, facts while loading and from NPCs, study breaks.
- **More question types:** typed answers, ordering, matching; hints; an answer time limit.
- **Progress:** daily goal and streak calendar, My progress window, weekly summary, knowledge bonus.
- **Phone as an answer pad** (QR pairing on the home network).
- **Import** Anki decks, CSV, TSV and Quizlet exports.
- **Accessibility:** text size everywhere, high contrast, reduced motion, reading time.
- **Pipeline:** Markdown notes as a source, answer balancing, question review, thin-facts retry, model fallback rounds.

### Changed

- **The question card in Hollow Knight looks like part of the game:** a dark translucent card with a thin pale frame and fleurs (an original drawing in the game's style, `scripts/hk-card-art.mjs`), the game's own fonts (Trajan for the title, Perpetua for the text; found in the game at runtime, not shipped), and **Amiri** for Arabic (bundled, SIL OFL 1.1). Choices are plain lines with their key number, the chosen one marked by a pointer and a soft glow; a title says why the card appeared ("After the fall", "At the bench"…); the answer shows a soft gold verdict (right) or a muted red one (wrong), the explanation and, when sent, a memory tip. Lessons use the same card; facts and study breaks look like the game's area titles. The card fades in (off with reduced motion); high contrast keeps a solid black card with white text and a yellow choice. If the game's fonts or Amiri cannot be loaded, the card uses Unity's default font as before (see the mod's log). Preview without the game: `node scripts/hk-card-preview.mjs`.
- **Settings apply at once, without restarting the app** (#97): the game stays connected. Only the pack, the language, where questions appear and the readable font still restart.
- The companion tells "did you know" facts in its speech bubble.
- The example packs in the installer now include their voice files.
- Clock-based questions wait until a save is loaded (no questions on the title screen).
- Lesson text uses react-markdown; the app bundles the Noto Sans Arabic font; the shipped app turns off risky Electron features.

### Fixed

- Settings changed in the app now reach the game's own menu (and the in-game card's text size and contrast) at once; before, the game only saw them after reconnecting.
- The warm-up runs once per play session, not again after every app restart.
- The question voice stops when the question is answered.
- After a question at a bench, the Knight can no longer move while sitting.

## [0.1.0] - 2026-11-21

### Added

- First pre-release: the desktop overlay and the Hollow Knight mod. Dying asks a question from the pack; a right answer grants Geo in the game.
