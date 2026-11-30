# Test everything (the `try/all` build)

`try/all` is one test build that contains every feature branch from both sessions, on top of `main`. Nothing here is merged into `main`. Test from this build; when a feature works, its own branch or PR can be merged.

**Not in this build:** **Redemption** (held rewards). It collides with "Rewards that fit the moment" (both rebuilt how rewards are paid), and joining them is a design decision, not a merge. Test it on its own branch `feature/redemption`.

**Already checked automatically in this build** (so you can focus on what only a person can judge: does it feel right, does it look right, does it work in the real game):

- every unit test (15 packages);
- the Hollow Knight mod's 184 tests and the Terraria mod's 39;
- the desktop app's browser tests (42) and the web demo's (11);
- typecheck and lint.

## Before you start

1. Quit any running Game Learning app (tray icon → Quit, or **Ctrl+Shift+Q**).
2. Start this build:

   ```
   cd C:\Users\moham\Desktop\gl-try-all
   pnpm app
   ```
3. **Hollow Knight:** install this build's mod: `pnpm mod:install` (in the same folder), then start the game.
4. **No game at hand?** The simulator plays a fake game in a terminal. Run both, each in its own terminal, from the same folder:
   - `pnpm sim` is the fake game. Keys: **d** die, **b** bench, **a** new area, **s** (or **o**) boss starts, **e** boss ends, **f** fight (busy), **c** calm, **q** quit.
   - `pnpm sim --client` shows questions in the terminal. Answer with **1-4**; **l** = Later.

Tick a box when it works. When something is wrong, write one line under it (what you did, what you saw), and send me the list.

---

## Session 1: the app on its own (15 minutes, no game)

**Main window**

- [ ] The main window opens. It shows the pack, XP, template and language. Arabic is right to left.
- [ ] **Learning check:** 5 questions, a score; a second check later shows the change (e.g. 2/5 → 4/5).
- [ ] **Focus (tomorrow's test):** choose a lesson; the next questions come only from it. "All lessons" goes back.
- [ ] **Question of the day:** the card in the main window asks one question; answering counts for today. The short review after it keeps the streak (**streak shield**).
- [ ] **Ask the companion:** type "why do …?" (or «لماذا…»). The answer comes from the pack's lessons, with the source. Arabic plurals match (قلوب finds قلب). **Ctrl+Shift+A** opens it on the overlay.
- [ ] **Knowledge map** (button or tray): the pack drawn as a map. Rooms fill in as you answer, while the map stays open. **Practise this area**: the next questions come from it, the question card says "Practising …", and it is still on after restarting the app.
- [ ] **My progress:** totals, the **mistake notebook** (wrong last time, with the right answer), **certificates** for mastered lessons (Ctrl+P prints them), and the **"You know what you know!"** badge once earned.
- [ ] **Weekly summary** (tray): the numbers and a **message for parents** to copy.
- [ ] **Review this pack:** keep / edit / remove questions; the pack shows **"Checked by a teacher"**.
- [ ] **One-file packs (.glpack):** share the pack as one file; double-click a .glpack to open it.

**Settings** (check that each group is there, has sensible labels in English and Arabic, and saves)

- [ ] When to ask: calm moments, question budget, back-off after "Later", boss breather, homework first, quiet hours, exam date.
- [ ] Rewards: moments (death, boss, bench), Lifeblood for a streak, **streak bonus**, knowledge bonus, "Why?" chance and bonus.
- [ ] Question of the day and streak, Ask the companion, Live voice, Streamer mode, Study race.

## Session 2: questions and rewards with the simulator (20 minutes)

Run `pnpm sim` and `pnpm sim --client` as above (or use Hollow Knight).

- [ ] **d** (die): a question on the overlay. The offer fits the moment: after a death, full soul ("Back on your feet").
- [ ] **s** (boss): the reward is a shield for the fight ("A shield for the fight!").
- [ ] **b** (bench): a calm question; if you missed one last time, **that one comes back** (mistakes at the bench). With "Serious study", a short lesson first.
- [ ] **"I'm sure"** on the card: sure and right = double reward; sure and wrong = "worth a second look".
- [ ] **Streak bonus:** the 3rd right answer in a row offers double Geo before you answer.
- [ ] **Lifeblood:** every 5th right answer in a row adds a Lifeblood mask (Hollow Knight).
- [ ] **"Why is that?"**: sometimes, after a right answer, a second step asks for the reason; the right reason earns a bonus.
- [ ] **Memory tip:** after a wrong answer, a short trick to remember it; the companion says it.
- [ ] **Calm moments:** press **f** (fight), then **d** or wait for the timer: the question waits; press **c** (calm): it comes.
- [ ] **Back-off:** press **l** (Later) 3 times within a few minutes: the companion says it will give you space, and questions come less often.
- [ ] **Boss breather:** die 3 times to the same boss (**s** then **d**, three times): 3 calm questions; most right gives a shield at the next boss start.
- [ ] **Quiet hours:** set the current hour as quiet: nothing is asked; unset: questions again.
- [ ] **Homework first** (minutes > 0): a question every 2 minutes at the start of play, then lighter.

## Session 3: Hollow Knight (1 hour of real play)

- [ ] The companion arrives in its own look, flies to the Knight and changes into the game's style (**entrance**), then follows like a pet.
- [ ] The question card inside the game: arrows/numbers, jump to answer, attack = Later. **S** or Quick Cast = "I'm sure".
- [ ] Rewards arrive after the respawn (soul is not wiped by the respawn). Lifeblood shows as blue masks.
- [ ] **Second chance:** a question missed at a death comes back when you beat your Shade.
- [ ] **Calm moments:** no question in the middle of a fight; it comes when you are safe.
- [ ] **Game sound fades** while live voice listens or talks (if live voice is on).
- [ ] The in-game settings menu (Options → Mods → Game Learning) changes the app's settings.
- [ ] Nothing feels too frequent or annoying over an hour. Write down any moment that did.

## Session 4: Terraria (30 minutes)

Start `pnpm app`, then tModLoader → Workshop → Develop Mods → Game Learning → **Build + Reload**. Use an English pack (with Arabic, questions go to the overlay).

- [ ] Mods list shows the icon. Settings → Mod Configuration → Game Learning shows the app's settings; a change appears in the app.
- [ ] Die: the question card in the middle of the screen (blue panels). Answer by click and by 1-4 / T-F; the hotbar does not change. **Later** works.
- [ ] Right answer: silver coins at your feet, life, Ironskin. A free Nurse visit after a right answer at a death.
- [ ] The companion floats beside you, thinks during a question, cheers or is sad after it.
- [ ] Sleep in a bed with "Serious study": a short lesson, then a question. Bosses and new biomes ask too.

## Session 5: Make a pack (20 minutes)

- [ ] **Your own AI (no key):** paste notes, **Copy the prompt**, paste into ChatGPT/Gemini/Claude, paste the answer back: "Found N facts…", then **Make it**.
- [ ] A messy answer (types like `multiple_choice`, answers as letters) still works; an answer cut off in the middle says to ask the AI to "continue".
- [ ] **Photos:** tick "My notes are photos", attach photos of a page in the AI chat.
- [ ] **Second opinion:** copy the check prompt into another AI chat, paste its answer; questions with a serious problem are removed.
- [ ] **With a Gemini key:** a pack from notes or a PDF (takes about 2 minutes).
- [ ] **Translate a pack** (Arabic ↔ English) with your own AI.

## Session 6: the web demo (15 minutes)

`cd apps\web-demo`, `pnpm dev`, open the address it prints (or the live site after merging).

- [ ] Play, fall, answer, get the reward. Arabic is right to left.
- [ ] **Judge mode** (button or `?tour=1`): the one-minute guided tour.
- [ ] **Use my own notes → Your own AI:** JSON notes copy; an answer pasted into the notes box is offered as the answer; a cut-off answer says so.
- [ ] **With a Gemini key:** a pack in about 3 minutes.
- [ ] **Live voice** (optional): asks for agreement first.

## Session 7: with other people or extra setup

- [ ] **Study race** (two players): host on the LAN, the other joins with the code; race to the goal, play cards, defend questions. Online races need the relay address (Settings → Study race).
- [ ] **Streamer mode:** your Twitch channel; viewers vote 1-4 in chat, the panel shows the votes. A wrong channel name says "Channel not found".
- [ ] **Phone:** pair the phone; questions and the question of the day work on it.
- [ ] **Live voice:** talk with the companion; ask "why?", ask for a hint; wake word "hey buddy".
- [ ] **Luanti** (if installed): the main window shows how to connect (/gl_connect …).

---

## Where things came from

| Feature                                                                                                                                                                                                                                                                  | Branch                                     | PR                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ | ----------------- |
| Older batch (memory tips, learning check, second chance, .glpack, quiet hours, certificates, mistake notebook, focus, exam countdown, I'm sure, word check, homework first, bench mistakes, photos, second opinion, parent message, judge mode, companion feel, HK card) | in `try/next` (other session)              |                   |
| Live voice, voice answers on the PC                                                                                                                                                                                                                                      | `feature/voice-live`, `feature/voice-fast` |                   |
| Luanti                                                                                                                                                                                                                                                                   | `feature/luanti`                           |                   |
| Streamer mode                                                                                                                                                                                                                                                            | `feature/streamer-mode`                    |                   |
| Ask the companion                                                                                                                                                                                                                                                        | `feature/ask-companion`                    |                   |
| Knowledge map                                                                                                                                                                                                                                                            | `feature/knowledge-map`                    |                   |
| "Why is that?"                                                                                                                                                                                                                                                           | `feature/why-followup`                     |                   |
| Question of the day, streak shields                                                                                                                                                                                                                                      | `feature/question-of-the-day`              |                   |
| Review this pack                                                                                                                                                                                                                                                         | `feature/teacher-review`                   |                   |
| Calm moments, budget, back-off                                                                                                                                                                                                                                           | `feature/calm-triggers`                    |                   |
| Rewards that fit the moment, Lifeblood                                                                                                                                                                                                                                   | `feature/moment-rewards`                   |                   |
| Boss breather                                                                                                                                                                                                                                                            | `feature/boss-breather`                    |                   |
| Translate a pack                                                                                                                                                                                                                                                         | `feature/translate-pack`                   |                   |
| Study race (LAN, online, Hollow Knight effects)                                                                                                                                                                                                                          | `feature/study-race`                       |                   |
| Terraria                                                                                                                                                                                                                                                                 | `feature/terraria`                         |                   |
| Simulator boss keys, game badge, tests, animals pack, tutorial, streak bonus                                                                                                                                                                                             |                                            | #129-#136         |
| Own AI answers, web demo notes and copy                                                                                                                                                                                                                                  | `fix/own-ai-answers`                       | #137              |
| Redemption                                                                                                                                                                                                                                                               | `feature/redemption`                       | not in this build |
