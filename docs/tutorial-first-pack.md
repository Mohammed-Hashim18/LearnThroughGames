# Tutorial: your first content pack in 15 minutes

A **content pack** is what the companion asks you about while you play: a folder with three small JSON files. In this tutorial you write one by hand, with no AI and no API key: 3 facts about the oceans and 4 questions. Then you check it and play it with the simulator, a fake game that runs in the terminal.

Arabic version: [tutorial-first-pack.ar.md](tutorial-first-pack.ar.md).

You need the project installed (`pnpm install`, see [README](../README.md#try-it)) and a text editor.

## 1. Copy the example (1 minute)

Copy the solar-system example into `content/private/`. Git ignores that folder, so nothing you try there gets committed by accident.

```sh
cp -r content/examples/solar-system content/private/oceans
```

On Windows PowerShell: `Copy-Item -Recurse content\examples\solar-system content\private\oceans`.

The folder now has:

| File             | What                                                 |
| ---------------- | ---------------------------------------------------- |
| `pack.json`      | The pack's name, language, and units and lessons     |
| `facts.json`     | What the player should learn, one fact per line      |
| `questions.json` | The questions; each one points to the facts it tests |

## 2. Change `pack.json` (2 minutes)

Replace the whole file with:

```json
{
  "formatVersion": 1,
  "id": "my-oceans",
  "title": "The Oceans",
  "language": "en",
  "subject": "science",
  "audience": { "grade": 4, "ageRange": "9-10" },
  "source": { "title": "Written by me" },
  "license": "CC-BY-4.0",
  "units": [
    {
      "id": "u1",
      "title": "Our oceans",
      "lessons": [{ "id": "u1-l1", "title": "Water and waves", "pages": [1, 1] }]
    }
  ]
}
```

- `id` must be **unique**, because your progress is saved under it. Use lowercase letters and dashes.
- `language` is `"en"` or `"ar"`. For Arabic, the app shows the pack right to left.

## 3. Write 3 facts (3 minutes)

Replace `facts.json` with:

```json
[
  {
    "id": "u1-l1-f01",
    "unitId": "u1",
    "lessonId": "u1-l1",
    "statement": "Oceans cover about 70% of Earth's surface.",
    "kind": "fact",
    "pages": [1],
    "importance": "core"
  },
  {
    "id": "u1-l1-f02",
    "unitId": "u1",
    "lessonId": "u1-l1",
    "statement": "Ocean water is salty.",
    "kind": "fact",
    "pages": [1],
    "importance": "core"
  },
  {
    "id": "u1-l1-f03",
    "unitId": "u1",
    "lessonId": "u1-l1",
    "statement": "The Pacific is the largest ocean.",
    "kind": "fact",
    "pages": [1],
    "importance": "core"
  }
]
```

- **One idea per fact**, as a full sentence that makes sense on its own.
- The ids follow the pattern `<lesson>-f<number>`. Don't change an id later: progress is linked to it.
- `kind` is usually `fact` or `definition` ([all kinds](CONTENT-FORMAT.md#factsjson)). `importance` is `core` (must learn) or `supporting`.

## 4. Write 4 questions (5 minutes)

Replace `questions.json` with the following. It shows three question types:

```json
[
  {
    "id": "u1-l1-q01",
    "factIds": ["u1-l1-f01"],
    "type": "multiple-choice",
    "prompt": "About how much of Earth's surface do oceans cover?",
    "choices": ["10%", "30%", "70%", "100%"],
    "answerIndex": 2,
    "explanation": "Oceans cover about 70% of Earth, so most of our planet is blue.",
    "difficulty": 1
  },
  {
    "id": "u1-l1-q02",
    "factIds": ["u1-l1-f02"],
    "type": "true-false",
    "prompt": "Ocean water is salty.",
    "answer": true,
    "explanation": "Yes! That is why you should not drink sea water.",
    "difficulty": 1
  },
  {
    "id": "u1-l1-q03",
    "factIds": ["u1-l1-f03"],
    "type": "typed",
    "prompt": "Which ocean is the largest?",
    "answers": ["Pacific", "the Pacific Ocean", "Pacific Ocean"],
    "explanation": "The Pacific is the largest ocean on Earth.",
    "difficulty": 2
  },
  {
    "id": "u1-l1-q04",
    "factIds": ["u1-l1-f02"],
    "type": "true-false",
    "prompt": "You can drink ocean water when you are thirsty.",
    "answer": false,
    "explanation": "No: ocean water is salty and makes you thirstier.",
    "difficulty": 2
  }
]
```

- `factIds` says which facts a question tests. **Every fact should have at least one question.**
- `answerIndex` counts from **0**: the third choice is `2`.
- `typed` answers forgive capital letters, small typos and "the". List the other accepted spellings in `answers`.
- `explanation` is shown after the answer, right or wrong. Keep it short and kind.
- `difficulty` is 1 (easy), 2 or 3.

There are also `ordering` and `matching` questions; see [questions.json](CONTENT-FORMAT.md#questionsjson). For good questions, see [Writing good questions for players](CONTENT-FORMAT.md#writing-good-questions-for-players).

## 5. Check it (1 minute)

```sh
pnpm pipeline check --pack content/private/oceans
```

This runs offline and needs no key. A good pack prints:

```
check: 0 lessons, 4 questions, 0/3 facts taught, 3/3 facts tested
check: not taught: u1-l1-f01, u1-l1-f02, u1-l1-f03
```

- **3/3 facts tested** means every fact has a question. That's the important number.
- **not taught** is fine here: it means the pack has no short lessons (the `lessons/` folder, read at a bench). Packs made by the pipeline have them; a hand-written pack can skip them.

It also writes a `coverage.json` report into the pack folder.

**If something is wrong**, the check tells you where:

| You see                                                                                 | Fix                                                                              |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `questions.json is invalid: … expected string, received undefined → at [0].explanation` | Question 1 (counting from 0) is missing `explanation`, or it is misspelled       |
| `check: u1-l1-q01 answerIndex is out of range`                                          | `answerIndex` is bigger than the last choice (remember: it counts from 0)        |
| `check: not tested: u1-l1-f02`                                                          | Write a question with `"factIds": ["u1-l1-f02"]`                                 |
| `check: unknown fact ids: u1-l1-f09`                                                    | A question points to a fact that does not exist; fix the typo                    |
| A JSON error such as `Expected ',' or ']'` or `Unexpected token`                        | A missing comma, bracket or quote near that place; a JSON checker shows the line |

## 6. Play it (3 minutes)

Close the Game Learning app if it is running: it uses the same port. Then open **three terminals** in the project folder:

```sh
# Terminal 1: the hub (the app's brain), with your pack
pnpm hub --pack content/private/oceans

# Terminal 2: the overlay, in text: questions appear here, answer with number keys
pnpm sim --client

# Terminal 3: the fake game: press d to die, b to rest at a bench, q to quit
pnpm sim
```

Press **d** in terminal 3. A question about the oceans appears in terminal 2. Answer it, and terminal 1 logs something like:

```
hub: studying "The Oceans" (4 questions)
hub: event player.died from simulator
hub: question sent: About how much of Earth's surface do oceans cover?
hub: answer right
```

**In the real app:** press **Choose content pack** in the main window (or right-click the tray icon → **Choose content pack…**) and pick the `content/private/oceans` folder. Then play Hollow Knight (or any connected game) as usual.

## 7. Share it (optional)

To add your pack to the project as an example:

1. Move it to `content/examples/<name>/`, and use a license that allows sharing (`CC-BY-4.0` or `CC-BY-SA-4.0`).
2. Run the check again.
3. Open a pull request. Only use facts you wrote yourself, or from a source that allows it: no copied textbook pages.

## Next steps

- [CONTENT-FORMAT.md](CONTENT-FORMAT.md): every field, lessons, and audio read aloud.
- **Make a pack from your notes or a PDF:** **Make a pack from my notes** in the main window. It can use your own AI chat, with no key needed.
