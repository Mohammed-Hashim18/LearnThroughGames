# Hackathon plan (10 days, from 2026-11-25)

**The demo in one sentence:** a 4th grader's science book becomes a friend who lives inside Hollow Knight. It drops in when you load a save, asks you about your lessons when you fall, cheers and heals you when you answer right, and fights beside you when you are on a streak.

Tasks: GitHub milestone **"Hackathon demo (10 days)"** (#88 to #96). Character design: [COMPANION.md](COMPANION.md).

## Status

| #   | Task                                                    | Who        | State                                             |
| --- | ------------------------------------------------------- | ---------- | ------------------------------------------------- |
| 88  | Design brief and art direction                          | Claude     | Done (COMPANION.md)                               |
| 89  | Final character art and the Hollow Knight costume       | Maintainer | Looking for an artist or a style                  |
| 90  | Companion in the overlay: animated, moods (placeholder) | Claude     | Done                                              |
| 91  | Speech bubble, reactions, written lines (ar/en)         | Claude     | Done; it also tells "did you know" facts          |
| 92  | Entrance at save load, change into the game costume     | Claude     | Done                                              |
| 93  | Companion inside the game (mod, for full screen)        | Claude     | Built; needs a real test in full screen           |
| 94  | Powers: soul refill and a shield for right answers      | Claude     | Built; needs a real test in the game              |
| 95  | Fights beside you after a streak (stretch)              | Claude     | Stretch                                           |
| 96  | Demo script, backup video, slides                       | Both       | Slides and project description drafted (private/) |
| 97  | Settings apply without restarting the app               | Claude     | Done                                              |
| —   | Browser demo (free game, no install) + website          | Claude     | Done; live once GitHub Pages is on                |
| —   | "Make your own pack" in the browser (live AI)           | Claude     | Done; real runs in Arabic and English             |
| —   | Voice answers, offline (Whisper)                        | Claude     | Done; English good, Arabic weaker                 |

## Days

1. Days 1-2: the companion in the overlay with placeholder art, its reactions and its entrance (done). Look for the art style (#89).
2. Days 3-5: the companion inside the game (#93) and its powers (#94). Test in the real game.
3. Days 5-7: put the final art in (when ready). Record the companion's lines with the Arabic voice. Stretch: it fights beside you (#95).
4. Day 8: a full rehearsal with the real game, and bug fixes only.
5. Days 9-10: demo script, backup video, slides (#96). Nothing new after day 8.

## Rules for the demo week

- Borderless window mode for the demo until #93 (the companion inside the game) passes a real test in full screen.
- The browser demo is the link for judges: no install and no Hollow Knight needed.
- A dedicated demo player profile with the science book, so the demo never touches the real player's progress.
- Every feature behind a setting, and the normal tests must pass. A broken build on demo day is worse than one feature less.
