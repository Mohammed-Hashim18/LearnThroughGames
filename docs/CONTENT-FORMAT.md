# Content pack format v1

A content pack is a folder of plain files. People can read it, review it, translate it and share it, and AI tools can read it reliably. The schemas are in [`packages/content/src/schema.ts`](../packages/content/src/schema.ts); [`content/examples/solar-system`](../content/examples/solar-system) is a small complete example. New here? [Make your first pack in 15 minutes](tutorial-first-pack.md).

```
my-pack/
  pack.json          what the pack is
  facts.json         every piece of knowledge, with where it came from
  questions.json     questions, each linked to the facts it tests
  lessons/           optional: lessons that teach the facts
    u1-l1.json       structured lesson
    u1-l1.md         the same lesson, readable (generated)
  source/            optional: transcribed source pages (made by the pipeline)
  audio/             optional: each question read aloud, <questionId>.wav (made by `pnpm pipeline audio`, not committed)
  coverage.json      optional: check results (made by the pipeline)
```

## The key idea: everything links to facts

```
source page ──► fact ◄── lesson section
                 ▲
                 └────── question
```

- A **fact** is one small, self-contained piece of knowledge ("The Sun is a star."), with the page it came from.
- Every **lesson section** lists the facts it teaches.
- Every **question** lists the facts it tests.

So we can prove nothing was lost (every fact is taught and tested), show "learn more" after a wrong answer, and trace any question back to its page.

## pack.json

```json
{
  "formatVersion": 1,
  "id": "example-solar-system",
  "title": "Example: The Solar System",
  "language": "en",
  "subject": "science",
  "audience": { "grade": 4, "ageRange": "9-10" },
  "source": {
    "title": "Written for this project as a sample",
    "pageOffset": 0
  },
  "license": "CC-BY-SA-4.0",
  "units": [
    {
      "id": "u1",
      "title": "Our Solar System",
      "lessons": [{ "id": "u1-l1", "title": "The Sun and its planets", "pages": [1, 1] }]
    }
  ]
}
```

`id`s use lowercase letters, digits and dashes. `language` is a language code such as `ar` or `en`.

## Making a pack from your own notes

The source can be a PDF book or **your own notes** as Markdown or text (`.md`, `.txt`). With notes, each `## ` heading starts a new "page", and lessons point at those page numbers. Notes without headings are split about every 400 words.

```json
"source": { "title": "My notes", "file": "notes.md" },
"units": [{ "id": "u1", "title": "The Water Cycle", "lessons": [
  { "id": "u1-l1", "title": "Water on Earth and evaporation", "pages": [1, 2] },
  { "id": "u1-l2", "title": "Clouds, rain and the cycle", "pages": [3, 4] }
]}]
```

```sh
pnpm pipeline all -p path/to/my-pack   # read (no AI for notes) → facts → rework → verify → questions → balance → review → tips → audio → check
```

The `read` step needs no AI for notes. The other steps need a free Gemini key in `.env`. A full example is [content/examples/notes-sample](../content/examples/notes-sample).

## facts.json

```json
{
  "id": "u1-l1-f01",
  "unitId": "u1",
  "lessonId": "u1-l1",
  "statement": "The Sun is a star.",
  "kind": "fact",
  "pages": [1],
  "importance": "core"
}
```

`kind`: `definition`, `fact`, `process`, `function`, `classification`, `example`, `comparison`, `health-advice`, `vocabulary`. `importance`: `core` (a test would ask it) or `supporting`.

## questions.json

Multiple choice (3–4 choices, exactly one right):

```json
{
  "id": "u1-l1-q02",
  "type": "multiple-choice",
  "factIds": ["u1-l1-f02"],
  "prompt": "How many planets move around the Sun?",
  "choices": ["Six", "Eight", "Ten", "Twelve"],
  "answerIndex": 1,
  "explanation": "Eight planets move around the Sun.",
  "difficulty": 1
}
```

True / false:

```json
{
  "id": "u1-l1-q01",
  "type": "true-false",
  "factIds": ["u1-l1-f01"],
  "prompt": "The Sun is a star.",
  "answer": true,
  "explanation": "Yes! The Sun is a star.",
  "difficulty": 1
}
```

Typed answer (the player writes it; case, vowel marks, أ/إ/ا, ة/ه, "ال"/"the" and one small typo do not matter):

```json
{
  "id": "u1-l1-q07",
  "type": "typed",
  "factIds": ["u1-l1-f04"],
  "prompt": "Which planet is the largest? Type its name.",
  "answers": ["Jupiter"],
  "explanation": "Jupiter is the largest planet.",
  "difficulty": 2
}
```

Ordering (3–6 items, written in the **right** order; players see them shuffled):

```json
{
  "id": "u1-l1-q08",
  "type": "ordering",
  "factIds": ["u1-l1-f03", "u1-l1-f06"],
  "prompt": "Put these in order, starting closest to the Sun.",
  "items": ["Mercury", "Earth", "Jupiter"],
  "explanation": "Mercury is closest, Earth is third, and Jupiter is farther away.",
  "difficulty": 2
}
```

Matching (3–5 pairs; the right side is shuffled):

```json
{
  "id": "u1-l1-q09",
  "type": "matching",
  "factIds": ["u1-l1-f01", "u1-l1-f04"],
  "prompt": "Match each one with what it is.",
  "pairs": [
    { "left": "The Sun", "right": "a star" },
    { "left": "Jupiter", "right": "the largest planet" },
    { "left": "The Moon", "right": "moves around the Earth" }
  ],
  "explanation": "…",
  "difficulty": 2
}
```

`difficulty`: 1 easy, 2 medium, 3 harder.

Every question type may also have a `tip` (optional): a short memory tip shown after a **wrong** answer, about 25 words at most. Not the explanation again, but a little trick that makes the right answer stick: a mnemonic, a rhyme, a vivid comparison. Packs without tips stay valid.

```json
"tip": "J is for Jumbo! Picture Jupiter as a giant jumbo beach ball next to the other planets."
```

The overlay shows it on the answer card ("Memory tip" / "فكرة تساعدك على التذكّر"), and the companion says it a moment after its comforting line; the phone, the web demo and the Hollow Knight card show it too. Players can turn tips off with the `memoryTips` setting.

The `tips` step writes them ahead of time, so play stays offline:

```sh
pnpm pipeline tips -p <pack folder>
```

One call per lesson writes a tip for each question, from the facts only. A second call, on another model when the ladder has one, checks every tip against the facts and the answer key and drops tips that are wrong, confusing, too long, mention choice positions (choices are shuffled), or would not help. Questions that already have a tip are skipped (`--force` rewrites them). Read the tips before publishing a pack, like the questions.

### Optional: "why"

Any question may say why its answer is right. After a right answer, the app sometimes asks **"Why is that?"** with the reason and the wrong reasons as choices:

```json
{
  "id": "u1-l1-q01",
  "type": "true-false",
  "prompt": "The Sun is a star.",
  "answer": true,
  "explanation": "Yes! The Sun is a star, the closest one to us.",
  "why": {
    "reason": "It is a star, the closest one to us.",
    "wrong": ["It is the largest planet.", "It moves around the Earth."]
  }
}
```

- `reason`: one short sentence from the facts that says more than the question and its answer (a cause, a rule, a use).
- `wrong`: 2 or 3 believable wrong reasons. `prompt` (optional) replaces the default "… Why is that?".
- Leave `why` out for names, dates and plain definitions. Without it, the app builds a "why" only when it is safe: the real reason is the question's explanation (when it adds something to the answer), and the wrong ones are explanations of other questions in the same lesson, about other facts, with clearly different words. Otherwise it asks no "why".
- The pipeline's `questions` step and the "own AI" prompt write `why` when the material gives a real reason.

Not every screen can show every type: a game's own UI declares the kinds it supports (`surface.questionKinds`, see PROTOCOL.md), and the hub asks only those. The Hollow Knight mod shows all of them except typed answers (a controller cannot type); the app window shows all.

## Writing good questions for players

- Short: under 20 words. The player reads it between game moments.
- One clearly right answer; wrong choices should be believable but clearly wrong to someone who learned it.
- No "all of the above" or "none of the above".
- Explanations teach and are kind. Never make the player feel stupid.
- Tips are short tricks to remember, never new facts, and never point at "the second choice".

## Check a pack

```sh
pnpm pipeline check --pack content/examples/solar-system
```

It validates every file and reports facts that are not taught or not tested. It also lists words to look at: a word in a lesson, question or fact that the source never uses but that is one letter from a word it does (e.g. «السنوبية» when the notes say «الجنوبية», or a letter typed twice). Arabic forms that differ by a grammar letter (يكون / تكون, كوكب / كواكب) and short words are not reported. It is a list for a person to check, not an automatic fix.

## Questions read aloud

```sh
pnpm pipeline audio --pack <pack folder>
```

Makes `audio/<questionId>.wav` for every question with Gemini text-to-speech (free tier works; a free key from https://aistudio.google.com/apikey in `.env`). It reads the prompt, then the numbered choices, so the player hears the same numbers they press. Existing files are skipped, so if the daily limit is reached, run it again the next day. Audio files are not committed: anyone can rebuild them. Voices by language: Arabic packs use Sawtak Arabi when `SAWTAK_API_KEY` and `SAWTAK_VOICE` are set; other packs use Gemini (`gemini-3.8-flash-tts` by default). Optional: `GL_TTS_MODEL` and `GL_VOICE` (a Gemini voice such as `Charon` or `Kore`) in `.env`.

## Teacher review (review.json)

A teacher's decisions about a pack's questions (desktop app: **Review this pack**). The pack's files are never changed; the review is an overlay applied when the pack loads. It lives in `review.json` in the pack folder, or in `<config>/reviews/<pack id>.json` for built-in packs. Schema and logic: [`packages/content/src/review.ts`](../packages/content/src/review.ts).

```json
{
  "formatVersion": 1,
  "packId": "example-solar-system",
  "reviewer": "Ms Huda",
  "questions": {
    "u1-l1-q01": {
      "decision": "removed",
      "fingerprint": "8a1f03c2",
      "at": "2026-11-28T10:00:00.000Z"
    },
    "u1-l1-q02": {
      "decision": "edited",
      "fingerprint": "41d9e7b0",
      "at": "2026-11-28T10:01:00.000Z",
      "question": { "id": "u1-l1-q02", "type": "multiple-choice", "…": "the whole edited question" }
    },
    "u1-l1-q03": { "decision": "keep", "fingerprint": "c07e55aa", "at": "2026-11-28T10:01:30.000Z" }
  },
  "completedAt": "2026-11-28T10:05:00.000Z"
}
```

- `decision`: `keep`, `edited` (then `question` is the teacher's version, valid against the question schema, same `id`, `type` and `factIds`) or `removed` (never asked).
- `fingerprint`: a short hash of the pack's question when the teacher decided. If the pack's question changes later, the decision no longer applies and the question shows as not reviewed again.
- `completedAt`: the first time every question was reviewed.

A **reviewed copy** (export) has the teacher's questions in `questions.json` and, when every question was reviewed, the badge in `pack.json`:

```json
"review": { "reviewer": "Ms Huda", "date": "2026-11-28", "fingerprints": ["8a1f03c2", "…"] }
```

The badge shows "Checked by a teacher" while every question's fingerprint is in the list; questions added later count as "not reviewed".

## Licenses

Packs we publish use **CC BY-SA 4.0**. Packs made from copyrighted books stay private in `content/private/`, which git ignores.
