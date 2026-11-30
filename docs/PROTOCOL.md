# Game protocol v1

How a game integration (a mod) or a screen (an overlay, a phone page) talks to the hub. You can write an integration in any language that has JSON and WebSocket.

The source of truth is [`packages/protocol/src/messages.ts`](../packages/protocol/src/messages.ts). JSON Schema files for other languages are in [`packages/protocol/schema/`](../packages/protocol/schema/). The [Hollow Knight mod](../integrations/hollow-knight/src/HubConnection.cs) (C#) and the [simulator](../integrations/simulator/src/game.ts) (TypeScript) are working examples.

## 1. Find the hub

When the hub starts, it writes a discovery file:

- Windows: `%APPDATA%\game-learning\hub.json`
- macOS: `~/Library/Application Support/game-learning/hub.json`
- Linux: `~/.config/game-learning/hub.json`

```json
{ "protocol": "1", "port": 47474, "token": "3f9c…", "pid": 1234 }
```

If the file is missing, the hub is not running. Retry every few seconds.

## 2. Connect and say hello

Open `ws://127.0.0.1:<port>/`. The first message must be `hello` (within 5 seconds):

```json
{
  "type": "hello",
  "protocol": "1",
  "role": "game",
  "token": "<token from hub.json>",
  "integration": {
    "id": "hollow-knight",
    "name": "Hollow Knight mod",
    "version": "0.1.0"
  },
  "game": { "id": "hollow-knight", "name": "Hollow Knight" },
  "capabilities": {
    "events": ["player.died", "player.rested"],
    "effects": ["currency.grant", "health.restore"]
  }
}
```

The hub answers `{ "type": "welcome", "protocol": "1", "sessionId": "…" }`, or `{ "type": "error", "code": "unauthorized" | "unsupported-protocol" | "bad-message", "message": "…" }` and closes.

**Declare only what you really support.** The hub offers a reward only if the game listed its effect.

## 3. Send events

```json
{
  "type": "event",
  "id": "<unique id, e.g. a UUID>",
  "name": "player.died",
  "at": "2026-11-21T13:05:00Z"
}
```

`data` is optional, for example `{ "scene": "Crossroads_01" }`. The hub ignores repeated ids, so retrying is safe.

### Standard events

| Name                           | When                                                                                                                          |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `player.died`                  | The player died                                                                                                               |
| `player.rested`                | The player sat at a safe spot (a bench, a bed)                                                                                |
| `player.recovered`             | The player got back what they lost at a death (Hollow Knight: beat their Shade). The question missed at that death comes back |
| `boss.started` / `boss.ended`  | A boss fight starts or ends                                                                                                   |
| `scene.changed`                | The player moved to another room or level (`data.scene`)                                                                      |
| `area.entered`                 | The player entered a different region (`data.area`), e.g. Greenpath                                                           |
| `loading.started`              | The game started loading (a room change): a good moment for a `fact`                                                          |
| `npc.talked`                   | The player started talking to a character (`data.npc`)                                                                        |
| `game.paused` / `game.resumed` | The game was paused or resumed                                                                                                |
| Name                           | When                                                                                                                          |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------            |
| `player.died`                  | The player died                                                                                                               |
| `player.rested`                | The player sat at a safe spot (a bench, a bed)                                                                                |
| `boss.started` / `boss.ended`  | A boss fight starts or ends                                                                                                   |
| `scene.changed`                | The player moved to another room or level (`data.scene`)                                                                      |
| `area.entered`                 | The player entered a different region (`data.area`), e.g. Greenpath                                                           |
| `loading.started`              | The game started loading (a room change): a good moment for a `fact`                                                          |
| `npc.talked`                   | The player started talking to a character (`data.npc`)                                                                        |
| `game.paused` / `game.resumed` | The game was paused or resumed                                                                                                |
| `voice.talk`                   | The player pressed the game's talk button (live voice): the hub sends `talk` to screens, which open the microphone            |
| Name                           | When                                                                                                                          |
| ------------------------------ | --------------------------------------------------------------------                                                          |
| `player.died`                  | The player died                                                                                                               |
| `player.rested`                | The player sat at a safe spot (a bench, a bed)                                                                                |
| `boss.started` / `boss.ended`  | A boss fight starts or ends                                                                                                   |
| `scene.changed`                | The player moved to another room or level (`data.scene`)                                                                      |
| `area.entered`                 | The player entered a different region (`data.area`), e.g. Greenpath                                                           |
| `loading.started`              | The game started loading (a room change): a good moment for a `fact`                                                          |
| `npc.talked`                   | The player started talking to a character (`data.npc`)                                                                        |
| `game.paused` / `game.resumed` | The game was paused or resumed                                                                                                |
| `player.calm` / `player.busy`  | The player can take a question now, or not (`data.reason` on busy)                                                            |

Game-specific events use a prefix: `hollow-knight:charm.equipped`.

## 4. Apply effects

The hub may ask the game for a reward:

```json
{
  "type": "effect",
  "id": "e-123",
  "name": "currency.grant",
  "params": { "amount": 50 }
}
```

Apply it **on the game's main thread**, then answer:

```json
{ "type": "effect.result", "effectId": "e-123", "status": "applied" }
```

`status` is `applied`, `rejected` (you chose not to, for example during a cutscene) or `failed` (an error; add `message`). The player is told about the reward only after `applied`.

### Standard effects

| Name             | params             | Meaning                                   |
| ---------------- | ------------------ | ----------------------------------------- |
| `currency.grant` | `amount`           | Give in-game money (Geo in Hollow Knight) |
| `health.restore` | `amount`           | Restore health                            |
| `message.show`   | `text`, `language` | Show a short message in the game          |

Game-specific effects use the game's prefix. The Hollow Knight mod declares:

| Name                       | params           | Meaning                                                                              |
| -------------------------- | ---------------- | ------------------------------------------------------------------------------------ |
| `hollow-knight:soul.grant` | `amount`         | Soul (33 = one spell, 99 = full; the game caps it at the vessel)                     |
| `hollow-knight:shield`     | `amount`         | Seconds where enemies cannot hurt the Knight (at most 10)                            |
| `hollow-knight:lifeblood`  | `masks` (1 to 3) | Blue Lifeblood masks, the game's own temporary extra health (gone at the next bench) |

**Apply rewards when they make sense.** An effect may wait before it is applied, and `effect.result` comes when it really was. The Hollow Knight mod holds every reward that arrives while the Knight is dead or respawning until the Knight is back in control (a respawn would wipe the soul), and Lifeblood until the game runs again (not while a question card pauses it).

### Rewards that fit the moment

What a right answer earns depends on the question's `reason` (hub settings `rewardOnDeath`, `rewardBeforeBoss`, `rewardAtBench`, `rewardStreakLifeblood`, `lifebloodMasks`; core `momentRewardTable()`):

| Moment (`reason`)        | Reward (default; Geo = `currencyReward`)           | `line`    |
| ------------------------ | -------------------------------------------------- | --------- |
| `player.died`            | half the Geo + full soul (99)                      | `respawn` |
| `boss.started`           | half the Geo + 8 s shield + 33 soul                | `boss`    |
| `player.rested`          | half the Geo (resting already heals); XP as always | —         |
| anything else            | the Geo + 33 soul + 5 s shield                     | —         |
| every 5th right in a row | + 1 Lifeblood mask, on top of the moment's reward  | `streak`  |

Soul, shield and Lifeblood are the companion's powers: with `companionPowers` off, every moment gives Geo only (death and boss the full Geo). With `rewardsInGame` off, only XP. A hinted right answer earns half of each. Effects a game did not declare are skipped.

The challenge's `offer` items and the `reward` message carry the optional `line`. Screens say that line when the reward is `applied` (locale `companion.rewardLines`: "Back on your feet with full soul!", "A shield for the fight!", "Lifeblood for your streak!"), and the usual "Here you go" for unknown lines.

### Study race effects (Hollow Knight)

Game-specific, declared only by games that can do them (see [STUDY-RACE.md](STUDY-RACE.md)). Out-of-range numbers are clamped; a missing or non-number param is `rejected`. A game rejects a sabotage in a menu, cutscene, transition or dream, or when the player cannot move, so the room can fall back to a message. A second hit extends a running one (never past 15 s left) instead of stacking.

| Name                                                                                                                                                                                                                                                                                                               | params                                                 | Meaning                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ | --------------------------------------------------------------------------- |
| `hollow-knight:darkness`                                                                                                                                                                                                                                                                                           | `seconds` (1–15)                                       | Dark vignette around the Knight (never fully black), game time              |
| `hollow-knight:soul.drain`                                                                                                                                                                                                                                                                                         | `amount` (1–99)                                        | Remove soul, never below 0; rejected when there is none                     |
| `hollow-knight:slow`                                                                                                                                                                                                                                                                                               | `seconds` (1–15), `factor` (0.5–1, default 0.7)        | Run speed only (not dash, jumps or gravity), game time                      |
| `hollow-knight:race.status`                                                                                                                                                                                                                                                                                        | `players: [{ name, right, you? }]`, `goal`, `visible?` | Small race bar in a corner; an empty `players` or `visible: false` hides it |
| Game-specific effects have the game's prefix and are offered only to games that announce them. Terraria ([integrations/terraria](../integrations/terraria/README.md)): `terraria:coins` (`amount` in silver), `terraria:heal` (`amount` life), `terraria:ironskin` and `terraria:regeneration` (`amount` seconds). |

## 5. Screens (clients)

Screens say hello with `"role": "client"` and a `client` object instead of `integration`/`game`. They receive `state`, `challenge`, `feedback` and `reward` messages, and send `answer` and `dismiss`. The answer to a question never reaches a screen before the player answers.

Live voice adds three small messages:

- `{"type": "request", "what": "question" | "lesson"}` (screen → hub): the player asked for a question or a lesson now ("quiz me"). Ignored while something is already open.
- `{"type": "moment", "name": "boss.started", "data"?: {...}}` (hub → screens): a game moment a screen may react to (live voice says a short line). Sent for player.died, player.rested, boss.started, boss.ended, area.entered, play.started and play.stopped.
- `{"type": "request", "what": "question", "prompt"?: "…"}`: with `prompt`, that question is asked again (found by its words), e.g. a mistake retried by voice.
- `{"type": "companion.voice", "speaking": true | false, "listening"?: true | false}` (screen → hub → games): the companion's voice started or stopped, or the microphone opened or closed for it. Games that draw the companion show it talking and a "listening" sign; games may lower their own sound meanwhile (setting `liveVoiceDuck`).
- `{"type": "talk"}` (hub → screens): the game's talk button was pressed (event `voice.talk`).
  With streamer mode on, screens also get `chat.votes`: how the streamer's Twitch chat votes on the question on screen (`counts` per choice, `voters`, then `result` after the answer, chat's session `score` and optional `top` chatters). It is only for screens (games with their own UI do not get it); screens that do not know it can ignore it.

## 6. Surfaces and other devices

Any screen can say what it is, so the hub can adapt (all optional):

```json
"surface": { "kind": "phone", "input": ["touch"], "audio": true, "lineLength": 32 }
```

`kind`: `overlay`, `phone`, `tablet`, `tv`, `web`, `terminal`, `in-game`. `input`: `keyboard`, `mouse`, `touch`, `controller`, `voice`.

- **Screens** put it in their hello (`"surface": …` next to `client`).
- **Play state:** a game that declares `play.started` sends it when a save is loaded and `play.stopped` at the title screen or a menu. Warm-up, timed questions, study breaks and play time then wait for actual play. Games that do not declare it count as always playing.
- **Calm moments:** a game that declares `player.calm` (and `player.busy`) sends one of them whenever it changes, and once after connecting. `player.busy` may carry `data.reason` (`hurt`, `boss`, `enemy`, `moving`, `away`). Busy means "do not interrupt now": just hit, a boss fight, enemies close, not in control. The hub then keeps questions from the clock (`timer`) and a new area (`area.entered`) until the next `player.calm`, at most `calmMaxWaitSeconds` (60); after that the question is dropped (or asked anyway with `calmFallback: "ask"`). Only one question waits; any question asked meanwhile replaces it. The warm-up and study breaks also start only when calm. Deaths, benches and `boss.started` stay immediate (`boss.started` is meant for the arena door, before the fight). Debounce on the game side: report busy at once for hard reasons, after a moment for soft ones, and calm after a quiet moment, so a jump does not send two events. Games that do not declare `player.calm` behave as before. The Hollow Knight mod is the reference (`CalmDetector.cs`).
- **Notices:** `{ "type": "notice", "id", "kind": "back-off", "language" }` asks the companion to say something that is not about a question. `back-off`: the player pressed "Later" (`dismiss`) 3 times in 10 minutes, so the hub waits twice as long between questions for 15 minutes (setting `backOffOnSkip`); the screen says "I'll give you some space" in its language. Sent to screens and to games with a surface; others may ignore it.
- **Settings in the game's menu:** a game with `capabilities.settingsMenu: true` gets `{ "type": "settings", "values", "locked" }` on connect and after each change, and may send `{ "type": "settings.set", "key", "value" }`. The app checks the value, saves it and applies it (most settings without a restart); the game gets `settings` again after every change, also changes made in the app. Refused while a PIN locks the settings.
- **"I'm sure":** an `answer` may carry `"sure": true` (the player said so before answering). Right and sure doubles the reward (not after a hint); the `feedback` echoes `sure` so the screen can say so. Screens without the button never send it.
- **Hints:** a challenge with `hints: n` lets the player ask for up to n hints: `{ "type": "hint.request", "challengeId" }`. The hub answers every screen with `hint` (`removeChoices`: all greyed-out choice indexes so far, keys keep their numbers; `text`/`title`: a clue or the lesson part; `remaining`). A right answer after a hint earns half the reward and is scheduled as "hard".
- **Study breaks:** the hub sends `break` (`state`: `started`, `progress`, `ended`; `unlock`, `done`, `needed`, `skippable`). Games with their own UI pause until it ends; other screens cover the game. Questions come as usual during the break. A screen may send `{ "type": "break.skip", "breakId" }` when `skippable`.
- **Feedback:** `feedback` carries `correct`, `correctAnswer`, `explanation` and `rewards`. After a wrong answer it may also carry `learnMore` (`title`, Markdown `body`: the lesson part that teaches it) and `tip` (a short memory tip, plain text, when the question has one and the player's `memoryTips` setting is on). Both are optional; screens that do not know them can ignore them.
- **Lessons and facts:** the hub may send a `lesson` (`id`, `title`, Markdown `body`) before a question, e.g. at a bench; the screen shows it with a Continue button and answers `{ "type": "lesson.done", "lessonId" }`, and the hub then asks the question. A `fact` (`text`, optional `source`) is shown without stopping play (e.g. while loading) and needs no answer. Games with their own UI get both too.
- **"Why?" follow-up:** a few seconds after a right answer, the hub may send a second `challenge` with `"followUp": "why"` and `reason: "why"`: a normal `multiple-choice` view whose prompt asks for the reason, and whose `offer` is the bonus. Answer and grade it like any question. Screens may style it ("Why is that?"); older screens and games simply show it as a question, so nothing has to change.
- **Question of the day:** when it is on, `state` has `daily` (`day`, `answered`, `correct`, `done`, `needed`, `xp`, `shields`, `dayStreak`). A screen sends `{ "type": "daily.ask" }` and gets, to itself only, `daily.question` (`id`, `step`: 0 is the question of the day, `steps`, `view`, `xp`), or a `state` when today's review is done. It answers `{ "type": "daily.answer", "id", "answer" }` and gets `daily.feedback` (`correct`, `correctAnswer`, `explanation`, `rewards`: XP only, `done`, `needed`); every screen gets the new `state`. Games never get these messages.
- **Question kinds:** a challenge `view` is `multiple-choice`, `true-false`, `typed`, `ordering` (shuffled `items`) or `matching` (`left` in order, `right` shuffled). Answers are `{ "kind": "choice", "index" }`, `{ "kind": "boolean", "value" }`, `{ "kind": "text", "value" }`, `{ "kind": "order", "items": [...] }` (item texts in the chosen order) or `{ "kind": "pairs", "right": [...] }` (the partner of each `left` item). A surface lists what it can show in `questionKinds`; without it, only `multiple-choice` and `true-false` are sent to it.
- **Question kinds:** a challenge `view` is `multiple-choice`, `true-false`, `typed`, `ordering` (shuffled `items`) or `matching` (`left` in order, `right` shuffled). Answers are `{ "kind": "choice", "index" }`, `{ "kind": "boolean", "value" }`, `{ "kind": "text", "value" }`, `{ "kind": "order", "items": [...] }` (item texts in the chosen order) or `{ "kind": "pairs", "right": [...] }` (the partner of each `left` item). A surface lists what it can show in `questionKinds`; without it, only `multiple-choice` and `true-false` are sent to it. A surface whose font cannot draw every script lists the languages it can draw in `languages` (BCP 47 primary tags, e.g. `["en", "fr"]`); when the pack's language is not in the list, the game gets no questions and they stay on the app's own screens (Terraria and Arabic).
- **Games that can show questions in their own UI** put it in `capabilities.surface`. They then receive `challenge`, `feedback` and `reward` like a screen, and may send `answer` and `dismiss`. A game without `capabilities.surface` that sends an answer gets a `bad-message` error.
- **The companion in the game:** a game that draws the companion itself sets `capabilities.companion: true`. While it also shows the questions, `state` marks it with `"drawsCompanion": true`, so other screens can hide their own companion (the desktop overlay does when the player's `companionInGame` setting is on). The `settings` message also carries `language` (the content's language) for the game's own text.
- The `state` message marks such games with `"showsChallenges": true`, so other screens can step back (the overlay then only reads the question aloud). The player can turn this off (`questionScreen: "overlay"`); the game then gets `showsChallenges: false` and no challenges.
- The Hollow Knight mod is the reference: it pauses the game, draws the card, and reads keyboard and controller (`integrations/hollow-knight/src/QuestionCard.cs`).

This is how console players can learn inside a game (for example through a Minecraft Bedrock server). See [PLATFORMS.md](PLATFORMS.md).

## 7. HTTP bridge for games without WebSockets

Some games let mods make plain HTTP requests but not open a WebSocket (for example Luanti, whose mods only get `core.request_http_api()`). They can use the same messages over HTTP on the same port. The WebSocket protocol above does not change; the hub runs both, and an HTTP game goes through exactly the same engine code as a WebSocket game.

| Request                    | Body                                                                   |
| -------------------------- | ---------------------------------------------------------------------- |
| `POST /game/hello`         | The game's `hello` (with the token), as in section 2                   |
| `GET /game/poll`           | none. Returns the messages waiting for the game, and clears them       |
| `POST /game/event`         | An `event`                                                             |
| `POST /game/answer`        | `answer`, `dismiss`, `hint.request`, `lesson.done` or `break.skip`     |
| `POST /game/effect-result` | An `effect.result`                                                     |
| `POST /game/message`       | Any game message (also `settings.set`)                                 |
| `POST /game/bye`           | none needed. Ends the session at once (e.g. when the world shuts down) |

- **Every reply** is `{ "messages": [ ... ] }`: the same messages a WebSocket game would receive (`welcome`, `effect`, `challenge`, `feedback`, `reward`, `lesson`, `fact`, `break`, `hint`, `settings`, `error`). A POST's reply already carries what it caused, e.g. the answer's `feedback` and `effect`s, so the game does not wait for the next poll.
- **Hello:** the reply starts with `welcome`, whose `sessionId` the game sends back on every later request. A new hello from the same `integration.id` ends its old session.
- **Headers after hello:** `Authorization: Bearer <token>` and `X-Game-Learning-Session: <sessionId>`. POSTs send `Content-Type: application/json` (other types get `415`).
- **Errors** come with a status and an `error` message: `400` bad JSON or a message that fails the schema (or does not belong on that route), `401` wrong token, `403` not from this computer or from a web page (an `Origin` that is not the app), `404` unknown session (the app restarted, or the session timed out: **say hello again**), `405` wrong method, `413` body over 64 KiB.
- **Poll about every second.** A session with no request for 10 seconds counts as disconnected, like a closed socket (the screens see the game leave). Up to 200 waiting messages are kept; older ones are dropped.
- **Only this computer:** requests must come from `127.0.0.1`/`::1`, even when the hub also listens on the home network for phones.

```text
POST /game/hello        {"type":"hello","protocol":"1","role":"game","token":"…",…}
  ← 200 {"messages":[{"type":"welcome","protocol":"1","sessionId":"5d1c…"}]}
POST /game/event        {"type":"event","id":"died-1","name":"player.died","at":"…"}
  ← 200 {"messages":[{"type":"challenge","id":"c-1","view":{"kind":"true-false",…},…}]}
POST /game/answer       {"type":"answer","challengeId":"c-1","answer":{"kind":"boolean","value":true}}
  ← 200 {"messages":[{"type":"feedback","correct":true,…},{"type":"effect","id":"e-1","name":"currency.grant",…}]}
POST /game/effect-result {"type":"effect.result","effectId":"e-1","status":"applied"}
GET  /game/poll
  ← 200 {"messages":[{"type":"reward","status":"applied",…}]}
```

Reference: [`packages/hub/src/http-bridge.ts`](../packages/hub/src/http-bridge.ts) and the [Luanti mod](../integrations/luanti/mods/game_learning/hub.lua). Since the token in `hub.json` is not readable from a sandboxed mod, the desktop app shows the port and token in its main window (**Connect another game**) and keeps the token between restarts.

## 7. Study race rooms (race/1)

Friends' hubs race through a **room** (a LAN host in one player's hub, or the online relay) with their own small protocol, `race/1`: JSON over WebSocket at `ws://<host>:47476/rooms/<CODE>` (or `wss://<relay>/rooms/<CODE>`). Games do not speak it: they only see normal `effect` messages (`hollow-knight:darkness`, `hollow-knight:soul.drain`, `hollow-knight:slow`, `hollow-knight:race.status`, `message.show`, …) and answer with `effect.result` as usual. The messages and rules are in [STUDY-RACE.md](STUDY-RACE.md); the zod schemas are `packages/protocol/src/race.ts` and the JSON Schemas `packages/protocol/schema/RacePlayerToRoom.schema.json` and `RaceRoomToPlayer.schema.json`. The room logic is one pure module, `packages/core/src/race/room.ts`.

## Versioning

Within v1, changes only add optional fields and new message types. A breaking change means protocol `2`, and the hub will speak both for a while.
