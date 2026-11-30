# Hollow Knight integration

A [Hollow Knight Modding API](https://github.com/hk-modding/api) mod. It connects to the Game Learning hub (see [PROTOCOL.md](../../docs/PROTOCOL.md)) and:

- sends `player.died` when the Knight dies, `player.rested` at a bench, `area.entered` in a new region, `boss.started` when an enemy with 200+ health appears and `boss.ended` when it dies or the Knight leaves the room;
- **reports calm moments** (`player.calm` / `player.busy`), so questions from the clock or a new area never pop up in the middle of a fight (see below);
- applies effects on the game's main thread: `currency.grant` (Geo) and `health.restore`;
- sends `player.died` when the Knight dies, `player.rested` at a bench, `area.entered` in a new region and `boss.started` when an enemy with 200+ health appears;
- applies effects on the game's main thread: `currency.grant` (Geo), `health.restore`, `hollow-knight:soul.grant`, `hollow-knight:shield` and `hollow-knight:lifeblood` (blue masks);
- **rewards that fit the moment**: full soul after a death, a shield before a boss, Lifeblood for a streak (see below);
- **draws the questions inside the game** (since 0.2.0): works in full screen and with a controller;
- **draws the companion next to the Knight** (#93): works in full screen too.

## Rewards that fit the moment

The hub chooses the reward from why the question was asked ([PROTOCOL.md](../../docs/PROTOCOL.md#rewards-that-fit-the-moment)); the mod applies it at the right time:

- **After a death: full soul, after the respawn.** The question comes while the Knight dies, but the game clears soul and resets health when he respawns (`HeroController.Respawn` calls `ClearMP` and `MaxHealth`). So `MainThreadPump` holds every effect while the Knight is dead, gone, transitioning or has no health, then waits until he is back in control (or resting at the bench he woke up at) for 0.75 s, and only then applies it (`EffectTiming.cs`, unit-tested). After 3 minutes it gives up and reports `failed`. While the Shade holds soul the vessel is smaller; the game caps the soul itself.
- **Before a boss: a shield** for the first seconds of the fight (8 s, counted in game time, so it starts when the card closes), plus a spell of soul.
- **A streak: Lifeblood.** `Lifeblood.cs` sends the game's own `ADD BLUE HEALTH` event (what lifeseeds do in `ScuttlerControl.Heal`), one mask every 0.35 s, so the HUD adds and counts the blue mask itself. Nothing is written to the save; Lifeblood goes away at the next bench, as in the game. It waits until the game runs (not during the question card) and reports `applied` only when `PlayerData.healthBlue` really went up.
- **The card and the companion say it:** when the game confirms a reward with a `line`, the in-game card shows it under the verdict ("A shield for the fight!") and the companion says it. Rewards held for a respawn arrive after the card closed: the companion says "Back on your feet with full soul!" when you are back.
- sends `player.died` when the Knight dies, `player.rested` at a bench, `area.entered` in a new region and `boss.started` when an enemy with 200+ health appears;
- applies effects on the game's main thread: `currency.grant` (Geo), `health.restore`, `message.show` (a banner), the companion's `hollow-knight:soul.grant` and `hollow-knight:shield`, and the [study race](../../docs/STUDY-RACE.md) effects below;
- **draws the questions inside the game** (since 0.2.0): works in full screen and with a controller;
- **draws the companion next to the Knight** (#93): works in full screen too.

## Study race effects

For the [study race](../../docs/STUDY-RACE.md). The hub sends them as normal `effect` messages; the mod answers `effect.result` honestly.

| Effect                      | params                                                 | What happens                                                                                                                                                |
| --------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hollow-knight:darkness`    | `seconds` (1–15)                                       | A dark vignette around the Knight: clear near him, at most 90% dark further out (never black). Fades in and out. Ends early on a room change or death.      |
| `hollow-knight:soul.drain`  | `amount` (1–99)                                        | Takes soul from the soul orb, never below 0 (health is untouched). Rejected when there is no soul to take.                                                  |
| `hollow-knight:slow`        | `seconds` (1–15), `factor` (0.5–1, default 0.7)        | Run speed times `factor`. Only walking/running (the input `HeroController.Move` gets); dash, jumps and gravity are untouched. Ends on death or at the menu. |
| `hollow-knight:race.status` | `players: [{ name, right, you? }]`, `goal`, `visible?` | A small score panel in the top-right corner (leader first, your row in gold). Hidden until the first one; an empty list or `visible: false` hides it again. |
| `message.show`              | `text`, `language?`                                    | A gold banner near the top ("Sara sent Darkness!"), Arabic shaped and in the card's Arabic font. One that comes during a question waits for it to close.    |

- **Out of bounds params are clamped**; missing or non-number ones are `rejected` with the reason.
- **Game time:** the clocks stop while the game is paused (its menu or our question card).
- **A second hit extends** a running darkness or slow instead of stacking, never past 15 s left; heavy feet keeps the stronger factor.
- **Fair play:** never kills, never writes to the save, nothing to restore (the slow is a hook that passes through when off, the darkness is drawn over the game). Death, quitting to the menu or a room change can not leave the Knight slow or dark.
- **Rejected** (so the room can fall back to a message) in a menu, cutscene, loading screen or room transition, in a dream (Dream Nail worlds, White Palace, Godhome), while dead, or when the Knight cannot move (a bench, the inventory). A sabotage that arrives while our question card is up (e.g. right after a missed defend question) waits for it to close, at most 20 s.

## The companion in the game

The companion floats behind the Knight and looks the way the Knight looks, turning with a quick squash when the Knight turns. It follows like the game's own pets: a spring that trails a little and hurries when far behind, a slow hover, a small lean in the direction it moves, a faint soul trail when fast, and a puff when the Knight jumps far at once (a respawn). When a save loads it flies in from the edge of the screen in its own look and, when it reaches the Knight, changes into its Hollow Knight look in a burst of soul light, then greets you. It flinches when the Knight is hit, glows while the Knight focuses, moves toward an open question card and looks at it, thinks while a question is open, cheers (or comforts) after the answer, spins with sparkles when a reward (Geo, soul, shield) arrives, and says "Did you know?" when a fact shows. When quiet it blinks and glances around. Its short lines are in a speech bubble, in Arabic or English (the app's language).
The companion floats behind the Knight and looks the way the Knight looks, turning with a quick squash when the Knight turns. It follows like the game's own pets: a spring that trails a little and hurries when far behind, a slow hover, a small lean in the direction it moves, a faint soul trail when fast, and a puff when the Knight jumps far at once (a respawn). When a save loads it drops in, falls into darkness and comes back in its Hollow Knight costume, then greets you. It flinches when the Knight is hit, glows while the Knight focuses, moves toward an open question card and looks at it, thinks while a question is open, cheers (or comforts) after the answer, spins with sparkles when a reward (Geo, soul, shield, Lifeblood) arrives, and says "Did you know?" when a fact shows. When quiet it blinks and glances around. Its short lines are in a speech bubble, in Arabic or English (the app's language).

It is a sprite in the game's world (the Knight's sorting layer, just behind it, through the game's camera), so it is layered and covered like a game object; only the speech bubble is drawn on the screen. Particles (trail, sparkles, puffs) are Unity particles with our own soft dot; the soft cheer and sad sounds are the game's own menu sounds (`ui_button_confirm`, `ui_change_selection`), found among what the game has loaded at run time (no game files are copied), at the game's sound volume. If the world sprite cannot be made, it is drawn on the screen as before.

It hides at menus, in cutscenes, during room transitions, in the game's pause menu and when the app is not running. It is drawn under the question card.

- Setting **Companion in the game** (`companionInGame`, also in Options → Mods → Game Learning). Off: the app's window shows the companion instead (borderless mode only). While the mod draws it, the app's window hides its own, so there is only one. **Companion** (`companion`) turns it off everywhere. With questions on the app's window (`questionScreen: overlay`), the app's window keeps the companion.
- Setting **Where the companion is** (`companionPlace`, also in the game's menu): `follow` (default), `corner` (small, bottom-left of the screen, still reacts) or `hidden` (none at all: the app's window keeps hiding its own). Applies at once.
- The art is the overlay's own drawing (`apps/desktop/src/renderer/src/Companion.tsx`) rendered to PNGs in `art/` by `pnpm --filter @game-learning/desktop render:companion`, and embedded in the DLL, with a mod-only three-quarter view (looking right) and a heavier ink outline. Run it again after changing the drawing.
- Code: `src/Companion.cs` (Unity: follows the Knight, world sprite, particles, sounds, bubble), `src/CompanionBrain.cs` (moods and lines), `src/CompanionMotion.cs` (spring, lean, teleport, trail) and `src/CompanionFeel.cs` (place, facing turn, flinch and glow). The last three have no game code and are unit-tested; a test checks the lines match `packages/locales`.

## Questions in the game

When the Knight dies, the game pauses and a question card appears in the middle of the screen.

| Action                                          | Keyboard (default)                           | Controller                     |
| ----------------------------------------------- | -------------------------------------------- | ------------------------------ |
| Choose                                          | Up / Down, or keys **1–4** (answers at once) | D-pad / stick                  |
| Answer                                          | Jump (**Z**)                                 | Jump (**A**)                   |
| Later (skip this question)                      | Attack (**X**)                               | Attack (**X**)                 |
| Hint (when hints are on)                        | Dash (**C**) or **H**                        | Dash (**RT**)                  |
| "I'm sure" (on / off)                           | **S** or Quick Cast (**F**)                  | Quick Cast                     |
| Action                                          | Keyboard (default)                           | Controller                     |
| ----------------------------------------------- | -------------------------------------------- | ------------------------------ |
| Choose                                          | Up / Down, or keys **1–4** (answers at once) | D-pad / stick                  |
| Answer                                          | Jump (**Z**)                                 | Jump (**A**)                   |
| Later (skip this question)                      | Attack (**X**)                               | Attack (**X**)                 |
| Hint (when hints are on)                        | Dash (**C**) or **H**                        | Dash (**RT**)                  |
| Talk to the companion (live voice on, any time) | **Ctrl+Shift+V** (the app's hotkey)          | Press the right stick (**R3**) |

With live voice on, the companion's mouth moves while its voice plays. While the microphone is open for it, a small **Listening…** sign (أسمعك…) shows at the top of the screen, also in full screen and over a question card. While it listens or talks, the game's sound fades down (**Game sound while talking**, default 30%, in the game menu and the app's live voice settings; 100% leaves it unchanged) and comes back afterwards.

**Settings inside the game:** Options → Mods → Game Learning lists the companion's settings (template, when questions come, hints, time limit, rewards, facts, study breaks, daily goal), changed with left/right like the game's own options. Each change is saved in the app and applies a few seconds later. The menu is in English (the game's menu font has no Arabic letters). The full list stays in the app (tray → Settings). With a PIN lock, the menu cannot change anything.

Questions only start once a save is loaded, never on the title screen.

The question card follows the accessibility settings: **Text size**, **High contrast** and **Time to read the answer** (also in the game menu). When Hollow Knight has its own settings in the app (Settings for → Hollow Knight), changes from the game menu go there.

These are your own Hollow Knight bindings. After answering, the result shows for a few seconds (press Jump to close it sooner), then the game continues. The question is read aloud by the app when the pack has audio.

Arabic is shaped and laid out right to left by the mod itself (`src/ArabicText.cs`), because Unity's built-in text cannot.

### The card's look

The card is drawn to feel like part of Hollow Knight: a dark, slightly blue translucent card with a thin pale frame, a fleur on its top and bottom lines, white text in the game's serif fonts, choices as plain lines with their key number, the chosen one marked by a small pointer and a soft glow. Its title says why it appeared ("After the fall", "At the bench", "A new land", "Before the battle", "A question"). After an answer: a soft gold verdict (right) or a muted pale red one (wrong) with the right answer, the explanation and, when the hub sends one, a memory tip. Lessons use the same card; facts while loading and the study break look like the game's area titles (centred text with a thin flourish, no box). The card fades and rises in (not with **Reduce motion**); the answer card fades out. **High contrast** keeps a solid black card, white text and a bright yellow choice.

- **Fonts.** Latin text uses the game's own fonts, found in the running game (the Modding API's `MenuResources`, or by name): **Trajan** for titles and **Perpetua** for text. They are the game's, so the mod does not ship them. The game's fonts have no Arabic letters, so Arabic uses **Amiri** 1.003 (a classical Naskh, SIL OFL 1.1, from [aliftype/amiri](https://github.com/aliftype/amiri)), embedded in the DLL (`fonts/`, with its license). Unity can only make a font from a file, so the mod writes it to `%TEMP%\GameLearning\` and loads it with `new Font(path)`; if Unity falls back to its default font instead (it measures the same), the card keeps the default font, as before. Arabic shaping is unchanged.
- **Art.** The frame (9-slice), fleurs, pointer, divider and glow are original drawings in the game's style, rendered to `art/card-*.png` by `node scripts/hk-card-art.mjs` and embedded in the DLL. If the game's own dialogue fleurs (`dialogue_fleur_top/bottom`) are loaded as sprites, the mod uses them instead (switch: `UseGameOrnaments` in `src/CardStyle.cs`).
- **Log.** `ModLog.txt` lists what was found: lines starting with `card:` (the fonts in the game, the title, text and Arabic fonts used, the ornament sprites seen). Anything that fails falls back to the plain look; the card is always shown.
- **Preview without the game.** `node scripts/hk-card-preview.mjs` screenshots `scripts/hk-card-preview.html` (the same sizes, colours, art and fonts, with Perpetua and Perpetua Titling from Windows standing in for the game's fonts) to `%TEMP%\hk-card-preview\`: questions, hints, right and wrong answers, a lesson, facts, a study break and high contrast, in English and Arabic.
- **Code.** `src/CardLayout.cs` has the sizes and the layout math (card size, 9-slice, choice columns mirrored for Arabic, fleurs, fades); it has no game code and is unit-tested. `src/CardStyle.cs` loads the fonts and art and draws them; `src/QuestionCard.cs` lays out and draws the card.

Prefer the app's window instead? Set `"questionScreen": "overlay"` in the settings file (tray icon → Open settings file).

## Calm moments

`CalmWatch.cs` reads the game five times a second; the decision is in `CalmDetector.cs` (no Unity code, unit-tested). The Knight is **busy**:

- at once, for `calmAfterHitSeconds` (default 4) after taking damage (`ModHooks.TakeHealthHook`);
- at once, while a boss is alive in the room (the enemy that sent `boss.started`, until `HealthManager.isDead` or a room change);
- after 2 seconds, when an enemy the game started in this room (`HealthManager.Start`) is alive within 8 units, when the Knight is off the ground (`cState.onGround`, not dashing or knocked back), or when the player is not in control (scene transition, pause, cutscene, dialogue: `GameManager.gameState`, `IsInSceneTransition`, `IsGamePaused()`, `HeroController.acceptingInput`, `controlReqlinquished`, death and hazard respawn). Short moments (a jump, a door) do not count.

It is **calm** again after one quiet second. Sitting on a bench is always calm. While our own question card is open the state does not change. The hub decides what waits (see [PROTOCOL.md](../../docs/PROTOCOL.md), "Calm moments"); the settings are `waitForCalm`, `calmMaxWaitSeconds`, `calmFallback` and `calmAfterHitSeconds`.

## Install (players)

1. Download from [Releases](https://github.com/Mohammed-Hashim18/LearnThroughGames/releases):
   - `GameLearning-Setup-<version>.exe` (the app)
   - `GameLearning-HollowKnight-<version>.zip` (this mod)
2. Install the app and start it. A ⭐ icon appears in the tray.
3. Open [Lumafly](https://themulhima.github.io/Lumafly/) → **Manually Install** → pick the zip. Lumafly installs the Modding API if it is missing.
4. Start Hollow Knight (any screen mode, full screen included).
5. Die. The game pauses and a question appears. Answer with **1–4**, or choose with Up/Down and press Jump.

Without Lumafly: copy `GameLearning.dll` to `hollow_knight_Data\Managed\Mods\GameLearning\` (the Modding API must already be installed).

**Something wrong?** Right-click the tray icon → **Open log**. The game's own log is `%APPDATA%\..\LocalLow\Team Cherry\Hollow Knight\ModLog.txt`.

## Build (developers)

Needs the .NET SDK and Hollow Knight with the Modding API installed (the build references the game's DLLs, so CI cannot build it).

```sh
pnpm mod:install   # build and copy into the game's Mods folder
pnpm mod:zip       # build integrations/hollow-knight/bin/GameLearning-HollowKnight-<version>.zip
```

If the game is not in the default Steam folder, add
`-p:HollowKnightManaged="D:\Games\Hollow Knight\hollow_knight_Data\Managed"`.

| File                     | What it does                                            |
| ------------------------ | ------------------------------------------------------- |
| `src/GameLearningMod.cs` | Mod entry: hooks death and bench, sends events          |
| `src/HubConnection.cs`   | WebSocket client, discovery file, pairing, reconnect    |
| `src/QuestionCard.cs`    | The question card: drawing, input, pausing the game     |
| `src/ArabicText.cs`      | Joins Arabic letters and lays them out right to left    |
| `src/CardLayout.cs`      | The card's sizes and layout math (unit-tested)          |
| `src/CardStyle.cs`       | The card's fonts, frame, fleurs and pointer             |
| `fonts/`                 | Amiri (Arabic font) and its license (OFL 1.1)           |
| `src/Effects.cs`         | Applies effects and reports `effect.result`             |
| `src/RaceEffects.cs`     | Race effects' params, clocks and refusals (unit-tested) |
| `src/Sabotage.cs`        | Darkness vignette, soul drain, heavy feet               |
| `src/RaceBar.cs`         | The race's score panel (top-right corner)               |
| `src/MainThreadPump.cs`  | Runs work on Unity's main thread                        |
