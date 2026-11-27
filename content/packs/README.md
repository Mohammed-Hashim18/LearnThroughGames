# Arabic packs for testers

Three short packs in Modern Standard Arabic for learners aged 8 and up, written for this project from general knowledge (no copyrighted book) and turned into packs by the AI pipeline (`pnpm pipeline all`). Licence: CC BY-SA 4.0.

| Pack | Lessons | Facts | Questions |
| --- | --- | --- | --- |
| `ar-space`: الفضاء والكواكب | 3 | 24 | 40 |
| `ar-human-body`: جسم الإنسان | 3 | 28 | 45 |
| `ar-our-world`: عالمنا: جغرافيا ممتعة | 3 | 31 | 48 |

All five question types; every fact is taught in a lesson and tested by a question.

**Checked by hand after the AI review:** a question that the notes could not answer was removed, a question with two right choices was rewritten, an invented sentence was removed from a lesson, and five Arabic spelling mistakes in the lessons were fixed. Please report anything else you find.

**Voice:** the audio files are not in git (about 100 MB). Make them with `pnpm pipeline audio -p content/packs/<pack>` (needs the Sawtak key in `.env`), or ask for the zipped packs with voice.

**Use:** in the app, **Choose content pack** and pick the pack's folder.
