# Releasing

How a new version reaches players. Players' apps update themselves from GitHub Releases (electron-updater), so every release must have the right files.

## Steps

1. Update `version` in `apps/desktop/package.json` and in `integrations/hollow-knight/GameLearning.HollowKnight.csproj`, and move the "Unreleased" notes in [CHANGELOG.md](../CHANGELOG.md) under the new version.
2. Check: `pnpm lint && pnpm typecheck && pnpm test`, and the items in [TESTING-STATUS.md](TESTING-STATUS.md) that the release changes.
3. Build the app: `pnpm build`, then `pnpm --filter @game-learning/desktop dist`. In `apps/desktop/dist/` you get:
   - `GameLearning-Setup-<version>.exe` (the installer)
   - `GameLearning-Setup-<version>.exe.blockmap` (lets updates download only what changed)
   - `latest.yml` (tells installed apps about the new version)

   The example packs' voice files are not in git: make them first with `pnpm pipeline audio` (or copy the `audio` folders into `content/examples/<pack>/`). The build stops when a starting pack (`solar-system`, `arabic-animals`) has none, and lists questions without voice.
4. Test the packaged app (code from `app.asar`, packs from `resources/`, fuses on), not only the build folder: in `apps/desktop`, `GL_E2E_PACKAGED=1 npx playwright test packaged`. Add `GL_VOICE_MODELS=<folder with onnx-community/whisper-base>` to also run the real speech model and the microphone (the folder the `voice-real` test fills, `<temp>/gl-voice-models`, works).
5. Build the mod zip: `pnpm mod:zip` (in `integrations/hollow-knight/bin/`).
6. Create the GitHub release with tag `v<version>`. While the app is 0.x, mark it as a **pre-release**. Upload **all three** app files and the mod zip. Without `latest.yml`, installed apps cannot find the update.
7. Installed apps check about every 6 hours (and a minute after start). They download in the background and install when the app quits, or when the player presses "Restart to update" in the main window.

## Notes

- The installer is not code-signed yet (issue #77), so Windows shows "unknown publisher". Updates still work.
- Never upload private packs, `.env` files or anything from `content/private/`.
