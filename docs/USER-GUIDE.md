# User guide

Everything the app can do, and every setting. New here? Start with the [README](../README.md).

## The main window and the tray

The main window shows the game status, XP, player, template and language, with buttons for settings, progress, phone and the content pack. A ⭐ icon also sits in the tray (bottom right): left-click it to open the window again, right-click for a quick menu (choose pack, settings, open the log, hide or show XP, quit). Closing the window keeps the app running next to your game; turn off **Open the main window when the app starts** in settings if you prefer it to wait quietly.

**Language:** **العربية / English** at the top of the main window switches the app's windows. If you study an example pack, you also get the example in that language; your own packs stay as they are.

## Share a pack as one file (.glpack)

**Share this pack (one file)** in the main window saves the pack you study as a single `.glpack` file (the questions, lessons, facts and voice; not the source pages), ready to send on WhatsApp or by e-mail. On the other PC, **Open a pack file**, or a double click on the file, checks it and installs it in `<config folder>/packs/<pack id>` (an older copy of the same pack is replaced), then offers to study it. A file with anything unexpected inside (unsafe paths, programs, a broken manifest) is refused and nothing is written. Opening a pack file is locked while a parent PIN is set.

## Make a pack from my notes

**اصنع حزمة من ملاحظاتي / Make a pack from my notes** in the main window (or the tray menu) turns your own notes into a pack, with no command line:

1. Paste your notes, or **Choose a file…** (`.md`, `.txt`, or a `.pdf` of up to 30 pages). Lines that start with `## ` begin a new part; long notes are split into lessons of a few hundred words.
2. Optional: a title, the language of the notes (العربية / English), and who will study it (age, grade).
3. The first time, paste your own **Gemini key** (free from [Google AI Studio](https://aistudio.google.com/apikey)). It is saved encrypted on this PC (Windows protects it for your Windows user) in its own file in the app's config folder, never in `settings.json` and never in the log. **Change** or **Remove the key** at any time. Developers can set `GEMINI_API_KEY` in the environment instead.
4. Press **Make it**. The app runs the same AI steps as `pnpm pipeline all`: reading → finding the facts → writing the lessons → checking the lessons → writing the questions → checking the questions. It takes a few minutes (about 1.5 to 3 minutes for a page of notes); **Cancel** stops at once and keeps nothing. Questions the check marks as seriously wrong are taken out.
5. The result shows the lessons, facts and questions (by type) and what the checks found. **Study this pack now** switches to it (the app restarts); **Open folder** shows its files.

Packs you made are listed under **My packs** in the main window: press **Study** to switch between them. They live in `%APPDATA%\game-learning\packs\`. Reading questions aloud is off by default: for English packs you can tick it (Gemini voice, free, slower); for Arabic packs it appears only when a Sawtak voice is configured (`SAWTAK_API_KEY`, `SAWTAK_VOICE`). A parent's PIN locks making and switching packs. What is sent: see [PRIVACY.md](PRIVACY.md).

## Play with Luanti (free game)

No Hollow Knight? [Luanti](https://www.luanti.org/) (formerly Minetest) is a free voxel game. Install the Game Learning mod ([guide](../integrations/luanti/README.md)), add `game_learning` to Luanti's **HTTP mods** setting, and turn the mod on for your world. Then open **Connect another game (Luanti)** in the main window, press **Copy**, and paste the `/gl_connect …` line into the game's chat once. Dying or sleeping in a bed brings a question in a game window; right answers give food. For Arabic packs, choose **Where questions appear → the app's window**, because Luanti cannot draw Arabic letters properly. Not yet tried in the real game (🧪).

## Ask the companion

Wondering "why?" after an explanation? Ask. **Ask the companion** («اسأل الرفيق») is in the main window, and on the game screen it opens with **Ctrl+Shift+A** (setting `askHotkey`) or with **Ask a question** on the answer card.

- Type a question in Arabic or English, like "why do clouds form?" or «لماذا لا تغوص أقدام الجمل في الرمل؟», and press **Ask** (or Enter).
- The companion shows the best sentence or two from your pack's lessons and facts, with the matching words marked, and where it comes from (lesson › section). **Read the whole section** opens the full section. Other good places in your notes are listed under it.
- If your notes do not answer it well enough, it says **I couldn't find that in your notes** and shows the 2-3 closest topics; press one to ask about it.
- It all runs on this PC: nothing is sent anywhere, and it works without internet. Spelling is forgiving: Arabic vowel marks, أ/إ/آ/ا, ة/ه, ى/ي and prefixes such as ال، و، ب don't matter, and common plurals such as قلوب / قلب, جبال / جبل, أقلام / قلم, مدارس / مدرسة are matched; English plurals and endings ("planets", "forming") don't either. It finds words from your notes, not meanings, so use words the lesson would use.
- **Ask your own AI** (setting `askOwnAi`, off by default): after an answer is found, it copies a prompt with your question and the passages found. Paste it into the AI chat you already use; it is asked to answer only from your notes. No key; the app itself sends nothing.
- Esc or × closes the box on the game screen. The answer is shown as text (it is not read aloud).

## Review this pack (for teachers and parents)

AI can make mistakes. **مراجعة الحزمة / Review this pack** in the main window (or the tray menu) shows every question of the pack you study on one page, grouped by lesson: the question, the right answer, the wrong choices, the explanation and the fact it comes from. For each one:

- **Keep** (key **K**): it is fine.
- **Edit** (key **E**): fix the question, the choices, which one is right, or the explanation, right there. **Save** (Ctrl+Enter) checks it first (no empty choice, two choices not the same, one right answer). **Esc** cancels.
- **Remove** (key **R**): it is never asked.
- **Undo** (key **U**) forgets the decision; **↑ ↓** move between questions.

The filters show only the questions **not reviewed yet**, the ones **flagged by checks** (problems the pipeline's AI review wrote in `coverage.json`, and quick checks such as two equal choices or a very long question), or the **removed** ones. The bar at the top counts "34 of 60 reviewed". Type your name once; it goes on the badge.

The pack's own files are never changed. Your decisions are saved at once in a small review file: `review.json` in the pack's folder, or `%APPDATA%\game-learning\reviews\<pack id>.json` for the example packs. The game uses them the next time the app starts, or now with **Use the changes now (restarts the app)**.

When every question is reviewed, the pack shows **Checked by a teacher**, with your name and the date, in the main window and in **My progress**. If the pack gets new questions later, it says how many are not reviewed yet. **Export a reviewed copy…** writes a copy of the pack, with your changes, into a folder you choose (as `<pack id>-reviewed`), ready to share; when it is fully reviewed, the badge travels with it. With a parent PIN, the page asks for the PIN first.

## Translate a pack (Arabic ↔ English)

**ترجم حزمة / Translate a pack** in the main window (or the tray menu) makes an English copy of an Arabic pack, or the reverse, with the AI chat you already use (ChatGPT, Gemini, Claude…). No key, no account:

1. Choose the pack: the one you are studying, an example pack, or one of **My packs**.
2. Press **Copy part 1**, paste it into your AI chat and paste its whole answer back into the box. Long packs come in a few parts so each fits in one chat answer; send them one after another in the same chat.
3. The answer is checked as you paste it: every fact and lesson must come back, and each question must keep its number of choices, items and pairs. A question that comes back changed is left out (the app says how many).
4. **Make the translated pack** saves it in **My packs** (its id gets the other language, e.g. `example-ar-animals` → `example-en-animals`). **Study it now** switches to it.

Only the words are sent: which answer is right, the order of items and which fact a question tests are never in the prompt, so the AI cannot change them. Audio is not copied (it was in the other language). From the command line: `pnpm translate -p <pack>` writes the prompts, `pnpm translate -p <pack> -a answer1.txt answer2.txt` writes the new pack.

## Import flashcards (Anki, Quizlet, CSV)

Already have cards? Turn them into a pack without any AI:

```sh
pnpm import-deck my-deck.apkg --out packs/spanish          # Anki export (.apkg)
pnpm import-deck words.csv --out packs/words --typed       # CSV/TSV: question, answer[, deck]
```

Each card becomes a fact and a question: multiple choice (wrong choices come from other cards in the deck), or a typed answer with `--typed` and for Anki cloze cards. Each deck becomes a unit. Quizlet's export (term TAB definition) works as is. Media (pictures, sounds) are not imported; `pnpm pipeline audio -p <pack>` can add voice.

## Learning check

In the main window, **Learning check** asks 5 short questions from the pack (multiple choice and true/false, spread over the lessons). No right or wrong is shown until the end, so it measures what you know. Take it before playing, then again after a few sessions: the same 5 questions come back, and the window shows the first score, the latest and the change (for example 2/5 → 4/5). **Copy the results** gives plain text with only dates and scores (no names), for a parent, a teacher or a study. The results stay on the PC, per player: `<config folder>/checks/<pack id>.json`.

## Weekly summary

Once a week the app opens a short summary by itself (tray icon → **Weekly summary…** any time): answers and accuracy, minutes played, days played, days with the daily goal met, facts learned this week and facts to practise next. It stays on this PC.

## Phone as an answer pad

Tray icon → **Phone as answer pad → Connect a phone…** shows a QR code. Scan it with a phone on the same Wi-Fi: questions then also appear on the phone, and you can answer there (handy from the sofa, or when the game is in full screen). Each phone gets its own key; **Forget all phones** removes them. Details: [docs/PLATFORMS.md](PLATFORMS.md#lan-pairing-built-phone-as-an-answer-pad).

## Question of the day and streak shields

Every day there is one **question of the day** («سؤال اليوم»): the question you are most likely to forget, picked by spaced repetition. It stays the same all day, on every screen. Answer it in the main window (the card under your stats) or on the phone page when no game question is on screen. Right or wrong, it counts for today; a right answer gives XP (no game needs to run, so there are no Geo or powers for it).

After it, a **quick review** of a few more questions (about 2 minutes). With **streak shields** on, a day with the review done keeps your daily-goal streak even if you did not play that day. In **My progress**, those days show a 🛡 in the calendar.

Settings (group "Question of the day and streak"): `questionOfTheDay` (on), `questionOfTheDayXp` (20), `streakShields` (on), `reviewQuestions` (5 = the question of the day + 4 more) and `dailyReminder` (a time like `18:30` for one Windows notification a day while the question waits; empty = off). Days follow your PC's calendar: moving between time zones or a clock change does not break a streak.

## Study race with friends

Race 2 to 4 friends: each plays their own game (Hollow Knight, or the simulator) with their own notes and progress, on their own PC. Every right answer gives a **power card**: a **boost** for you (Geo, a mask, soul, or a **ward** that blocks the next sabotage) or a **sabotage** for a rival (Darkness 10 s, Soul drain, Heavy feet 8 s). When a sabotage comes at you, a quick question from your own pack appears: answer it right in 10 seconds and it is cancelled. The first to the goal (20 right answers by default) wins; if the time limit (25 minutes) runs out, the most right answers wins. At the end everyone sees the standings and the facts they got right or should practise. Race answers count as normal reviews.

In the race, play cards with **Ctrl+Alt+1**, **Ctrl+Alt+2** and **Ctrl+Alt+3** (or click them). With two or more rivals, the same keys then pick who gets the sabotage. These keys only work while you are racing.

**Host on this network** (main window → Race with friends): the window shows the room code, this PC's addresses (for example `192.168.1.20:47476`) and a join link (`glrace://192.168.1.20:47476/ACD4FG`). Your friends type the code and the address under **Join a race**, or paste the link. If Windows asks about the firewall, allow private networks only. The room only accepts home-network addresses.

**Friends in another house, over a VPN:** install a VPN such as Tailscale on every PC and sign in to the same network. The host's Tailscale address (`100.x.y.z`) is shown with a **VPN** tag; friends join with it like on the same Wi-Fi. Addresses in 100.64.0.0/10 are accepted. For other VPNs, turn on **Accept players from any address** (`raceLanAllowAny`) in Settings → Study race, never on public Wi-Fi.

**Host online:** uses the online relay set in Settings (`raceRelayUrl`). Friends then join with the code alone (address empty). When no relay is set, or it cannot be reached, the app says so and offers **Host on this network instead**.

The host's settings decide the rules for everyone in the room (Settings → Study race: goal, time limit, hand size, sabotages on or off, cooldowns, defend time, catch-up, how often race questions come). A parent can turn races off with **Allow joining and hosting races** and lock it with the PIN. What the room sees: [docs/PRIVACY.md](PRIVACY.md).

To try it on one PC with two simulators, start each hub and its simulator with its own `GAME_LEARNING_HOME` folder.

## Progress report

See what was learned, fact by fact: **strong** (remembered over time), **learning**, **weak** (last answer wrong or under 60% right) and **not seen**.

```sh
pnpm report                      # the pack the app studies (from settings.json)
pnpm report --pack <dir> --all   # also list learning and strong facts
pnpm report --json               # for other tools
```

## Knowledge map

**Knowledge map** in the main window (or the tray) draws the pack as a game map on parchment. Each lesson is an area and each fact is a room, joined by corridors:

- **Dark fog**: not explored yet (no question about it so far).
- **Dashed outline**: seen, but still weak.
- **Hatched**: learning; the more right answers, the fuller.
- **Full colour with a bench**: mastered.

Each area shows how much of it is mastered. Point at a room, or move to it with Tab or the arrow keys, to see the fact, when you last saw it, the next review and your right and wrong answers (fog rooms stay hidden). Choose an area and press **Practise this area**: your next questions come from it until each of its facts was asked once (questions you got wrong still come back first). **Stop practising** ends it early. Practice is saved with your progress, so it carries on after you close the app. Leave it open next to your game: it fills in after every answer. While you practise an area, the question card on the overlay says so. It follows the high contrast, less motion and text size settings, and draws right to left in Arabic.

## "Why is that?"

Sometimes, a moment after a right answer, the card asks a second quick question: **Why is that?** Pick the real reason out of three. Asking "why" links what you know together, so it sticks better than the answer alone.

- **Right reason:** "You really get it!", a bonus (half the reward by default) and the question comes back later, because you clearly know it.
- **Wrong reason:** nothing is taken away (your first answer was right); the card shows the real reason.
- It never comes twice in a row, during a study break, or after a hint or a time-out. Turn it up, down or off with `whyChance` in Settings (group **Play**).
- It works on the app's card, on a phone, and on the Hollow Knight card.

## Voice answers

Answer by speaking, in Arabic or English. Turn on **Answer by voice** in Settings (group **Voice answers**).

- **On the question card:** press **Say it** (or **Ctrl+Shift+V**), then say the answer. Recording stops by itself when you stop talking (press again to stop early).
- **When the game shows the question** (Hollow Knight with `questionScreen: game`): press **Ctrl+Shift+V** and speak. The app listens and answers for you, like a click would.
- A small badge at the top of the screen shows **Listening…**, then what it heard. If it is not sure, it sends nothing and says **Didn't catch that, try again**.

What you can say:

| Question           | English                                                                                    | Arabic                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Multiple choice    | The choice itself ("Jupiter", "I think it's Jupiter"), or "two", "number 2", "second", "B" | الاختيار نفسه ("المشتري")، أو "الثاني"، "الخيار الثاني"، "رقم اثنين"، "اثنين"، "ب" |
| True or false      | true, yes, right, correct / false, no, wrong, not true                                     | صح، صحيح، نعم، أجل / خطأ، غلط، لا، غير صحيح                                        |
| Typed answer       | The answer ("The answer is Mars" sends "Mars"); it is graded like typed text               | الإجابة ("الجواب هو المريخ" تُرسل "المريخ")                                         |
| Ordering, matching | Not by voice yet: use the number keys or click                                             | ليس بالصوت بعد                                                                    |

With number choices ("4", "8"), a bare number means the value ("eight" picks "8"); "number two" or "the second one" means the position.

**Privacy:** speech is recognised **on this PC** by a small Whisper model; no sound or text leaves the computer. When you turn voice answers on, the app downloads the model once from Hugging Face (about 80 MB for the default `base` model) into `%APPDATA%\game-learning\models\`; after that it works offline. Windows must let desktop apps use the microphone (Windows Settings → Privacy & security → Microphone). Details: [PRIVACY.md](PRIVACY.md).

**Speed:** on a typical PC the `base` model needs about 2 seconds to understand a short answer (`tiny`: about 1 second but less accurate, especially in Arabic; `small`: about 10 seconds, best for Arabic). The model loads in the background when the app starts.

## Live voice: talk with the companion (experimental, online)

Talk with the companion like a voice chat. When a question opens, it asks it out loud. You answer in your own words ("hmm, I think it's the heart"), and it replies in about a second. You can interrupt it, ask "why?", or ask for a hint. At a bench it teaches the lesson out loud first. The game still grades every answer, so the companion cannot be talked into giving rewards.

Turn it on in **Settings → Live voice**:

1. **Live voice:** choose **My own key** (a free key from [aistudio.google.com/apikey](https://aistudio.google.com/apikey), entered once below and saved encrypted) or **Our free minutes** (no key; a few sessions a day, when the server is set up). A screen explains what is sent before it turns on. For a child, a parent agrees, and a settings PIN keeps it that way.
2. **While it talks:**
   - **Pause the game:** the game shows the question and waits while you talk. The microphone is open only while the question or lesson is open, and for a few seconds after the companion speaks.
   - **Keep playing:** the game never pauses. The companion asks out loud and the question appears on the overlay. Answer right after it asks, or press **Ctrl+Shift+V** to talk.
3. **When it listens** (besides questions):
   - **When it asks, or with the hotkey** (the default).
   - **Also when I call it:** say **"hey buddy"** or **«يا رفيق»** any time during play, like "hey Siri", for example "hey buddy, why do planets go round the Sun?". The wake word is heard **on this PC only** by a small speech model (about 40 MB, downloaded once). Nothing goes online until it hears the wake word. You can set your own wake words.
   - **Always:** everything you say during play goes to the companion. This is online the whole time and uses more of the free minutes. Use it with headphones, or the game's sound will reach the microphone.
4. **Service:** **Gemini Live** is the fastest. **Groq** uses open models and the Windows voices; it is slower and needs a free Groq key.

**Things to say** (start with "hey buddy" / «يا رفيق» when no question is open):

- "What do my notes say about rain?": it says "let me check my notes…", searches **your own pack** in the background while it talks, then answers in your material's words.
- "Quiz me" / «اسألني»: a question opens now. "Teach me something" or "explain the last lesson again": a short spoken lesson.
- "How am I doing?": XP, streak and today's goal. "What did I get wrong?": it goes over this session's mistakes.
- On a controller in Hollow Knight, press the **right stick** to talk (like Ctrl+Shift+V). The companion's mouth moves while it speaks.

**It remembers you:** with **Remember me** on (the default), the companion keeps short notes (what you find hard, what you like) and the questions you missed, on this PC only, and may bring them up next time ("last time the heart one was tricky…"). **Forget everything** in Settings → Live voice clears it.

**In Hollow Knight:** while the companion listens or talks, the game's sound fades down (**Game sound while it listens or talks**, 30% by default; 100 leaves it alone), and a small **● Listening…** sign shows at the top, also in full screen.

**No connection?** If live voice cannot be reached (no internet, or the free minutes are used up), you can still answer by voice: press **Ctrl+Shift+V** or the microphone on the card, and your answer is heard on this PC. The next question tries live voice again.

**Your companion's voice:** pick its voice and which Arabic it speaks (standard, Gulf, Yemeni, Egyptian, Levantine) in Settings → Live voice.

**More it does:** ordering and matching questions can be answered out loud too ("Mercury, then Venus, then Earth"). It remembers your talk for about an hour and a half, even after it reconnects. it stays connected for a few minutes while you play, so the next question comes at once. It says a few words at game moments (a boss, a new area; **React out loud to game moments** turns it off). Say "quiz me on what I got wrong" to try a missed question again. With our free minutes, Settings shows how many sessions are left today, and the caption warns when only a few are left.

**In the web demo:** press **Talk to the companion** during play (it asks first). It uses our free minutes; press **Talk** or `T` to ask anything.

A small caption at the bottom shows **Listening…**, what you said and what the companion says. All the usual ways to answer (click, number keys, phone, offline voice answers) keep working at the same time.

**Privacy:** live voice is the only feature that sends your voice online, and only after you agree. What goes out and where: [PRIVACY.md](PRIVACY.md).

## Streamer mode (Twitch chat plays along)

When you stream, your Twitch chat can vote on each question. In Settings, group **Streamer mode (Twitch chat)**: turn on **Streamer mode** and type your channel name (or paste its link, `twitch.tv/yourname`).

- When a multiple-choice or true/false question appears, viewers type **1-4** (or **!1**, or **A-D**; true/false: **1/2**, **A/B**, **true/false**). Each viewer's first vote counts.
- A small **Chat says** panel at the side of the screen shows the votes per choice (count and %), also when the game shows the question itself. Capture the overlay window in OBS to show it on stream.
- After you answer: **Chat was right!** or **Chat was wrong**, chat's score for the session, and the top 3 chatters by right answers (setting **Show the top 3 chatters**).
- **Your answer is the one that counts.** With **Chat decides** (off by default), if the time runs out and you did not answer, chat's top vote is sent as your answer. Without a time limit, chat has **Seconds chat has to vote** (20 by default).
- Typed, ordering and matching questions have no chat vote.
- If the panel says **Channel not found**, check the channel name: Twitch sends no error for a name that does not exist, so the app waits about 10 seconds for Twitch to confirm the channel, then says so and tries again once a minute.

The app only **reads** public chat, anonymously; it never posts and needs no Twitch login. Votes and scores are forgotten when the app closes ([PRIVACY.md](PRIVACY.md)).

## Boss breather

Stuck on a boss? After **3 deaths to the same boss**, the companion says _"Catch your breath"_ and asks **3 quick questions** in a row. Get most of them right and your **next try at that boss starts with a 10-second shield**. Beating the boss resets the count. Press **Later** on a question to end the break early (you keep the shield only if most answers so far were right).

Settings (window → _When to ask_, or Options → Mods → Game Learning in Hollow Knight): `bossBreatherDeaths` (0 turns it off), `bossBreatherQuestions`, `bossBreatherShieldSeconds` (0 = the break without a shield). With _rewards in the game_ off there is no shield. Hollow Knight counts as a boss any enemy with 200+ health, the same rule as _before a boss_.

## Settings

Tray icon → **Settings…** opens a settings window (it is generated from the settings schema, so new settings appear there automatically). Saving applies the changes at once, while you play; only the content pack, the language, where questions appear and the readable font restart the app. Advanced: the same values live in `%APPDATA%\game-learning\settings.json`.

**Parent lock:** in the settings window, **Lock with a PIN** (4 to 8 digits). Then the settings, templates, players, content pack and phones can only be changed after entering the PIN. It is a soft lock: someone who can edit files on the PC can still change `settings.json` by hand.

**Players (profiles):** tray icon → **Player** switches between people sharing the PC; each has their own settings and progress. Add or rename players in the settings window.

The easiest way is a **template** for your goal (in the settings window, or tray icon → **Template**), then change any single setting. Values written in the file win over the template.

| Template (`preset`)              | For                                                                     |
| -------------------------------- | ----------------------------------------------------------------------- |
| `gentle`: Learn while having fun | The default: questions after deaths and at benches, facts while loading |
| `student`: Serious study         | + warm-up, a short lesson at benches, new areas, every 10 minutes       |
| `exam`: Exam prep                | + before bosses, every 5 minutes, a 5-question warm-up                  |
| `language`: Language practice    | Frequent short questions with voice, words while loading                |
| `child`: Child (calm)            | Fewer questions, bigger rewards, bigger text, no timer                  |
| `challenge`                      | Before bosses and in new areas, smaller rewards                         |
| `hardcore`                       | Everything on, no wait between questions                                |

**Your own templates:** save your settings as a template in the settings window, export it as a file, and import one someone shared (a teacher with a class).

More settings (time limits, penalties, typed answers) will join the presets as they are built ([ADR 0008](adr/0008-everything-configurable.md)).

| Setting                  | Default                    | What it does                                                                                                                                                                                                                                           |
| ------------------------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `preset`                 | `gentle`                   | A bundle of the values below: `gentle`, `student`, `challenge` or `hardcore`                                                                                                                                                                           |
| `cooldownSeconds`        | `30`                       | Minimum seconds between two questions after deaths                                                                                                                                                                                                     |
| `askOnDeath`             | `true`                     | Ask after a death                                                                                                                                                                                                                                      |
| `askAtBench`             | `true`                     | Ask when resting at a bench (at most once a minute)                                                                                                                                                                                                    |
| `askOnNewArea`           | `false`                    | Ask on entering a new region of the game                                                                                                                                                                                                               |
| `askBeforeBoss`          | `false`                    | Ask just before a boss fight (Hollow Knight: an enemy with 200+ health)                                                                                                                                                                                |
| `waitForCalm`            | `true`                     | Questions from the clock and new areas wait for a calm moment (not just hit, no boss, no enemy close, on the ground). Hollow Knight only for now; deaths, benches and "before a boss" stay immediate                                                   |
| `calmMaxWaitSeconds`     | `60`                       | The longest a question waits for a calm moment                                                                                                                                                                                                         |
| `calmFallback`           | `drop`                     | No calm moment in time: `drop` the question (never interrupt) or `ask` it anyway                                                                                                                                                                       |
| `calmAfterHitSeconds`    | `4`                        | Seconds without taking damage before you count as calm again                                                                                                                                                                                           |
| `maxQuestionsPerHour`    | `20`                       | At most this many questions in any hour, from all moments together (`0` = no limit). The warm-up and study breaks are not counted. Presets: Student and Language 30, Exam 40, Child 12, Hardcore no limit                                              |
| `backOffOnSkip`          | `true`                     | Press "Later" 3 times in 10 minutes and questions come half as often for 15 minutes; the companion says "I'll give you some space"                                                                                                                     |
| `askEveryMinutes`        | `0`                        | Ask every N minutes of play; `0` = never                                                                                                                                                                                                               |
| `currencyReward`         | `50`                       | Geo (in-game money) for a right answer                                                                                                                                                                                                                 |
| `knowledgeBonus`         | `false`                    | Geo grows with your answer streak (up to x2) and with what you know long-term (up to x2 more). On in Challenge                                                                                                                                         |
| `streakBonus`            | `true`                     | Every 3rd right answer in a row (3rd, 6th, 9th…) gives double the in-game reward; the question already shows the bigger amount. A wrong answer starts the count again                                                                                  |
| `rewardsInGame`          | `true`                     | `false` keeps rewards in the companion (XP only)                                                                                                                                                                                                       |
| `voice`                  | `true`                     | Read questions aloud when the pack has audio (`pnpm pipeline audio`)                                                                                                                                                                                   |
| `xpBadge`                | `always`                   | XP badge: `always`, `with-questions` (only while a question shows) or `never`. **Ctrl+Shift+H** hides or shows it any time                                                                                                                             |
| `textScale`              | `1`                        | Text size in every window of the app and on the in-game question card (`1.5` = 50% bigger)                                                                                                                                                             |
| `highContrast`           | `false`                    | Solid black cards, white text, a bright highlight (app and game)                                                                                                                                                                                       |
| `readableFont`           | `false`                    | Easy-to-read font (Atkinson Hyperlegible) for Latin letters; Arabic keeps Noto Sans Arabic                                                                                                                                                             |
| `sounds`, `soundVolume`  | `true`, `0.6`              | Short sounds for right and wrong answers and rewards (made by the app, no sound files)                                                                                                                                                                 |
| `autoUpdate`             | `true`                     | Download new versions from GitHub in the background; they install when the app closes                                                                                                                                                                  |
| `reduceMotion`           | `false`                    | No sliding or fading cards                                                                                                                                                                                                                             |
| `feedbackSeconds`        | `8`                        | How long the answer stays on screen after answering                                                                                                                                                                                                    |
| `questionScreen`         | `game`                     | Where questions appear: `game` (drawn by the game's mod: full screen and controller) or `overlay` (the app's window)                                                                                                                                   |
| `studyBreakEveryMinutes` | `0`                        | Study break: pause play every N minutes of play (`0` = never). Serious study and Exam prep use 25                                                                                                                                                      |
| `studyBreakUnlock`       | `right-answers`            | What ends the break: `right-answers`, `questions` or `minutes`                                                                                                                                                                                         |
| `studyBreakAmount`       | `5`                        | How many of them                                                                                                                                                                                                                                       |
| `studyBreakSkippable`    | `true`                     | Whether the player may end the break early (`false` for a parent-set break)                                                                                                                                                                            |
| `npcFacts`               | `sometimes`                | Talking to a character sometimes shows a fact next to the conversation: `off`, `sometimes`, `often`                                                                                                                                                    |
| `answerSeconds`          | `0`                        | Seconds to answer, with a countdown (`0` = no limit); running out counts as wrong. Exam prep 30, Hardcore 20                                                                                                                                           |
| `hints`                  | `0`                        | Hints per question (0–3): grey out a wrong choice, a first letter or first item, then the lesson part. A right answer after a hint earns half. Serious study 1, Language and Child 2                                                                   |
| `whyChance`              | `25`                       | "Why is that?" after a right answer: the chance in percent (`0` = never). Never twice in a row, in a study break, or after a hint. Serious study 40                                                                                                    |
| `whyBonus`               | `50`                       | Extra reward for picking the right reason, in percent of the question's reward                                                                                                                                                                         |
| `games`                  | —                          | Settings for one game only, e.g. `{ "hollow-knight": { "hints": 2 } }`. Easiest in the settings window: **Settings for → Hollow Knight**. With its own `preset`, the game starts from that template                                                    |
| `dailyGoal`              | `10`                       | Questions per day; the badge shows today's progress, My progress shows the streak and a calendar (`0` = no goal)                                                                                                                                       |
| `warmUpQuestions`        | `0`                        | Review questions in a row when the game starts                                                                                                                                                                                                         |
| `lessonAtBench`          | `false`                    | At a bench, a short lesson section before the question                                                                                                                                                                                                 |
| `factsOnLoading`         | `true`                     | A fact from your material while the game loads (games that support it)                                                                                                                                                                                 |
| `companion`              | `true`                     | The companion character: a small friend who reacts to your answers ([COMPANION.md](COMPANION.md))                                                                                                                                                      |
| `companionInGame`        | `true`                     | Games that can draw the companion (Hollow Knight) show it next to your character, in full screen too; the app's window then hides its own. `false`: the app's window shows it (borderless mode only)                                                   |
| `companionPlace`         | `follow`                   | Where a game that draws the companion (Hollow Knight) puts it: `follow` (behind your character), `corner` (small, bottom-left of the screen) or `hidden` (no companion at all; the app's window does not show its own either). Also in the game's menu |
| `companionPowers`        | `true`                     | The companion's powers for a right answer, in games that support them (Hollow Knight: soul, a shield and Lifeblood). Off: Geo only                                                                                                                     |
| `rewardOnDeath`          | `respawn`                  | Reward after a death: `respawn` (back on your feet with full soul, and half the Geo; given when the Knight is back) or `standard` (like any question)                                                                                                  |
| `rewardBeforeBoss`       | `shield`                   | Reward before a boss: `shield` (an 8-second shield for the start of the fight, a spell of soul and half the Geo) or `standard`                                                                                                                         |
| `rewardAtBench`          | `calm`                     | Reward at a bench: `calm` (XP and half the Geo; resting already heals) or `standard`                                                                                                                                                                   |
| `rewardStreakLifeblood`  | `5`                        | Every N right answers in a row add a blue Lifeblood mask (`0` = never). Lifeblood goes away at the next bench, as in the game                                                                                                                          |
| `lifebloodMasks`         | `1`                        | Lifeblood masks per streak (1 to 3)                                                                                                                                                                                                                    |
| `uiLanguage`             | `auto`                     | Language of the app's windows: `auto` (the pack's language), `ar` or `en`. Easiest: **Language** at the top of the main window                                                                                                                         |
| `voiceAnswers`           | `false`                    | Answer by voice (multiple choice, true/false, typed). Speech is recognised on this PC; the first use downloads the speech model once. See [Voice answers](#voice-answers)                                                                              |
| `voiceModel`             | `base`                     | Speech model: `tiny` (about 40 MB, fastest), `base` (about 80 MB) or `small` (about 250 MB, best for Arabic, about 4 times slower)                                                                                                                     |
| `voiceHotkey`            | `CommandOrControl+Shift+V` | Hotkey to answer by voice; it is only taken while a question waits, so it does not block other programs. Empty = no hotkey (the mic button still works)                                                                                                |
| `askHotkey`              | `CommandOrControl+Shift+A` | Opens **Ask the companion** on the game screen (the main window always has the box). Empty = no hotkey                                                                                                                                                 |
| `askOwnAi`               | `false`                    | Offer **Ask your own AI** after an answer: copies a prompt with your question and the passages found. No key; the app sends nothing                                                                                                                    |
| `packDir`                | (none)                     | Folder of the content pack to study                                                                                                                                                                                                                    |

The pack can also be chosen with `--pack=<folder>` or the `GL_PACK` variable. If a value has a mistake, the app tells you in its log and uses the default for that value only.
