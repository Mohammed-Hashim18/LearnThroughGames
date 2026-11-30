# Third-party software and assets

Game Learning is built on open-source work. This file lists what ships with the app or is used to make content, with its license. How we choose them: [ADR 0009](docs/adr/0009-reuse-first-trusted-dependencies.md). The full list of packages and versions is in `pnpm-lock.yaml`; each package's own license file is inside it.

## In the desktop app

| What                                        | Used for                                   | License    |
| ------------------------------------------- | ------------------------------------------ | ---------- |
| Electron                                    | The app runtime (windows, tray, installer) | MIT        |
| React, React DOM                            | The app's windows                          | MIT        |
| react-markdown, remark-gfm                  | Lesson text (Markdown, tables)             | MIT        |
| ws                                          | The local hub's WebSocket server           | MIT        |
| qrcode                                      | The phone pairing code                     | MIT        |
| zod                                         | Checking messages, settings and packs      | MIT        |
| ts-fsrs                                     | Spaced repetition (the FSRS algorithm)     | MIT        |
| Noto Sans Arabic (@fontsource)              | Arabic text in every window                | OFL-1.1    |
| Atkinson Hyperlegible (@fontsource)         | The optional easy-to-read font             | OFL-1.1    |
| Rubik (@fontsource-variable)                | Text and headings in the app windows       | OFL-1.1    |
| react-markdown's helpers, electron-updater  | Lesson text; updates from GitHub           | MIT        |
| Transformers.js (@huggingface/transformers) | Voice answers: runs Whisper on the PC      | Apache-2.0 |
| ONNX Runtime Web (onnxruntime-web)          | The engine that runs the speech model      | MIT        |

**Speech model (downloaded, not shipped):** voice answers download OpenAI's **Whisper** (`tiny`, `base` or `small`) as converted to ONNX by Hugging Face's onnx-community ([onnx-community/whisper-base](https://huggingface.co/onnx-community/whisper-base)). Whisper's code and weights are under the **MIT** license.

The overlay bundles two clips from [Kenney’s Interface Sounds](https://kenney.nl/assets/interface-sounds) under CC0 1.0. See the [sound credits](apps/desktop/src/renderer/src/sounds/README.md).

## In the content pipeline (not shipped to players)

| What          | Used for                                      | License    |
| ------------- | --------------------------------------------- | ---------- |
| @google/genai | Gemini models for reading books and questions | Apache-2.0 |
| commander     | Command-line options                          | MIT        |
| fflate        | Reading Anki deck files                       | MIT        |
| pdf-lib       | Splitting PDF books                           | MIT        |

## In the Hollow Knight mod

The mod uses the community **Hollow Knight Modding API** and its MonoMod hooks, which players install with Lumafly; they are not bundled. Hollow Knight itself is © Team Cherry; the mod contains none of the game's files. The question card uses the game's own fonts (Trajan, Perpetua) and, when they are loaded, its dialogue fleurs, by finding them in the running game; nothing of them is copied into the mod.

| What                                                   | Used for                                      | License |
| ------------------------------------------------------ | --------------------------------------------- | ------- |
| [Amiri](https://github.com/aliftype/amiri) 1.003 (TTF) | Arabic text on the question card (in the DLL) | OFL-1.1 |

Amiri is © 2010-2022 The Amiri Project Authors. Its license is in `integrations/hollow-knight/fonts/Amiri-OFL.txt`, embedded in the DLL next to the font, and shipped in the mod's zip. The card's frame, fleurs and pointer (`integrations/hollow-knight/art/card-*.png`) are original drawings made for this project.

## Tools (development only)

TypeScript, Vite, electron-vite, electron-builder, Turborepo, pnpm, Biome, Vitest: all open source. They are not shipped in the app.
