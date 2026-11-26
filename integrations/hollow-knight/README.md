# Hollow Knight integration

A [Hollow Knight Modding API](https://github.com/hk-modding/api) mod. It connects to the Game Learning hub (see [PROTOCOL.md](../../docs/PROTOCOL.md)) and:

- sends `player.died` when the Knight dies, `player.rested` at a bench, `area.entered` in a new region and `boss.started` when an enemy with 200+ health appears;
- applies effects on the game's main thread: `currency.grant` (Geo) and `health.restore`;
- **draws the questions inside the game** (since 0.2.0): works in full screen and with a controller;
- **draws the companion next to the Knight** (#93): works in full screen too.

## The companion in the game

The companion floats behind the Knight and looks the way the Knight looks, turning with a quick squash when the Knight turns. It follows like the game's own pets: a spring that trails a little and hurries when far behind, a slow hover, a small lean in the direction it moves, a faint soul trail when fast, and a puff when the Knight jumps far at once (a respawn). When a save loads it drops in, falls into darkness and comes back in its Hollow Knight costume, then greets you. It flinches when the Knight is hit, glows while the Knight focuses, moves toward an open question card and looks at it, thinks while a question is open, cheers (or comforts) after the answer, spins with sparkles when a reward (Geo, soul, shield) arrives, and says "Did you know?" when a fact shows. When quiet it blinks and glances around. Its short lines are in a speech bubble, in Arabic or English (the app's language).

It is a sprite in the game's world (the Knight's sorting layer, just behind it, through the game's camera), so it is layered and covered like a game object; only the speech bubble is drawn on the screen. Particles (trail, sparkles, puffs) are Unity particles with our own soft dot; the soft cheer and sad sounds are the game's own menu sounds (`ui_button_confirm`, `ui_change_selection`), found among what the game has loaded at run time (no game files are copied), at the game's sound volume. If the world sprite cannot be made, it is drawn on the screen as before.

It hides at menus, in cutscenes, during room transitions, in the game's pause menu and when the app is not running. It is drawn under the question card.

- Setting **Companion in the game** (`companionInGame`, also in Options → Mods → Game Learning). Off: the app's window shows the companion instead (borderless mode only). While the mod draws it, the app's window hides its own, so there is only one. **Companion** (`companion`) turns it off everywhere. With questions on the app's window (`questionScreen: overlay`), the app's window keeps the companion.
- Setting **Where the companion is** (`companionPlace`, also in the game's menu): `follow` (default), `corner` (small, bottom-left of the screen, still reacts) or `hidden` (none at all: the app's window keeps hiding its own). Applies at once.
- The art is the overlay's own drawing (`apps/desktop/src/renderer/src/Companion.tsx`) rendered to PNGs in `art/` by `pnpm --filter @game-learning/desktop render:companion`, and embedded in the DLL, with a mod-only three-quarter view (looking right) and a heavier ink outline. Run it again after changing the drawing.
- Code: `src/Companion.cs` (Unity: follows the Knight, world sprite, particles, sounds, bubble), `src/CompanionBrain.cs` (moods and lines), `src/CompanionMotion.cs` (spring, lean, teleport, trail) and `src/CompanionFeel.cs` (place, facing turn, flinch and glow). The last three have no game code and are unit-tested; a test checks the lines match `packages/locales`.

## Questions in the game

When the Knight dies, the game pauses and a question card appears in the middle of the screen.

| Action                     | Keyboard (default)                           | Controller     |
| -------------------------- | -------------------------------------------- | -------------- |
| Choose                     | Up / Down, or keys **1–4** (answers at once) | D-pad / stick  |
| Answer                     | Jump (**Z**)                                 | Jump (**A**)   |
| Later (skip this question) | Attack (**X**)                               | Attack (**X**) |
| Hint (when hints are on)   | Dash (**C**) or **H**                        | Dash (**RT**)  |

**Settings inside the game:** Options → Mods → Game Learning lists the companion's settings (template, when questions come, hints, time limit, rewards, facts, study breaks, daily goal), changed with left/right like the game's own options. Each change is saved in the app and applies a few seconds later. The menu is in English (the game's menu font has no Arabic letters). The full list stays in the app (tray → Settings). With a PIN lock, the menu cannot change anything.

Questions only start once a save is loaded, never on the title screen.

The question card follows the accessibility settings: **Text size**, **High contrast** and **Time to read the answer** (also in the game menu). When Hollow Knight has its own settings in the app (Settings for → Hollow Knight), changes from the game menu go there.

These are your own Hollow Knight bindings. After answering, the result shows for a few seconds (press Jump to close it sooner), then the game continues. The question is read aloud by the app when the pack has audio.

Arabic is shaped and laid out right to left by the mod itself (`src/ArabicText.cs`), because Unity's built-in text cannot.

Prefer the app's window instead? Set `"questionScreen": "overlay"` in the settings file (tray icon → Open settings file).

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

| File                     | What it does                                         |
| ------------------------ | ---------------------------------------------------- |
| `src/GameLearningMod.cs` | Mod entry: hooks death and bench, sends events       |
| `src/HubConnection.cs`   | WebSocket client, discovery file, pairing, reconnect |
| `src/QuestionCard.cs`    | The question card: drawing, input, pausing the game  |
| `src/ArabicText.cs`      | Joins Arabic letters and lays them out right to left |
| `src/Effects.cs`         | Applies effects and reports `effect.result`          |
| `src/MainThreadPump.cs`  | Runs work on Unity's main thread                     |
