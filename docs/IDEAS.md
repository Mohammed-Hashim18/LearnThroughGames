# Ideas and how we judged them

Every idea gets a score before it gets a version. This keeps V1 small and lets anyone see why an idea is where it is.

- **Value:** how much it helps learning or fun (1 low – 5 high)
- **Effort:** how much work (1 small – 5 huge)
- **Risk:** what could go wrong (technical, privacy, frustration)
- **Verdict:** V1, V2, V3, or ✗ (not planned)

Have a new idea? Open an issue with the **Idea** template. We add it here after a discussion.

## Learning

| Idea                                              | Value | Effort | Risk          | Verdict        | Why                                                                                             |
| ------------------------------------------------- | ----- | ------ | ------------- | -------------- | ----------------------------------------------------------------------------------------------- |
| Questions after death                             | 5     | 1      | Low           | **V1 ✅ done** | The natural pause in Hollow Knight; proven in the brief.                                        |
| Spaced repetition (FSRS)                          | 5     | 1      | Low           | **V1 ✅ done** | Proven algorithm from Anki; makes questions come back at the right time.                        |
| "Learn more" after a wrong answer                 | 5     | 2      | Low           | **V1**         | The data already links questions → facts → lesson sections. Turns a mistake into a mini-lesson. |
| Questions read aloud, audio made ahead of time    | 4     | 2      | Low           | **V1**         | Helps young readers; pre-made audio means no internet and no cost during play.                  |
| Notes (text/Markdown) as a source                 | 5     | 2      | Low           | **V1**         | The V1 finish line says "your own notes"; much simpler than PDFs.                               |
| Progress report (learned / weak facts)            | 4     | 2      | Low           | **V1**         | Needed to judge whether V1 works.                                                               |
| Bench rest review question                        | 3     | 1      | Low           | **V1**         | Calm moment, the mod already reports it.                                                        |
| More question types (ordering, matching, picture) | 4     | 3      | Low           | **V2**         | Valuable, but multiple choice and true/false are enough to test the loop.                       |
| Review screen to approve AI-made questions        | 4     | 3      | Low           | **V2**         | Important before strangers use AI packs; in V1 the maintainer reviews by hand.                  |
| Voice answers (speech recognition on the PC)      | 4     | 4      | Privacy       | **V2**         | Child audio must not go to a cloud service; local models need strong PCs.                       |
| AI tutor conversation                             | 4     | 4      | Privacy, cost | **V3**         | A child typing to an online AI needs consent and moderation.                                    |
| Adaptive difficulty from mastery                  | 4     | 3      | Low           | **V2**         | FSRS covers timing; difficulty can follow once we have data.                                    |

## Game experience

| Idea                                             | Value | Effort | Risk              | Verdict                        | Why                                                                  |
| ------------------------------------------------ | ----- | ------ | ----------------- | ------------------------------ | -------------------------------------------------------------------- |
| Overlay on top of the game                       | 5     | 2      | Fullscreen limits | **V1 ✅ done**                 | Works for any game; needs borderless mode.                           |
| Rewards only after the game confirms             | 5     | 1      | Low               | **V1 ✅ done**                 | Honest: we never claim a buff that did not happen.                   |
| Streak bonus (more Geo for 3 right in a row)     | 3     | 1      | Low               | **V1**                         | Cheap motivation.                                                    |
| Sounds and small animations                      | 3     | 1      | Low               | **V1**                         | Feedback should feel like part of a game.                            |
| Settings without code (cooldown, Geo, text size) | 4     | 2      | Low               | **V1**                         | Play-testers must tune it themselves.                                |
| Questions drawn inside the game by the mod       | 5     | 4      | Medium            | **V2**                         | Solves fullscreen and controller input; game-specific work.          |
| Phone as an answer pad                           | 4     | 3      | Low               | **V2**                         | Also solves fullscreen; the protocol already supports extra screens. |
| Boss-prep questions                              | 4     | 3      | Medium            | **V2**                         | Needs reliable boss detection (scene names first).                   |
| Themes per game                                  | 3     | 2      | Low               | **V2**                         | The user asked for custom UI per game; after the loop is proven.     |
| Penalties for wrong answers                      | 2     | 1      | Frustration       | **V2, opt-in, off by default** | The brief warns against punishing learners.                          |
| Second chance: revive after a right answer       | 4     | 4      | High              | **✗ for now**                  | Undoing death safely in Hollow Knight is hard and could break saves. |

## Social

| Idea                                                           | Value | Effort | Risk                  | Verdict                                                                 | Why                                                                                                    |
| -------------------------------------------------------------- | ----- | ------ | --------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Study raid (shared health and questions)                       | 5     | 5      | High                  | **V3**                                                                  | Needs networking between players' hubs; exciting, but only after single-player works.                  |
| Archipelago "learning link" / learning-locked checks           | 4     | 4      | Medium                | **V3**                                                                  | Great fit (the maintainer uses Archipelago), but heavy setup for players.                              |
| Leaderboards                                                   | 3     | 4      | Server, fairness      | **V3**                                                                  | Needs a server; must reward improvement, not only speed.                                               |
| Study race: answer right to boost yourself or sabotage a rival | 5     | 4      | Frustration, cheating | **✅ first version** (branch `feature/study-race`; raids still V3, #38) | Strong motivation, and the effect system already exists. Needs networking between hubs. Details below. |

### Study race (race and sabotage)

> ✅ **First version built** (branch `feature/study-race`, see [STUDY-RACE.md](STUDY-RACE.md)): LAN, VPN and online rooms, 4 boosts, 3 sabotages, answer to defend, catch-up, Hollow Knight and the simulator. The rest of this section stays as ideas.

Two or more players play the same game at the same time and race to the same goal, for example beating a boss or reaching an area. Questions appear as usual (on death, and at intervals). A right answer gives a **power card**. The player uses it to speed themselves up (**boost**) or to slow a rival down (**sabotage**).

**Examples in Hollow Knight**

| Boosts (for me)                        | Sabotage (for a rival, short and visible)      |
| -------------------------------------- | ---------------------------------------------- |
| Geo, a health mask, full soul          | 10 seconds of darkness around the Knight       |
| Short speed boost                      | Soul drained                                   |
| A shield that blocks the next sabotage | Geo taken (moved to me: "steal")               |
| Skip the next death cooldown           | Controls feel heavy (slower) for a few seconds |

**More ideas to add to it**

| Idea                                                                                                    | Why                                                                                                         |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **Answer to defend:** when you are sabotaged, you get a question; a right answer cancels the sabotage   | Sabotage then makes the target learn too, and nobody feels helpless.                                        |
| **Each player gets their own questions** (own pack, own FSRS level)                                     | A 4th grader can race an older friend fairly: each answers at their own level, so learning is the handicap. |
| **Buzzer round:** sometimes everyone gets the same question; the first right answer wins a big card     | Quiz-show excitement; good for friends studying the same subject.                                           |
| **Combo:** 3 right answers in a row upgrade the next card                                               | Rewards focus, not guessing (works with the V1 streak bonus).                                               |
| **Catch-up:** the player behind gets stronger cards                                                     | Keeps the race close until the end, like Mario Kart items.                                                  |
| **Teams (2 vs 2):** teammates share cards; one can play while the other only answers                    | Lets a parent or sibling join without playing the game.                                                     |
| **Ghost race:** race a friend's recorded run (their time and answers) instead of racing live            | Works with weak or no internet: no need to be online at the same time.                                      |
| **Cross-game race:** each player plays a different game; progress is measured as a percentage of a goal | The protocol is game-neutral, so one friend can play Hollow Knight while another plays Minecraft.           |
| **End-of-race summary:** who won, plus the facts each player learned or missed                          | The learning stays visible after the fun.                                                                   |

**Rules so it stays fun and fair**

- Sabotage is short (5–15 seconds), shown on screen, and never kills directly or touches save files.
- Wrong answers give nothing; they never hurt the player (the brief warns against punishing learners).
- A short cooldown between cards, and a limit on how often one player can be targeted.
- Answers are checked by the player's own hub; among friends that is trusted enough. Public races would need a server.
- Every rule above is a setting (sabotage length, cooldown, targeting limit, whether wrong answers cost anything). These are the gentle defaults; a _Hardcore_ room can turn them up. A parent can lock them for a child (see [ADR 0008](adr/0008-everything-configurable.md)).

**How it fits the design:** the hub already sends effects and waits for the game to confirm them (`effect` / `effect.result`). A race adds a small relay between hubs (LAN first, then online), and lets an effect target another player. Each game integration declares which sabotage effects it supports. A good first version: 2 players on the same LAN, Hollow Knight only, 3 boosts and 3 sabotages, plus "answer to defend".

### What we can borrow from Archipelago

[Archipelago](https://archipelago.gg) links many games into one "multiworld": items found in one player's game unlock progress in another player's game. Hollow Knight already supports it. Many of its ideas map well to learning:

| Archipelago idea                                                        | Learning version                                                                                                                           |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Checks** (locations that send an item to someone)                     | **Knowledge checks:** mastering a fact sends an item to a friend. My learning helps my friend's game, so friends push each other to study. |
| **Logic and spheres** (an area opens only after you have certain items) | **The curriculum is the logic:** unit 2 questions open after unit 1 is mastered; a game area opens after a lesson.                         |
| **Death Link** (one player dies, everyone dies)                         | **Question Link:** one player dies, everyone gets a question. Softer version: one player misses a question, everyone sees the fact.        |
| **Traps** (filler items like an ice trap)                               | The sabotage cards of the study race; a **trap link** sends them across games.                                                             |
| **Hints** (spend hint points to learn where your item is)               | Right answers earn hint points. And for learners: a "hint" on a hard question shows the lesson section instead of the answer.              |
| **BK mode** (stuck, waiting for a friend to send your item)             | **Waiting becomes study time:** while you are stuck, questions can earn the item sooner or a hint.                                         |
| **Energy Link / shared pools**                                          | A shared team XP or Geo pool that everyone fills by answering.                                                                             |
| **Async multiworlds** (play over days, at different times)              | A week-long class or family "multiworld"; works with weak internet.                                                                        |
| **Per-player options (YAML)**                                           | Per-player pack, grade and difficulty in one shared game.                                                                                  |
| **Trackers** (a map of what is found and what is left)                  | The progress report as a tracker: facts mastered, weak, and not seen yet.                                                                  |
| **APWorlds** (each game added by the community as a plugin)             | Same model as our game integrations and content packs.                                                                                     |

**Decision: Archipelago will be one way to connect players (V3).** Our own LAN relay stays possible, but we reuse Archipelago's server and ideas where they fit.

**Biggest practical win: reuse Archipelago's server instead of building our own network.** Its protocol already passes messages between players (Death Link works this way, with a "bounce" message to clients that share a tag). The study race, raids and Question Link could run over an Archipelago room. We would not have to build our own relay, and players who already use Archipelago would already have the setup. Two ways to plug in:

1. **Hub as an Archipelago client:** our hub joins a room and sends and receives learning messages (races, links, traps) next to any game.
2. **A "Learning" APWorld:** a game whose locations are questions. Add it to a multiworld, and a friend's Hollow Knight items are locked behind the learner's answers.

To check first: whether the bounce messages are enough for races, how heavy the setup is for a new player, and whether Archipelago's server can run on the LAN with no internet.

## Audiences and configuration

Game Learning is for anyone who plays games: children with their school books, adults learning a language, students preparing for exams, and players who want a real challenge. So everything is configurable, with gentle defaults ([ADR 0008](adr/0008-everything-configurable.md)).

| Idea                                                                                                | Value | Effort | Risk        | Verdict                       | Why                                                           |
| --------------------------------------------------------------------------------------------------- | ----- | ------ | ----------- | ----------------------------- | ------------------------------------------------------------- |
| Basic settings file (cooldown, Geo, voice, XP badge, text size)                                     | 4     | 1      | Low         | **V1 ✅ done**                | Play-testers tune it themselves.                              |
| A bad setting falls back alone (not the whole file)                                                 | 3     | 1      | Low         | **V1 ✅ done**                | One typo should not reset everything.                         |
| Presets: _Gentle_, _Student_, _Challenge_, _Hardcore_                                               | 5     | 2      | Low         | **V2 ✅ done**                | One click for most people; single knobs stay for power users. |
| Profiles: several players on one PC, each with own settings and progress                            | 5     | 3      | Low         | **V2 ✅ done**                | Brothers, parents and children often share one PC.            |
| Settings screen generated from the schema                                                           | 4     | 3      | Low         | **V2 ✅ done**                | Nobody should edit JSON; new settings appear automatically.   |
| Difficulty knobs: answer time limit, number of choices, typed answers, hints on/off, question level | 5     | 3      | Low         | **V2**                        | The same pack can be easy for a child and hard for an adult.  |
| Penalties as settings: lose Geo, lose soul, stronger enemies after a wrong answer                   | 3     | 2      | Frustration | **V2, off by default**        | Some players want stakes; never the default.                  |
| Per-game overrides (rewards and triggers per game)                                                  | 3     | 2      | Low         | **V2** (with the second game) | Geo makes sense in Hollow Knight only.                        |
| Locked settings with a PIN (parent or teacher)                                                      | 4     | 2      | Low         | **V2** (with the parent view) | Open for adults, safe for children.                           |
| Room rules in multiplayer (the host's settings win)                                                 | 4     | 2      | Fairness    | **V3** (with races and raids) | Everyone races under the same rules.                          |

## More ideas

| Idea                                                                                                | Value | Effort | Risk               | Verdict        | Why                                                                                         |
| --------------------------------------------------------------------------------------------------- | ----- | ------ | ------------------ | -------------- | ------------------------------------------------------------------------------------------- |
| **Import Anki decks** (`.apkg`) and CSV / Quizlet lists as content packs                            | 5     | 3      | Low                | **V2 ✅ done** | Millions of ready-made decks (languages, medicine, exams); reuse instead of making content. |
| **More triggers:** every N minutes, on entering a new area, at a boss, at loading screens, on pause | 5     | 2      | Low                | **V2**         | Deaths are rare for good players; adults want a steady pace. All are settings.              |
| **Confidence bet:** before answering, bet Geo on how sure you are                                   | 4     | 2      | Low                | **V2**         | Rating confidence is a proven study technique, and betting fits games.                      |
| **Typed and spoken answers** with fuzzy matching (no choices to guess from)                         | 5     | 3      | Low                | **V2**         | Recalling an answer teaches more than recognizing it; essential for languages.              |
| **Earn play time:** answering earns minutes; a daily review goal before the game unlocks            | 4     | 3      | Annoyance          | **V2**         | For parents, and for adults who want self-discipline. Off by default.                       |
| **Achievements and statistics:** streaks, facts mastered, best subject                              | 3     | 2      | Low                | **V2**         | Long-term motivation outside the game.                                                      |
| **Export progress to Anki** / sync with an Anki profile                                             | 3     | 3      | Low                | **V3**         | Learners keep their progress if they stop playing.                                          |
| **Streamer mode:** Twitch or YouTube chat answers questions or votes on sabotage                    | 4     | 3      | Moderation         | **V3**         | Turns study into a show; viewers learn too; free promotion for the project.                 |
| **Community pack library** (browse, download and rate packs)                                        | 5     | 4      | Copyright, quality | **V3**         | Grows content without us; needs review and license checks.                                  |
| **Accessibility:** dyslexia-friendly font, high contrast, speech speed, bigger click areas          | 4     | 2      | Low                | **V2**         | Many learners need it; each is a setting.                                                   |
| **Explain it back:** after mastering a fact, explain it in your own words and AI checks it          | 4     | 4      | Privacy, cost      | **V3**         | The strongest way to learn (teaching); needs AI during play, so with the AI tutor.          |

## Study time, templates and learning without interrupting

| Idea                                                                                                                                                                                                                                                                                 | Value | Effort | Risk      | Verdict                         | Why                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- | ------ | --------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Study break:** the app pauses the game for a study session, and the game opens again when you finish: after N questions, N right answers, a lesson read, or a time. Every part is a setting (how often, how long, what unlocks, skip allowed or not, locked by a PIN for children) | 5     | 3      | Annoyance | **V2**                          | Turns "play first, study later" into a rhythm. The mod can already pause Hollow Knight; for other games the app covers the screen. Off by default. |
| **Pomodoro mode:** e.g. 25 minutes of play, 5 minutes of study, repeat                                                                                                                                                                                                               | 4     | 1      | Low       | **V2** (a study-break template) | A well-known focus method, built from the study break and the timer trigger.                                                                       |
| **Warm-up:** 3 quick review questions when the app starts, before the first game event                                                                                                                                                                                               | 4     | 1      | Low       | **V2**                          | Spaced repetition works best with a little review every day.                                                                                       |
| **Settings templates by goal:** "Serious study", "Learn while having fun", "Exam prep", "Language practice", "Child (parent locked)". Pick one, then change any single setting                                                                                                       | 5     | 2      | Low       | **V2**                          | Extends today's presets: people think in goals, not in cooldown seconds.                                                                           |
| **Your own templates:** save your settings as a named template; export and import it as a file; teachers share one with a class                                                                                                                                                      | 4     | 2      | Low       | **V2**                          | Same settings layers ([ADR 0008](adr/0008-everything-configurable.md)); a template is just a saved layer.                                          |
| **Community templates** (with the pack library)                                                                                                                                                                                                                                      | 3     | 3      | Quality   | **V3**                          | Good templates spread without us.                                                                                                                  |
| **Loading screens teach:** while the game loads or changes room, show a short fact, a key word or a flashcard from your material (read aloud if there is audio)                                                                                                                      | 5     | 2      | Low       | **V2**                          | Learning without stopping play: the waiting time is free. The mod can draw it like the question card.                                              |
| **NPCs teach:** talking to a character sometimes shows a fact from your lessons next to the conversation (built this way: the game's dialogue font has no Arabic letters, so replacing the NPC's own words would not work for Arabic)                                                | 5     | 3      | Immersion | **V2** (Hollow Knight first)    | The Modding API can change any in-game text (`LanguageGetHook`); learning becomes part of the world. A setting, with a "how often" knob.           |
| **Bench lesson:** at a bench, optionally read a short lesson section (the same "learn more" text) before the review question                                                                                                                                                         | 4     | 1      | Low       | **V2**                          | Benches are calm; teaching before testing beats testing alone.                                                                                     |
| **Knowledge discounts:** shop prices drop or Geo rewards grow with your mastery or streak                                                                                                                                                                                            | 3     | 2      | Balance   | **V2, off by default**          | Makes long-term learning visible in the game, not only per question.                                                                               |
| **Daily goal and streak calendar** (in the progress window and on the phone)                                                                                                                                                                                                         | 4     | 2      | Low       | **V2**                          | A small, visible habit; works with the warm-up.                                                                                                    |
| **Weekly summary** for the player or a parent: what was learned, what is weak, time played                                                                                                                                                                                           | 4     | 2      | Privacy   | **V2** (with the parent view)   | Stays on the PC or the paired phone; nothing goes online.                                                                                          |

## Platform

| Idea                                      | Value | Effort | Risk     | Verdict        | Why                                               |
| ----------------------------------------- | ----- | ------ | -------- | -------------- | ------------------------------------------------- |
| Game protocol any language can speak      | 5     | 2      | Low      | **V1 ✅ done** | The base of community integrations.               |
| Simulator (fake game)                     | 5     | 1      | Low      | **V1 ✅ done** | Contributors do not need to own a game.           |
| Windows installer                         | 5     | 3      | Low      | **V1 ✅ done** | Friends will not install pnpm.                    |
| Protocol conformance kit                  | 4     | 2      | Low      | **V2**         | Lets integration authors check their work alone.  |
| Second game: Terraria ✅ (branch)         | 5     | 4      | Medium   | **V2**         | Proves the design is not Hollow Knight-only.      |
| Plugins from outside the repo             | 3     | 3      | Security | **V2**         | Only after the interfaces settle.                 |
| Game–subject mapping knowledge base       | 4     | 5      | Low      | **V3**         | Needs many games and many contributors first.     |
| Screen recognition for games without mods | 3     | 5      | High     | **V3**         | Fragile; mods are more reliable where they exist. |
| macOS / Linux                             | 3     | 3      | Low      | **V3**         | Most target games and players are on Windows.     |

## Other devices (consoles and phones)

Consoles (PlayStation, Xbox, Switch) do not allow mods or overlays from outside, and iOS does not let one app draw over another. So "learning inside the game" there needs a different route.

| Idea                                                                                   | Value | Effort | Risk         | Verdict                              | Why                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------- | ----- | ------ | ------------ | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phone companion with an "I died" button or a timer (works next to any console or game) | 4     | 2      | Low          | **V2** (with the phone answer pad)   | No game events, but it works for every device today; the hub already supports extra screens.                                                                                                        |
| Minecraft Bedrock through a dedicated server on the PC                                 | 5     | 4      | Medium       | **V2 candidate** for the second game | Console and phone players join a Bedrock server running on the PC; a behavior pack talks to the hub and shows questions as in-game forms. Real game events on Xbox, PlayStation, Switch and phones. |
| Android overlay app (draws over any game)                                              | 3     | 4      | Store policy | **V3**                               | Android allows overlays, but there are no game events, and detecting deaths from the screen is fragile.                                                                                             |
| iOS overlay                                                                            | 2     | 5      | Not allowed  | **✗**                                | iOS does not allow drawing over other apps; only the phone companion works there.                                                                                                                   |
| Steam Deck                                                                             | 3     | 2      | Low          | **V3** (with Linux)                  | It is a Linux PC, so it comes with the Linux port.                                                                                                                                                  |

## The companion character

A small, cute, round character with its own identity: the face of the app. It has one general look, and a costume for each game that keeps the general shape. For example, in Hollow Knight it gets horns and the game's ink-and-white 2D style. Our own art, only inspired by the game: we never copy the game's sprites.

| Idea                              | What it does                                                                                                                                                                                              | How hard                                                | When                    |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ----------------------- |
| **Character + per-game costume**  | Idle, happy, sad and talking animations; a Hollow Knight costume                                                                                                                                          | Code medium; the art is the real work                   | Hackathon demo          |
| **Entrance and transformation**   | When a save loads (`play.started`), it drops in from the top in its normal look, falls into the dark, and comes back in the game's style                                                                  | Medium (one animation plus the trigger we already have) | Hackathon demo          |
| **It presents the questions**     | A speech bubble from the character instead of a plain card; it reacts to right and wrong answers                                                                                                          | Easy to medium                                          | Early                   |
| **Feels alive without online AI** | The content pipeline writes (and records) short lines for each lesson and event ahead of time: greetings, comfort after a death, praise for a streak, "did you know". Private, offline, safe for children | Medium                                                  | Early (best value)      |
| **Help in the game**              | A right answer: heal (already built), refill soul, a short shield or damage buff                                                                                                                          | Easy (heal, soul) to medium (buffs)                     | Early                   |
| **The companion as a charm**      | In Hollow Knight, the companion is a charm you equip (it costs a notch): equipped, its powers (soul, shield, later more) work; unequipped, it is only a friend                                            | Medium (charm hooks; our own charm art)                 | Later                   |
| **Fights with you**               | After a streak it flies next to the Knight and hits enemies (reuse the game's own Grimmchild behaviour with our costume)                                                                                  | Hard                                                    | Hackathon "wow" / V2    |
| **Sabotage on wrong answers**     | Opt-in only (Challenge or Hardcore templates): fog, a weaker hit, an extra enemy                                                                                                                          | Medium                                                  | V2                      |
| **Grows with you**                | Levels up and unlocks costumes with mastery; each subject unlocks an outfit                                                                                                                               | Easy to medium                                          | Early                   |
| **Teach the companion**           | It gets confused, and the child explains (picks the right explanation): learning by teaching                                                                                                              | Medium                                                  | V2                      |
| **Sibling helper**                | A brother on the phone answers questions to power the companion that helps the player                                                                                                                     | Medium (the phone pad exists)                           | V2                      |
| **Lives between sessions**        | On the phone: a daily greeting, a reminder, a review question                                                                                                                                             | Medium                                                  | V3                      |
| **Live AI conversation**          | Talk to it by voice: it teaches, asks, and answers questions about your book                                                                                                                              | Hard; privacy and child safety are the hard part        | V3 (#41), parent opt-in |
| **Same friend in every game**     | One identity and one progress across games; only the costume changes                                                                                                                                      | Comes with a second game (#31)                          | V2-V3                   |

## The talking tutor (long-term study)

A companion you talk with, not just answer: it teaches a lesson out loud, you ask "why?", it explains, quizzes you and adapts. This is the far step after voice answers (V3, #41). The rule for every part is that **the player chooses, and is told plainly what happens**.

| Part                        | Local (default)                                                  | Online (opt-in, explained before it is turned on)                                                                                                                                                                                                        |
| --------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hearing you (speech → text) | Whisper on the PC (what voice answers use now)                   | A fast cloud service (e.g. Groq Whisper): faster and better Arabic, but your voice leaves the PC                                                                                                                                                         |
| Thinking (the tutor)        | A small open model on the PC (needs a strong PC; weaker answers) | A hosted open model (Llama, Mistral, Qwen on Groq or similar) or Gemini: much better answers, needs internet                                                                                                                                             |
| Talking back (text → voice) | Windows voices, or pre-made audio from the pack                  | Cloud voices (Gemini, Sawtak for Arabic)                                                                                                                                                                                                                 |
| Who pays and holds the key  | Nobody                                                           | (a) The player's own key (free tiers exist), or (b) a small server we host, e.g. a Cloudflare Worker that holds one key, limits each player and filters content. (b) only if we decide to host it: it costs us money at scale and needs abuse protection |

**What the opt-in screen must say:** what is sent (your voice, your questions, the lesson text), to which company, that it needs internet, that a parent must agree for a child, and how to turn it back off. Local stays the default.

**Design notes:**

- The tutor only talks about the pack's facts and lessons (grounded answers, no open chat), which keeps it accurate and safe for children.
- It must not stop the game for long: short turns, push to talk, and the game loop and the AI each run on their own thread or process (already true for voice answers).
- Latency target: under 1.5 s from the end of your sentence to the start of its reply. Streaming text and streaming voice are needed online; locally, smaller models.
- First step when we start: a "Fast online voice (Groq)" choice for voice answers with the player's own key, as the first test of the opt-in screen.

## Ideas from the prototype week (27 Nov)

Value 1-5, effort 1-5. ⭐ = being built now (on its own branch, not in the prototype).

### Built into the game

| Idea                                         | What it does                                                                                                                                                                                                       | Value | Effort | When           |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- | ------ | -------------- |
| **The Shade keeps your mistake** ✅ (branch) | When you die after a wrong answer, your Shade holds that question. Beat the Shade and answer it again to win a bonus                                                                                               | 5     | 3      | Built          |
| **Areas are chapters**                       | Each unit is tied to an area (Greenpath = unit 1); entering it brings that unit's lesson, and the map lights up as you master it                                                                                   | 4     | 3      | V2             |
| **Boss breather** ✅ (branch)                | 3 deaths to the same boss: a short break of 3 quick questions, then a shield for the next try                                                                                                                      | 4     | 2      | Built          |
| **The boss's weakness**                      | At a boss door: "answer 3 and I'll tell you its weakness", then a real buff for the fight                                                                                                                          | 4     | 3      | V2             |
| **The Scholar's Charm**                      | A charm that turns learning on; more notches = harder questions and bigger rewards                                                                                                                                 | 4     | 3      | V2             |
| **The companion arrives, then changes** ⭐   | It flies in in its own look and changes into the game's style when it reaches the Knight                                                                                                                           | 3     | 2      | Built (branch) |
| **Knowledge journal**                        | Like the game's Hunter's Journal: each mastered fact fills an entry with a small drawing                                                                                                                           | 4     | 3      | V2             |
| **Knowledge map** ✅ (branch)                | A Hollow Knight-style map of what you know: lessons are areas, facts are rooms that come out of the fog as you learn them; practise one area. A first step toward "Areas are chapters" and the "Knowledge journal" | 5     | 3      | Built          |
| **Free a grub**                              | Each mastered lesson frees a grub that thanks you (the game's own collectible)                                                                                                                                     | 3     | 2      | V2             |
| **Story chapters**                           | Each mastered unit unlocks a short chapter of the companion's story                                                                                                                                                | 3     | 3      | V3             |

### Better learning

| Idea                                                                                                         | What it does                                                                                                                     | Value | Effort | When  |
| ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ----- | ------ | ----- |
| **Learning-gain check** ✅ (branch)                                                                          | The same 5 questions before and after playing; shows the gain (e.g. 2/5 → 4/5) and can export it for a report                    | 5     | 2      | Built |
| **Bet on your answer** ✅ (branch: "I'm sure", also on the Hollow Knight card; sure and wrong costs nothing) | Say "sure" or "not sure" first; sure and right doubles the reward, sure and wrong costs a little (teaches knowing what you know) | 4     | 2      | Built |
| **"Why?" after a right answer** ✅ (branch)                                                                  | Sometimes a second question asks for the reason, to move from memorising to understanding                                        | 4     | 2      | Built |
| **Three levels per question**                                                                                | The pipeline writes easy, medium and hard versions; the app picks the level from your mastery                                    | 4     | 3      | V2    |
| **Tomorrow's test** ✅ (branch: "focus lesson" in the main window)                                           | Type "tomorrow's test is on chapter 3" and today's questions come from it                                                        | 4     | 2      | Built |
| **Exam practice**                                                                                            | A timed set before an exam, with a score per lesson                                                                              | 3     | 2      | V2    |
| **Explain like a gamer**                                                                                     | The AI rewrites a lesson with examples from the game being played                                                                | 3     | 2      | V3    |

### Reach and growth

| Idea                                                                                       | What it does                                                                                          | Value | Effort | When  |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | ----- | ------ | ----- |
| **Streamer mode** ✅ (branch: Twitch chat votes, chat score, top chatters, "chat decides") | Viewers answer in the chat; a right answer from the audience helps the streamer in the game           | 5     | 3      | V2    |
| **Photo of the lesson → pack**                                                             | Photograph a book page with the phone pad; minutes later it is a pack                                 | 5     | 3      | V2    |
| **A class without a speed leaderboard**                                                    | A teacher shares a code and sees which facts the class knows, not who was fastest                     | 4     | 4      | V3    |
| **One-file packs to share** ✅ (branch)                                                    | A pack as one `.glpack` file that can be sent on WhatsApp or by e-mail and opened with a double click | 4     | 2      | Built |
| **Curriculum tags**                                                                        | Packs tagged by grade and subject (and by country curriculum) so schools find them                    | 3     | 2      | V2    |
| **Language packs**                                                                         | Vocabulary with audio and typed answers (Arabic speakers learning English and the reverse)            | 4     | 2      | V2    |
| **"Add your game in a day" kit**                                                           | Templates for Unity (BepInEx), Minecraft and Godot mods that speak the protocol                       | 4     | 3      | V2    |

### For the hackathon

| Idea                                                                      | What it does                                                                                                                  | Value | Effort | When  |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----- | ------ | ----- |
| **Judge mode** ✅ (branch)                                                | One button in the browser demo shows every moment in about 60 seconds: death, question, reward, bench lesson, fact, companion | 5     | 2      | Now   |
| **Ready packs for testers** ✅ (branch: space, the human body, geography) | Three general Arabic packs (science, geography, general knowledge)                                                            | 4     | 2      | Built |

### More ideas (27 Nov, later)

| Idea                                                                 | What it does                                                                                                                           | Value | Effort | When  |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------ | ----- |
| **The Shade keeps your mistake** ✅ (branch)                         | Built: the question missed at a death comes back when you beat your Shade (`player.recovered`)                                         | 5     | 3      | Built |
| **Learning check** ✅ (branch)                                       | Built: 5 questions before and after playing, the change, anonymous results to copy                                                     | 5     | 2      | Built |
| **Mistake notebook** ✅ (branch: in "My progress")                   | Every question you missed, in one page with its explanation; "practise these 5" sends them to the next deaths                          | 4     | 2      | Built |
| **Streak shield**                                                    | A day without play does not break the streak if you did a 2-minute review on the phone                                                 | 3     | 2      | V2    |
| **Quiet hours** ✅ (branch)                                          | Parents set hours with no questions (late at night: just play, or no game at all)                                                      | 3     | 1      | Built |
| **Homework first** ✅ (branch)                                       | Optional: the first 10 minutes of play ask a little more, then it gets lighter                                                         | 3     | 2      | Built |
| **Sibling duel**                                                     | Two players on one PC: the companion asks each in turn; the winner's companion gets a hat                                              | 3     | 3      | V3    |
| **Seasonal packs**                                                   | Ramadan, national day, summer: short themed packs that appear at the right time                                                        | 3     | 2      | V2    |
| **Ask the companion** ✅ (branch)                                    | Built: type a question (main window, overlay hotkey, after an answer); the best passage from your notes, offline; opt-in own-AI prompt | 4     | 3      | Built |
| **Picture questions**                                                | "Which of these is a mammal?" with four pictures (the pipeline can find or draw them)                                                  | 4     | 3      | V2    |
| **Voice of a parent**                                                | A parent records the praise lines ("Well done, habibi!") the companion uses                                                            | 3     | 2      | V2    |
| **Progress you can hold** ✅ (branch: certificates in "My progress") | A printable certificate per mastered unit, with the companion and the date                                                             | 3     | 1      | Built |
| **Exam countdown** ✅ (branch)                                       | "Exam in 5 days": spaced repetition plans the reviews so everything is fresh on the day                                                | 4     | 3      | Built |
| **Offline classroom**                                                | One teacher PC runs the hub; the class's PCs and phones join over the school network (no internet)                                     | 4     | 4      | V3    |
| **Accessibility: one-switch play**                                   | Answer with a single button (choices light up in turn) for players with motor difficulties                                             | 3     | 2      | V2    |
| **Research mode**                                                    | Anonymous, opt-in export of learning-check results and answer times for teachers or a university study                                 | 4     | 2      | V2    |
| **Pack quality badge**                                               | A pack shows "checked by AI", "checked by a teacher", or "community rated"                                                             | 3     | 2      | V2    |
| **Arabic dialect voice**                                             | The question voice in the learner's dialect (Gulf, Egyptian, Levantine) as an option, with Modern Standard Arabic text                 | 3     | 2      | V2    |
| Idea                                                                 | What it does                                                                                                                           | Value | Effort | When  |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------     | ----- | ------ | ----- |
| **The Shade keeps your mistake** ✅ (branch)                         | Built: the question missed at a death comes back when you beat your Shade (`player.recovered`)                                         | 5     | 3      | Built |
| **Learning check** ✅ (branch)                                       | Built: 5 questions before and after playing, the change, anonymous results to copy                                                     | 5     | 2      | Built |
| **Mistake notebook** ✅ (branch: in "My progress")                   | Every question you missed, in one page with its explanation; "practise these 5" sends them to the next deaths                          | 4     | 2      | Built |
| **Streak shield** ✅ (branch)                                        | A day without play does not break the streak if you did a 2-minute review on the phone                                                 | 3     | 2      | V2    |
| **Quiet hours** ✅ (branch)                                          | Parents set hours with no questions (late at night: just play, or no game at all)                                                      | 3     | 1      | Built |
| **Homework first** ✅ (branch)                                       | Optional: the first 10 minutes of play ask a little more, then it gets lighter                                                         | 3     | 2      | Built |
| **Sibling duel**                                                     | Two players on one PC: the companion asks each in turn; the winner's companion gets a hat                                              | 3     | 3      | V3    |
| **Seasonal packs**                                                   | Ramadan, national day, summer: short themed packs that appear at the right time                                                        | 3     | 2      | V2    |
| **Ask the companion**                                                | Press a key and type "why?" after an explanation; it answers from the lesson text (offline: the lesson section; online: opt-in AI)     | 4     | 3      | V3    |
| **Picture questions**                                                | "Which of these is a mammal?" with four pictures (the pipeline can find or draw them)                                                  | 4     | 3      | V2    |
| **Voice of a parent**                                                | A parent records the praise lines ("Well done, habibi!") the companion uses                                                            | 3     | 2      | V2    |
| **Progress you can hold** ✅ (branch: certificates in "My progress") | A printable certificate per mastered unit, with the companion and the date                                                             | 3     | 1      | Built |
| **Exam countdown** ✅ (branch)                                       | "Exam in 5 days": spaced repetition plans the reviews so everything is fresh on the day                                                | 4     | 3      | Built |
| **Offline classroom**                                                | One teacher PC runs the hub; the class's PCs and phones join over the school network (no internet)                                     | 4     | 4      | V3    |
| **Accessibility: one-switch play**                                   | Answer with a single button (choices light up in turn) for players with motor difficulties                                             | 3     | 2      | V2    |
| **Research mode**                                                    | Anonymous, opt-in export of learning-check results and answer times for teachers or a university study                                 | 4     | 2      | V2    |
| **Pack quality badge** ✅ partly (branch: "checked by a teacher")    | A pack shows "checked by AI", "checked by a teacher", or "community rated"                                                             | 3     | 2      | V2    |
| **Arabic dialect voice**                                             | The question voice in the learner's dialect (Gulf, Egyptian, Levantine) as an option, with Modern Standard Arabic text                 | 3     | 2      | V2    |

### More ideas (27 Nov, evening)

From building "I'm sure" and from fixing the three Arabic tester packs by hand.

| Idea                                           | What it does                                                                                                                                                                          | Value | Effort | When  |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------ | ----- |
| **Word check against the notes** ✅ (branch)   | A pipeline step that lists every word in the lessons and questions that is not in the notes or a common-word list; it would have caught «السنوبية» and «الممتوسط» in the tester packs | 4     | 2      | Built |
| **Teacher review page** ✅ (branch)            | Every AI-made question on one page with keep / edit / remove; a reviewed pack earns the "checked by a teacher" badge                                                                  | 5     | 3      | Built |
| **"You know what you know" badge** ✅ (branch) | When "I'm sure" answers are right 9 times in 10 (over 20 answers), the player gets a badge; calibration is a real study skill                                                         | 3     | 1      | Built |
| **Sure trend for parents**                     | The weekly summary shows how often "sure" was right this week compared with last week                                                                                                 | 3     | 1      | V2    |
| **Mistakes at the bench** ✅ (branch)          | Resting at a bench offers the top 3 questions from the mistake notebook as a quiet review, with no penalty                                                                            | 4     | 1      | Built |
| **Lifeblood for streaks** ✅ (branch)          | In Hollow Knight, 5 right in a row gives a blue Lifeblood mask (the game's own extra health)                                                                                          | 4     | 2      | V2    |
| **Pack from a video lesson**                   | Paste a lesson video's transcript (or its link, when captions exist) and the pipeline makes a pack from it                                                                            | 4     | 2      | V2    |
| **Question of the day** ✅ (branch)            | One question a day on the phone page, so the streak can be kept on days without play                                                                                                  | 3     | 2      | V2    |

### More ideas (27 Nov, "use your own AI")

The own-AI prompt worked well with a real chat (clean answers in about 10 s, about 50 questions), and a second chat caught every planted wrong answer. So the person's own AI chat can do more of the work, with no key and nothing sent by the app.

| Idea                                    | What it does                                                                                                                                                                    | Value | Effort | When  |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------ | ----- |
| **Second opinion** ✅ (branch)          | A check prompt for another AI chat; questions with a serious problem are taken out                                                                                              | 5     | 2      | Built |
| **Photos of the book page** ✅ (branch) | "My notes are photos": attach photos of the textbook in the AI chat with the prompt; the chat writes down the text too, so the app keeps it as the source and checks against it | 5     | 2      | Built |
| **Translate a pack** ✅ (branch)        | A prompt that turns an Arabic pack into English (or the reverse), for language learners and for sharing packs across languages                                                  | 3     | 2      | V2    |
| **Explain it like a gamer**             | Copy a lesson into your AI chat with a prompt that rewrites it with examples from the game being played                                                                         | 3     | 1      | V2    |
| **Parent message** ✅ (branch)          | One button copies a short, friendly WhatsApp-ready summary of the week (minutes, right answers, what to practise)                                                               | 3     | 1      | Built |
| **More questions for a weak lesson**    | When a lesson stays weak, a prompt asks your AI for 10 new questions about only those facts, so practice does not repeat the same wording                                       | 4     | 2      | V2    |

## Live voice ideas (28 Nov)

After live voice rounds 1-3 (docs/VOICE-LIVE.md). Value 1-5, effort 1-5. 📌 = picked as a task; ✅ = built (feature/voice-live).

| Idea                                  | What it does                                                                                                                                                                          | Value | Effort | When  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------ | ----- |
| **Ready before the question** ✅      | The question already arrives at the death, so instead the session stays open between questions while playing (no "Connecting…" for the next one), and a hung setup retries after 10 s | 4     | 1      | Built |
| **Free minutes left** ✅              | "12 voice sessions left today" in Settings and the web demo (Worker `/left`); a gentle warning when few are left                                                                      | 3     | 1      | Next  |
| **Retry old mistakes by voice** ✅    | "Quiz me on what I got wrong" reopens a remembered mistake; answering it right removes it from memory                                                                                 | 4     | 2      | Next  |
| **Reacts to the game** ✅             | One short spoken line at game moments: "Ooh, a boss! Quick question before you go?", "You made it to Greenpath!"; rate-limited, can be turned off                                     | 5     | 3      | Next  |
| **Longer conversations** ✅           | Session resumption past Gemini's 15-minute limit, so long study breaks keep their context                                                                                             | 3     | 2      | Built |
| **Voice and dialect** ✅              | Choose the companion's voice, and Gulf, Yemeni or standard Arabic                                                                                                                     | 3     | 1      | Built |
| **Offline fallback** ✅               | No internet: switch to local Whisper and Windows voices by itself instead of an error                                                                                                 | 3     | 3      | Built |
| **Ordering and matching by voice** ✅ | "Sun first, then Mercury…" answers the questions that still need buttons                                                                                                              | 3     | 3      | Built |
| **The companion sees the game**       | Screenshots to Gemini Live: "what's this enemy?" tied back to the lesson; own opt-in (sends the screen, costs more)                                                                   | 4     | 4      | V3    |
| **Voice summary for parents**         | "This week Sami answered 40 questions and finally got the heart ones right", from memory and progress                                                                                 | 3     | 2      | V2    |
