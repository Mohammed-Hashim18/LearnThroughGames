import { randomBytes } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { ReviewBadge } from '@game-learning/content';
import {
  BUNDLE_EXTENSION,
  BundleError,
  BundleExistsError,
  bundlePack,
  installBundle,
} from '@game-learning/content/bundle';
import {
  activeProfile,
  checkQuestions,
  checkStatus,
  clearPin,
  createHub,
  createProfile,
  exportTemplateFile,
  hasPin,
  importTemplateFile,
  lanAddress,
  listOwnTemplates,
  loadSettings,
  PhoneGateway,
  PRESET_NAMES,
  PRESETS,
  packKnowledgeMap,
  packReport,
  profileDir,
  readOwnTemplate,
  readProfiles,
  readReviewedPack,
  readSettingsFile,
  renameProfile,
  reportHtml,
  resolveRaceRulesFor,
  type Settings,
  type SettingsMenu,
  Settings as SettingsSchema,
  saveOwnTemplate,
  setActiveProfile,
  setPin,
  settingsFile,
  settingsJsonSchema,
  submitCheck,
  TEMPLATES,
  tryPin,
  weeklyDue,
  weeklyHtml,
  weeklySummary,
} from '@game-learning/hub';
import type { ChainInput } from '@game-learning/live';
import { isRtl, messages } from '@game-learning/locales';
import {
  type Answer,
  HubToClient,
  PROTOCOL_VERSION,
  type StateMessage,
} from '@game-learning/protocol';
import { configDir, DEFAULT_PORT } from '@game-learning/protocol/discovery';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  Notification,
  nativeImage,
  safeStorage,
  screen,
  session,
  shell,
  Tray,
} from 'electron';
import QRCode from 'qrcode';
import WebSocket from 'ws';
import { ASK_IPC, type AskOpen } from '../shared/ask-bridge.ts';
import { IPC, type VoiceConfig } from '../shared/bridge.ts';
import {
  type CheckAnswer,
  HOME_IPC,
  type HomeAction,
  type HomeStatus,
} from '../shared/home-bridge.ts';
import { MAP_IPC, type MapStatus } from '../shared/map-bridge.ts';
import { SETTINGS_IPC } from '../shared/settings-bridge.ts';
import { createAsk } from './ask.ts';
import { gameMayChange, navigationAllowed } from './guards.ts';
import {
  askEveryMinutes,
  installId,
  LiveService,
  liveConfigOf,
  questionsInGame,
  readMemory,
  writeMemory,
} from './live.ts';
import { KeyStore } from './make-pack/key-store.ts';
import { cleanUnfinished, isInside, listMyPacks } from './make-pack/my-packs.ts';
import { setUpMakePack } from './make-pack/window.ts';
import { setUpRace } from './race.ts';
import { reminderDue } from './reminder.ts';
import { setUpReview } from './review/window.ts';
import { startUpdates, type UpdateState } from './updates.ts';
import { registerVoiceScheme, serveVoiceModels, voiceModelsDir } from './voice-models.ts';

/** Log file for play-tests: %APPDATA%/game-learning/logs/app.log (restarted when over 1 MB). */
const logFile = join(configDir(), 'logs', 'app.log');
try {
  mkdirSync(dirname(logFile), { recursive: true });
  if (existsSync(logFile) && statSync(logFile).size > 1_000_000) writeFileSync(logFile, '');
} catch {
  // Logging to a file is a convenience; the app works without it.
}

const log = (message: string) => {
  const line = `[${new Date().toLocaleString()}] ${message}`;
  console.log(line);
  try {
    appendFileSync(logFile, `${line}\n`);
  } catch {
    // ignore
  }
};

/** Where bundled files live: next to the sources in development, in resources/ when installed. */
const resourcesDir = app.isPackaged
  ? process.resourcesPath
  : resolve(app.getAppPath(), 'resources');
/** The example packs that come with the app. */
const examplesDir = app.isPackaged
  ? join(process.resourcesPath, 'packs')
  : resolve(app.getAppPath(), '../../content/examples');
/** The example pack in each app language. */
const EXAMPLE_FOR: Record<'ar' | 'en', string> = { ar: 'arabic-animals', en: 'solar-system' };

/** The example pack for a new player: Arabic on an Arabic Windows, English otherwise. */
function bundledPack(): string {
  return join(examplesDir, EXAMPLE_FOR[app.getLocale().startsWith('ar') ? 'ar' : 'en']);
}

/** The app's language: the uiLanguage setting, or the content pack's language. */
function uiLanguageOf(settings: Settings, packLanguage: string): string {
  return settings.uiLanguage === 'auto' ? packLanguage : settings.uiLanguage;
}

/**
 * The language switch in the main window: the app's windows change language, and a player who
 * studies an example pack (or none chosen yet) also gets the example pack in that language.
 * Their own packs stay as they are.
 */
function switchLanguage(language: 'ar' | 'en', packDirNow: string) {
  saveSetting('uiLanguage', language);
  const onExample =
    !currentSettings().packDir || resolve(packDirNow).startsWith(resolve(examplesDir));
  if (onExample) saveSetting('packDir', join(examplesDir, EXAMPLE_FOR[language]));
  restart(`language switched to ${language}`);
}

// One app at a time. app.quit() would only quit later: the rest of the start-up would still run
// (a second hub on another port, windows, or a start-up stopped halfway). Exit at once.
if (!app.requestSingleInstanceLock()) app.exit(0);
// The overlay loads speech models from glvoice:// (see voice-models.ts); registered before ready.
registerVoiceScheme();
// Lets speech recognition use several CPU threads when there is no usable graphics card.
app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer');
// Opening the app again (Start menu, desktop icon) shows the main window of the running one.
// A .glpack file or a glrace:// join link (Study race) opening the app: open it.
app.on('second-instance', (_event, argv) => {
  const link = argv.find((a) => a.startsWith('glrace://'));
  if (link) raceApp?.offerLink(link);
  const file = packFileArg(argv);
  if (file) void openPackFile(file);
  else openHome();
});
if (app.isPackaged) app.setAsDefaultProtocolClient('glrace');
let raceApp: ReturnType<typeof setUpRace> | undefined;

/** The race part of the main window before the overlay (and the race) are ready. */
function idleRace() {
  const settings = currentSettings();
  return {
    allowed: settings.joinRacesAllowed,
    relay: settings.raceRelayUrl.trim() !== '',
    name: settings.raceName.trim() || activeProfile().name,
    rules: resolveRaceRulesFor(settings),
  };
}

/**
 * Which content pack to study: --pack=<dir>, then GL_PACK, then settings.json, then a default
 * (in development the maintainer's private pack if present; otherwise the bundled example).
 */
function packDir(settings: Settings): string {
  const arg = process.argv.find((a) => a.startsWith('--pack='));
  if (arg) return resolve(arg.slice('--pack='.length));
  if (process.env.GL_PACK) return resolve(process.env.GL_PACK);
  if (settings.packDir) return settings.packDir;
  if (!app.isPackaged) {
    const privatePack = resolve(app.getAppPath(), '../../content/private/yemen-g4-science-1');
    if (existsSync(privatePack)) return privatePack;
  }
  return bundledPack();
}

const isPack = (dir: string) => existsSync(join(dir, 'pack.json'));

/**
 * Saves one setting without touching the others (the player may have edited the file).
 * With `game`, it goes into that game's own settings (games.<id>).
 */
function saveSetting(key: string, value: unknown, remove: string[] = [], game?: string) {
  const file = settingsFile();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    // Missing or broken file: start fresh.
  }
  let target = data;
  if (game) {
    const games = (data.games ?? {}) as Record<string, Record<string, unknown>>;
    games[game] ??= {};
    data.games = games;
    target = games[game];
  }
  for (const k of remove) delete target[k];
  target[key] = value;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

// ─── Games ────────────────────────────────────────────────────────────────────
// Each game can have its own settings (games.<id> in the settings file). The app remembers
// the games it has seen and the last one played, and uses that game's settings at start.

interface KnownGames {
  last?: string;
  games: { id: string; name: string }[];
}

const knownGamesFile = () => join(profileDir(), 'games.json');

function readKnownGames(): KnownGames {
  try {
    const data = JSON.parse(readFileSync(knownGamesFile(), 'utf8')) as KnownGames;
    return { ...(data.last ? { last: data.last } : {}), games: data.games ?? [] };
  } catch {
    return { games: [] };
  }
}

/** Games to offer in the settings window: seen ones and ones with their own settings. */
function gameList(): { id: string; name: string }[] {
  const known = readKnownGames().games;
  const configured = Object.keys((readSettingsFile().games ?? {}) as Record<string, unknown>);
  return [
    ...known,
    ...configured.filter((id) => !known.some((g) => g.id === id)).map((id) => ({ id, name: id })),
  ];
}

/** The game whose settings apply now (the last one played). */
let currentGame: string | undefined;
const currentSettings = () => loadSettings(undefined, log, currentGame);

/** A game connected: remember it; if its settings differ, restart quietly to use them. */
function gameSeen(id: string, name: string) {
  const known = readKnownGames();
  const games = known.games.some((g) => g.id === id)
    ? known.games.map((g) => (g.id === id ? { id, name } : g))
    : [...known.games, { id, name }];
  try {
    mkdirSync(dirname(knownGamesFile()), { recursive: true });
    writeFileSync(knownGamesFile(), `${JSON.stringify({ last: id, games }, null, 2)}\n`);
  } catch (error) {
    log(`could not remember the game: ${String(error)}`);
  }
  if (id === currentGame) return;
  const before = JSON.stringify(currentSettings());
  currentGame = id;
  if (JSON.stringify(currentSettings()) !== before) applySettings(`settings for ${name}`, true);
}

/** The game's own settings exist: changes from its menu go there. */
const hasOwnSettings = (game: string | undefined) =>
  game !== undefined &&
  Object.hasOwn((readSettingsFile().games ?? {}) as Record<string, unknown>, game);

/** Every setting some template (built-in or own) decides. */
function templateKeys(): string[] {
  const own = listOwnTemplates().flatMap((t) => Object.keys(readOwnTemplate(t.id)?.settings ?? {}));
  return [...new Set([...Object.values(PRESETS).flatMap((p) => Object.keys(p)), ...own])];
}

/** Built-in and own templates, with their names in the UI language. */
function templateList(language: string): { id: string; name: string; description: string }[] {
  const lang = language.startsWith('ar') ? 'ar' : 'en';
  return [
    ...PRESET_NAMES.map((id) => ({
      id,
      name: TEMPLATES[id].name[lang],
      description: TEMPLATES[id].description[lang],
    })),
    ...listOwnTemplates().map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description ?? '',
    })),
  ];
}

/** Switches template; clears the values templates decide so the new one takes effect. */
function choosePreset(name: string) {
  saveSetting('preset', name, templateKeys());
  applySettings(`template chosen: ${name}`);
}

async function choosePack() {
  const result = await dialog.showOpenDialog({
    title: 'Choose a content pack folder (it contains pack.json)',
    properties: ['openDirectory'],
  });
  const dir = result.filePaths[0];
  if (result.canceled || !dir) return;
  if (!isPack(dir)) {
    dialog.showErrorBox('Not a content pack', `There is no pack.json in:\n${dir}`);
    return;
  }
  saveSetting('packDir', dir);
  log(`pack chosen: ${dir}; restarting`);
  app.relaunch();
  app.exit(0);
}

// ── One-file packs (.glpack): share a pack as one file, open one with a double click ──

const packsRoot = () => join(configDir(), 'packs');
const isArabic = () =>
  (homeInfo?.language ?? currentSettings().uiLanguage ?? 'en').startsWith('ar');
const say = (ar: string, en: string) => (isArabic() ? ar : en);

/** "Share this pack": saves the pack being studied as one .glpack file. */
async function sharePack() {
  const dir = homeInfo?.packDir;
  if (!dir) return;
  let id = 'pack';
  try {
    id = (JSON.parse(readFileSync(join(dir, 'pack.json'), 'utf8')) as { id?: string }).id ?? id;
  } catch {
    // Keep the default name.
  }
  const result = await dialog.showSaveDialog({
    title: say('احفظ الحزمة في ملف واحد', 'Save the pack as one file'),
    defaultPath: join(app.getPath('documents'), `${id}${BUNDLE_EXTENSION}`),
    filters: [{ name: say('حزمة Game Learning', 'Game Learning pack'), extensions: ['glpack'] }],
  });
  if (result.canceled || !result.filePath) return;
  writeFileSync(result.filePath, bundlePack(dir));
  log(`pack shared as ${result.filePath}`);
  shell.showItemInFolder(result.filePath);
}

/**
 * "Open a pack file" (or a double click on a .glpack): checks it, installs it in
 * <config>/packs/<id> and studies it. Refused while a PIN locks the settings.
 */
async function openPackFile(path?: string) {
  if (hasPin()) {
    dialog.showErrorBox(
      say('الإعدادات مقفلة', 'Settings are locked'),
      say(
        'اطلب من وليّ الأمر فتح القفل لتغيير الحزمة.',
        'Ask a parent to unlock to change the pack.',
      ),
    );
    return;
  }
  let file = path;
  if (!file) {
    const result = await dialog.showOpenDialog({
      title: say('افتح ملف حزمة', 'Open a pack file'),
      properties: ['openFile'],
      filters: [{ name: say('حزمة Game Learning', 'Game Learning pack'), extensions: ['glpack'] }],
    });
    file = result.filePaths[0];
    if (result.canceled || !file) return;
  }
  try {
    const bytes = readFileSync(file);
    let installed: ReturnType<typeof installBundle>;
    try {
      installed = installBundle(bytes, packsRoot());
    } catch (error) {
      if (!(error instanceof BundleExistsError)) throw error;
      const title = error.manifest.title;
      const replace = await dialog.showMessageBox({
        type: 'warning',
        buttons: [say('استبدلها', 'Replace it'), say('إلغاء', 'Cancel')],
        defaultId: 1,
        cancelId: 1,
        title: 'Game Learning',
        message: say(
          `الحزمة «${title}» موجودة على هذا الجهاز.`,
          `The pack "${title}" is already on this PC.`,
        ),
        detail: say(
          'استبدالها يحذف النسخة الموجودة (ومراجعتها إن وُجدت). يبقى تقدّمك.',
          'Replacing it deletes the copy that is there (and its review, if any). Your progress stays.',
        ),
      });
      if (replace.response !== 0) return;
      installed = installBundle(bytes, packsRoot(), { replace: true });
    }
    const answer = await dialog.showMessageBox({
      type: 'question',
      buttons: [say('ادرسها الآن', 'Study it now'), say('لاحقًا', 'Later')],
      defaultId: 0,
      cancelId: 1,
      title: 'Game Learning',
      message: say(
        `تمت إضافة الحزمة «${installed.manifest.title}».`,
        `The pack "${installed.manifest.title}" was added.`,
      ),
      detail: say('يُعاد تشغيل التطبيق لتبديل الحزمة.', 'The app restarts to switch packs.'),
    });
    log(`pack file opened: ${installed.manifest.id} → ${installed.dir}`);
    if (answer.response === 0) {
      saveSetting('packDir', installed.dir);
      restart(`pack file ${installed.manifest.id} chosen`);
    }
  } catch (error) {
    const reason = error instanceof BundleError ? error.message : String(error);
    log(`pack file refused: ${reason}`);
    dialog.showErrorBox(say('تعذّر فتح ملف الحزمة', 'Could not open the pack file'), reason);
  }
}

/** A .glpack in the command line (a double click on the file, or "Open with"). */
const packFileArg = (argv: readonly string[]) =>
  argv.find((a) => a.toLowerCase().endsWith(BUNDLE_EXTENSION) && existsSync(a));

let weeklyWindow: BrowserWindow | undefined;

/** The weekly summary (tray, or once a week by itself). Stays on this PC. */
async function showWeekly(running: Awaited<ReturnType<typeof createHub>>, onlyIfActive = false) {
  running.flushProgress();
  const summary = await weeklySummary(running.packDir, { dailyGoal: currentSettings().dailyGoal });
  if (onlyIfActive && summary.asked === 0 && summary.playMinutes === 0) return;
  const html = weeklyHtml(summary, running.manifest.language);
  if (!weeklyWindow || weeklyWindow.isDestroyed()) {
    weeklyWindow = new BrowserWindow({
      width: 760,
      height: 720,
      autoHideMenuBar: true,
      backgroundColor: '#14161c',
      webPreferences: { sandbox: true, contextIsolation: true, javascript: false },
    });
  }
  await weeklyWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  weeklyWindow.show();
}

let openWeekly = () => {};

let tray: Tray | undefined;
let toggleXp = () => {};
let openReport = () => {};
let reportWindow: BrowserWindow | undefined;

/** "My progress": the report of the pack being studied, in a normal window (no scripts). */
async function showReport(running: Awaited<ReturnType<typeof createHub>>) {
  running.flushProgress();
  const settings = currentSettings();
  const report = await packReport(running.packDir, undefined, {
    dailyGoal: settings.dailyGoal,
    reviewSize: settings.streakShields ? settings.reviewQuestions : 0,
  });
  const html = reportHtml(report, {
    title: running.manifest.title,
    language: running.manifest.language,
    player: activeProfile().name,
  });
  if (!reportWindow || reportWindow.isDestroyed()) {
    reportWindow = new BrowserWindow({
      width: 900,
      height: 720,
      autoHideMenuBar: true,
      backgroundColor: '#14161c',
      webPreferences: { sandbox: true, contextIsolation: true, javascript: false },
    });
  }
  await reportWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  reportWindow.show();
  reportWindow.focus();
}

// ─── Knowledge map ──────────────────────────────────────────────────────────────
// The pack drawn as a game map (core's buildKnowledgeMap). "Practise this area" asks the hub to
// prefer that lesson's facts at the next questions.

let openMap = () => {};
let mapWindow: BrowserWindow | undefined;
let mapRunning: Awaited<ReturnType<typeof createHub>> | undefined;
let practiseArea: { areaId: string; title: string } | undefined;

async function mapStatus(): Promise<MapStatus> {
  const running = mapRunning;
  if (!running) throw new Error('the hub is not running');
  running.flushProgress();
  const settings = currentSettings();
  const language = homeInfo?.language ?? running.manifest.language;
  const map = await packKnowledgeMap(running.packDir, undefined, {
    mirror: isRtl(language),
  });
  // Practice ends by itself once each fact was asked.
  const practising = running.practising();
  if (practising.length === 0) practiseArea = undefined;
  // After a restart the hub still practises (saved with the progress): find the area again.
  if (!practiseArea && practising.length > 0) {
    const area = map.areas.find((a) => a.rooms.some((r) => practising.includes(r.id)));
    if (area) practiseArea = { areaId: area.id, title: area.title };
  }
  return {
    language,
    title: running.manifest.title,
    map,
    practising: practiseArea ?? null,
    highContrast: settings.highContrast,
    reduceMotion: settings.reduceMotion,
    now: new Date().toISOString(),
  };
}

/** The overlay's question card says which area is being practised. */
let sendPractising = (_area: string | null) => {};

/** Works out the practised area (also after a restart) and tells the overlay. */
async function syncPractising() {
  if (!mapRunning) return;
  try {
    await mapStatus(); // ends a finished practice, finds the area after a restart
  } catch (error) {
    log(`practice check failed: ${String(error)}`);
  }
  sendPractising(practiseArea?.title ?? null);
}

/** An answer was graded: an open map draws it at once (the progress is saved first). */
function mapChanged() {
  // After the engine's own work for this answer: a practice may have just ended.
  setTimeout(() => void syncPractising(), 50);
  if (!mapWindow || mapWindow.isDestroyed() || !mapRunning) return;
  const window = mapWindow;
  // After the engine's own work for this answer (the progress store saves it).
  setTimeout(() => {
    void mapStatus()
      .then((status) => {
        if (!window.isDestroyed()) window.webContents.send(MAP_IPC.changed, status);
      })
      .catch((error) => log(`map refresh failed: ${String(error)}`));
  }, 50);
}

function registerMapHandlers() {
  ipcMain.handle(MAP_IPC.status, () => mapStatus());
  ipcMain.handle(MAP_IPC.practise, async (_e, areaId: unknown) => {
    const status = await mapStatus();
    const area = status.map.areas.find((a) => a.id === areaId);
    if (area && mapRunning) {
      const facts = mapRunning.practise(area.rooms.map((r) => r.id));
      practiseArea = facts.length > 0 ? { areaId: area.id, title: area.title } : undefined;
      log(`practising area ${area.id} (${facts.length} facts)`);
    }
    sendPractising(practiseArea?.title ?? null);
    return mapStatus();
  });
  ipcMain.handle(MAP_IPC.stop, () => {
    mapRunning?.practise([]);
    practiseArea = undefined;
    sendPractising(null);
    return mapStatus();
  });
}

function showMap() {
  if (mapWindow && !mapWindow.isDestroyed()) {
    if (mapWindow.isMinimized()) mapWindow.restore();
    mapWindow.show();
    mapWindow.focus();
    return;
  }
  mapWindow = new BrowserWindow({
    width: 1120,
    height: 780,
    autoHideMenuBar: true,
    backgroundColor: '#14161c',
    title: 'Game Learning: Knowledge map',
    icon: join(resourcesDir, 'tray.png'),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/map.cjs'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  scaleText(mapWindow);
  if (process.env.ELECTRON_RENDERER_URL) {
    void mapWindow.loadURL(`${process.env.ELECTRON_RENDERER_URL}/knowledge-map.html`);
  } else {
    void mapWindow.loadFile(join(import.meta.dirname, '../renderer/knowledge-map.html'));
  }
}

// ─── Main window ────────────────────────────────────────────────────────────────
// The app runs next to the game (tray icon + overlay); this window is its front door:
// status, player, template, and every action. Closing it keeps the app running.

let homeWindow: BrowserWindow | undefined;
let updateState: UpdateState = {};
let installUpdate = () => {};
let latestState: StateMessage | undefined;
let homeInfo:
  | {
      language: string;
      pack: { title: string; questions: number; review?: ReviewBadge };
      lessons: { id: string; title: string }[];
      preset: string;
      /** Folder of the pack being studied. */
      packDir: string;
    }
  | undefined;

function homeStatus(): HomeStatus {
  const profiles = readProfiles();
  const language = homeInfo?.language ?? 'en';
  return {
    version: app.getVersion(),
    language,
    players: profiles.profiles,
    activePlayer: profiles.active,
    pack: homeInfo?.pack ?? { title: '', questions: 0 },
    game: latestState?.games[0]?.gameName ?? null,
    xp: latestState?.xp ?? 0,
    streak: latestState?.streak ?? 0,
    ...(latestState?.today ? { today: latestState.today } : {}),
    ...(latestState?.daily ? { daily: latestState.daily } : {}),
    locked: hasPin(),
    templates: templateList(language),
    lessons: homeInfo?.lessons ?? [],
    focusLesson: currentSettings().focusLesson,
    preset: homeInfo?.preset ?? 'gentle',
    phones: phones?.pairedPhones ?? 0,
    ...(updateState.ready ? { updateReady: updateState.ready } : {}),
    myPacks: listMyPacks(myPacksDir()).map((p) => ({
      dir: p.dir,
      title: p.title,
      questions: p.questions,
      current: resolve(p.dir) === resolve(homeInfo?.packDir ?? ''),
      ...(p.review ? { review: p.review } : {}),
    })),
    ...(gameLink ? { connect: gameLink } : {}),
    ask: {
      hotkey: shownHotkey(askSettings.askHotkey),
      reduceMotion: currentSettings().reduceMotion,
    },
    race: raceApp?.status() ?? idleRace(),
  };
}

// ─── Make a pack from my notes ─────────────────────────────────────────────────
// Packs made from the player's notes live in <config>/packs/<id>/; the Gemini key is stored
// encrypted in its own file (see make-pack/key-store.ts), never in settings.json.

const myPacksDir = () => join(configDir(), 'packs');
let openMakePack = () => {};
let openReview = () => {};

/** The review of the studied pack changed: show its new badge in the main window. */
function reviewChanged() {
  const dir = homeInfo?.packDir;
  if (!dir) return;
  void readReviewedPack(dir)
    .then((pack) => {
      if (homeInfo) homeInfo = { ...homeInfo, pack: { ...homeInfo.pack, review: pack.badge } };
      pushHome();
    })
    .catch((error) => log(`review: ${String(error)}`));
}
let openTranslatePack = () => {};

/** Studies a pack: the pack folder is a restart setting. */
function studyPack(dir: string) {
  saveSetting('packDir', dir);
  restart(`pack chosen: ${dir}`);
}

/** Port and token for games that connect by hand (Luanti's /gl_connect). */
let gameLink: { port: number; token: string } | undefined;

/**
 * The hub's pairing token, kept between app starts, so a game set up once with /gl_connect
 * (Luanti) still connects after a restart. Any program of this user can already read hub.json
 * in the same folder, so keeping it adds no new reader. A missing or broken file gets a new one.
 */
function hubToken(): string {
  const file = join(configDir(), 'hub-token');
  try {
    const saved = readFileSync(file, 'utf8').trim();
    if (/^[a-f0-9]{48}$/.test(saved)) return saved;
  } catch {
    // No token yet.
  }
  const token = randomBytes(24).toString('hex');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, token);
  return token;
}

/** Text size and the readable font (settings textScale, readableFont) for an app window. */
const READABLE_FONT_CSS =
  'body, button, input, select, .stage { font-family: "Atkinson Hyperlegible", "Noto Sans Arabic", sans-serif; }';

function scaleText(win: BrowserWindow) {
  win.webContents.on('did-finish-load', () => {
    const settings = currentSettings();
    win.webContents.setZoomFactor(settings.textScale);
    if (settings.readableFont) void win.webContents.insertCSS(READABLE_FONT_CSS);
  });
}

function pushHome() {
  if (homeWindow && !homeWindow.isDestroyed()) {
    homeWindow.webContents.send(HOME_IPC.changed, homeStatus());
  }
}

function openHome() {
  if (!app.isReady() || !homeInfo) return;
  if (homeWindow && !homeWindow.isDestroyed()) {
    if (homeWindow.isMinimized()) homeWindow.restore();
    homeWindow.show();
    homeWindow.focus();
    return;
  }
  homeWindow = new BrowserWindow({
    width: 720,
    height: 840,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#14161c',
    title: 'Game Learning',
    icon: join(resourcesDir, 'tray.png'),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/home.cjs'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  scaleText(homeWindow);
  // Always come up restored and in front (Windows may start it minimized or behind).
  homeWindow.once('ready-to-show', () => {
    if (homeWindow?.isMinimized()) homeWindow.restore();
    homeWindow?.show();
    homeWindow?.focus();
  });
  if (process.env.ELECTRON_RENDERER_URL) {
    void homeWindow.loadURL(`${process.env.ELECTRON_RENDERER_URL}/home.html`);
  } else {
    void homeWindow.loadFile(join(import.meta.dirname, '../renderer/home.html'));
  }
}

/** The app's own connection to the hub (the overlay's); the main window's daily review uses it. */
let hubSocket: WebSocket | undefined;

function sendToHub(message: Record<string, unknown>) {
  if (hubSocket?.readyState === WebSocket.OPEN) hubSocket.send(JSON.stringify(message));
}

function registerHomeHandlers() {
  ipcMain.handle(HOME_IPC.status, () => homeStatus());
  // The learning check (packages/hub/src/check.ts): results stay in this player's folder.
  ipcMain.handle(HOME_IPC.checkStatus, () => checkStatus(homeInfo?.packDir ?? ''));
  ipcMain.handle(HOME_IPC.checkQuestions, () => checkQuestions(homeInfo?.packDir ?? ''));
  ipcMain.handle(HOME_IPC.checkSubmit, async (_e, answers: CheckAnswer[]) => {
    const done = await submitCheck(homeInfo?.packDir ?? '', Array.isArray(answers) ? answers : []);
    log(`learning check: ${done.result.right}/${done.result.total}`);
    return done;
  });
  ipcMain.handle(HOME_IPC.dailyAsk, () => sendToHub({ type: 'daily.ask' }));
  ipcMain.handle(HOME_IPC.dailyAnswer, (_e, id: string, answer: Answer) =>
    sendToHub({ type: 'daily.answer', id: String(id), answer }),
  );
  ipcMain.handle(HOME_IPC.act, (_e, action: HomeAction, value?: string) => {
    const language = homeInfo?.language ?? 'en';
    const lockedOut =
      hasPin() &&
      [
        'player',
        'template',
        'focus',
        'choosePack',
        'openPackFile',
        'makePack',
        'translatePack',
        'usePack',
        'phone',
      ].includes(action);
    if (lockedOut) return;
    if (action.startsWith('race'))
      return raceApp?.act(action as Parameters<typeof raceApp.act>[0], value);
    switch (action) {
      case 'settings':
        return openSettings(language);
      case 'progress':
        return openReport();
      case 'map':
        return openMap();
      case 'weekly':
        return openWeekly();
      case 'phone':
        return void connectPhone(language);
      case 'choosePack':
        return void choosePack();
      case 'sharePack':
        return void sharePack();
      case 'openPackFile':
        return void openPackFile();
      case 'makePack':
        return openMakePack();
      case 'review':
        // The review window asks for the PIN itself when one is set.
        return openReview();
      case 'translatePack':
        return openTranslatePack();
      case 'usePack':
        // Only packs made on this PC, from the list the main window shows.
        if (value && isInside(myPacksDir(), value) && isPack(value)) {
          if (resolve(value) !== resolve(homeInfo?.packDir ?? '')) studyPack(value);
        }
        return;
      case 'openLog':
        return void shell.openPath(logFile);
      case 'copyConnect':
        if (gameLink) clipboard.writeText(`/gl_connect ${gameLink.port} ${gameLink.token}`);
        return;
      case 'quit':
        return app.quit();
      case 'language':
        if ((value === 'ar' || value === 'en') && value !== language) {
          switchLanguage(value, homeInfo?.packDir ?? '');
        }
        return;
      case 'player':
        if (value && value !== readProfiles().active) {
          setActiveProfile(value);
          restart(`player switched to ${value}`);
        }
        return;
      case 'installUpdate':
        return installUpdate();
      case 'focus':
        saveSetting('focusLesson', value ?? '');
        applySettings(`focus: ${value || 'all lessons'}`);
        return;
      case 'template':
        if (value && value !== homeInfo?.preset) choosePreset(value);
        return;
    }
  });
}

let gameMenuRestart: NodeJS.Timeout | undefined;

/**
 * Settings in a game's own options menu (Hollow Knight: Options → Mods → Game Learning).
 * Each change is saved at once; the app restarts a few seconds after the last one (the game
 * reconnects by itself). Refused while a PIN locks the settings.
 */
const gameSettingsMenu: SettingsMenu = {
  values: () => ({ ...currentSettings() }),
  locked: () => !settingsAllowed(),
  set(key, value) {
    if (!settingsAllowed() || !gameMayChange(key)) return false;
    if (key === 'preset') {
      const known = [...PRESET_NAMES, ...listOwnTemplates().map((t) => t.id)];
      if (typeof value !== 'string' || !known.includes(value)) return false;
      const game = hasOwnSettings(currentGame) ? currentGame : undefined;
      saveSetting('preset', value, templateKeys(), game);
    } else {
      const field = (
        SettingsSchema.shape as Record<string, { safeParse(v: unknown): { success: boolean } }>
      )[key];
      if (!field?.safeParse(value).success || key === 'games') return false;
      saveSetting(key, value, [], hasOwnSettings(currentGame) ? currentGame : undefined);
    }
    log(`setting ${key} = ${JSON.stringify(value)} from the game menu`);
    clearTimeout(gameMenuRestart);
    gameMenuRestart = setTimeout(() => applySettings('settings changed in the game', true), 1500);
    return true;
  },
};

/** Settings that only take effect after a restart (a new pack, new windows, how the game connects). */
const RESTART_KEYS = ['packDir', 'uiLanguage', 'questionScreen', 'readableFont'] as const;

/**
 * Applies the saved settings: live when possible (issue #97), so the game stays connected and
 * nothing reloads; a restart only when a RESTART_KEYS setting changed. Until the app has
 * started, it restarts.
 */
let applySettings = (reason: string, quiet = false) => restart(reason, quiet);

/** Restarts the app; `quiet`: come back without opening the main window (e.g. mid-game). */
function restart(reason: string, quiet = false) {
  log(`${reason}; restarting`);
  const args = process.argv.slice(1).filter((a) => a !== '--background');
  app.relaunch({ args: quiet ? [...args, '--background'] : args });
  app.exit(0);
}

let settingsWindow: BrowserWindow | undefined;
let phones: PhoneGateway | undefined;
let phoneWindow: BrowserWindow | undefined;

/** "Connect a phone": starts the phone gateway if needed and shows a one-time QR code. */
async function connectPhone(language: string) {
  const text = messages(language).phone.pairing;
  const address = lanAddress();
  if (!phones) return;
  if (!address) {
    dialog.showErrorBox(text.title, text.noWifi);
    return;
  }
  await phones.start();
  const url = phones.pairingUrl(phones.newPairingCode(), address);
  const qr = await QRCode.toDataURL(url, { margin: 1, width: 320 });
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const dir = language.startsWith('ar') ? 'rtl' : 'ltr';
  const html = `<!doctype html><html dir="${dir}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${esc(text.title)}</title><style>body{font-family:system-ui,'Segoe UI',Tahoma,sans-serif;background:#14161c;color:#eef0f4;margin:20px;text-align:center}
img{background:#fff;padding:10px;border-radius:12px}ol{text-align:start;line-height:1.7}small{color:#a7adbb;display:block;margin-top:6px;word-break:break-all}</style></head>
<body><h2>${esc(text.title)}</h2><img src="${qr}" alt="QR"><small>${esc(url)}</small>
<ol>${text.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol><small>${esc(text.valid)}</small><small>${esc(text.firewall)}</small></body></html>`;
  if (!phoneWindow || phoneWindow.isDestroyed()) {
    phoneWindow = new BrowserWindow({
      width: 460,
      height: 720,
      autoHideMenuBar: true,
      backgroundColor: '#14161c',
      webPreferences: { sandbox: true, contextIsolation: true, javascript: false },
    });
  }
  await phoneWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  phoneWindow.show();
}

/** The settings window: a form generated from the settings schema, plus players (profiles). */
function openSettings(language: string) {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 820,
    height: 860,
    autoHideMenuBar: true,
    backgroundColor: '#14161c',
    title: 'Game Learning: Settings',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/settings.cjs'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  settingsLanguage = language;
  scaleText(settingsWindow);
  settingsWindow.on('closed', () => {
    unlocked = false;
  });
  if (process.env.ELECTRON_RENDERER_URL) {
    void settingsWindow.loadURL(`${process.env.ELECTRON_RENDERER_URL}/settings.html`);
  } else {
    void settingsWindow.loadFile(join(import.meta.dirname, '../renderer/settings.html'));
  }
}

let settingsLanguage = 'en';

/** Unlocked in this session (after the right PIN in the settings window). */
let unlocked = false;
const settingsAllowed = () => !hasPin() || unlocked;

/** Like ipcMain.handle, but refuses while the settings are locked. */
function handleGuarded<Args extends unknown[]>(
  channel: string,
  handler: (event: Electron.IpcMainInvokeEvent, ...args: Args) => unknown,
) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!settingsAllowed()) throw new Error('Settings are locked');
    // Arguments come from our own sandboxed settings page (no remote content is loaded there).
    return handler(event, ...(args as Args));
  });
}

function registerSettingsHandlers() {
  ipcMain.handle(SETTINGS_IPC.status, () => ({
    locked: !settingsAllowed(),
    hasPin: hasPin(),
    language: settingsLanguage,
  }));
  const liveKeyStore = (kind: unknown) => (kind === 'groq' ? groqKeys : geminiKeys);
  ipcMain.handle(SETTINGS_IPC.liveKeys, () => ({
    gemini: geminiKeys.source(),
    groq: groqKeys.source(),
  }));
  handleGuarded(SETTINGS_IPC.saveLiveKey, (_e, kind: unknown, key: unknown) =>
    liveKeyStore(kind).save(String(key)),
  );
  handleGuarded(SETTINGS_IPC.clearLiveKey, (_e, kind: unknown) => liveKeyStore(kind).clear());
  ipcMain.handle(SETTINGS_IPC.liveSessionsLeft, () => live.sessionsLeft());
  handleGuarded(SETTINGS_IPC.forgetLiveMemory, () => {
    writeMemory(memoryFile(), undefined);
    // The overlay starts over with the empty memory (it would save its copy back otherwise).
    reloadLive();
    log('live voice: the companion forgot what it remembered');
  });
  ipcMain.handle(SETTINGS_IPC.unlock, (_e, pin: string) => {
    const result = tryPin(String(pin));
    unlocked = result.ok;
    if (!result.ok)
      log(
        `settings: wrong PIN${result.waitSeconds ? `; next try in ${result.waitSeconds} s` : ''}`,
      );
    return result;
  });
  handleGuarded(SETTINGS_IPC.setPin, (_e, pin: string) => {
    setPin(String(pin));
    restart('settings PIN set');
  });
  handleGuarded(SETTINGS_IPC.clearPin, () => {
    clearPin();
    restart('settings PIN removed');
  });
  handleGuarded(SETTINGS_IPC.load, (_e, game?: string) => ({
    schema: settingsJsonSchema(),
    effective: loadSettings(undefined, log, game || undefined),
    written: game
      ? (((readSettingsFile().games ?? {}) as Record<string, Record<string, unknown>>)[game] ?? {})
      : readSettingsFile(),
    games: gameList(),
    game: game || null,
    presets: {
      ...PRESETS,
      ...Object.fromEntries(
        listOwnTemplates().map((t) => [t.id, readOwnTemplate(t.id)?.settings ?? {}]),
      ),
    },
    templates: templateList(settingsLanguage).map((t) => ({
      ...t,
      own: t.id.startsWith('my-'),
    })),
    profiles: readProfiles(),
    language: settingsLanguage,
  }));
  handleGuarded(
    SETTINGS_IPC.save,
    (_e, values: Record<string, unknown>, removeKeys: string[], game?: string) => {
      const file = settingsFile();
      const data = readSettingsFile(file);
      let target = data;
      if (game) {
        const games = (data.games ?? {}) as Record<string, Record<string, unknown>>;
        games[game] ??= {};
        data.games = games;
        target = games[game];
      }
      for (const key of removeKeys) delete target[key];
      const { games: _ignored, ...rest } = values;
      Object.assign(target, rest);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
      applySettings('settings saved');
    },
  );
  handleGuarded(SETTINGS_IPC.clearGame, (_e, game: string) => {
    const file = settingsFile();
    const data = readSettingsFile(file);
    const games = (data.games ?? {}) as Record<string, unknown>;
    delete games[game];
    if (Object.keys(games).length === 0) delete data.games;
    else data.games = games;
    writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
    applySettings(`settings for ${game} removed`);
  });
  handleGuarded(SETTINGS_IPC.choosePack, async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory'] });
    const dir = result.filePaths[0];
    if (result.canceled || !dir) return undefined;
    if (!isPack(dir)) {
      dialog.showErrorBox('Not a content pack', `There is no pack.json in:\n${dir}`);
      return undefined;
    }
    return dir;
  });
  handleGuarded(SETTINGS_IPC.switchProfile, (_e, id: string) => {
    setActiveProfile(id);
    restart(`player switched to ${id}`);
  });
  handleGuarded(SETTINGS_IPC.createProfile, (_e, name: string) => {
    const profile = createProfile(name, true);
    restart(`new player ${profile.id}`);
  });
  handleGuarded(SETTINGS_IPC.renameProfile, (_e, id: string, name: string) =>
    renameProfile(id, name),
  );
  handleGuarded(SETTINGS_IPC.saveTemplate, (_e, name: string, values: Record<string, unknown>) =>
    saveOwnTemplate(name, values),
  );
  ipcMain.handle(SETTINGS_IPC.exportTemplate, async (_e, id: string) => {
    const result = await dialog.showSaveDialog({
      defaultPath: `${id}.json`,
      filters: [{ name: 'Settings template', extensions: ['json'] }],
    });
    if (!result.canceled && result.filePath) exportTemplateFile(id, result.filePath);
  });
  handleGuarded(SETTINGS_IPC.importTemplate, async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'Settings template', extensions: ['json'] }],
    });
    const file = result.filePaths[0];
    if (result.canceled || !file) return undefined;
    try {
      return importTemplateFile(file);
    } catch (error) {
      dialog.showErrorBox('Template', String(error).replace(/^Error: /, ''));
      return undefined;
    }
  });
}

function createTray(packTitle: string, preset: string, language: string) {
  // A parent's PIN locks everything that changes what or how the player studies.
  const locked = hasPin();
  tray?.destroy();
  tray = new Tray(nativeImage.createFromPath(join(resourcesDir, 'tray.png')));
  const profiles = readProfiles();
  const player = activeProfile().name;
  tray.setToolTip(`Game Learning: ${packTitle} (${player})`);
  tray.on('click', () => openHome());
  tray.on('double-click', () => openHome());
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `Game Learning ${app.getVersion()}`, enabled: false },
      { label: `Studying: ${packTitle}`, enabled: false },
      { type: 'separator' },
      { label: 'Open Game Learning', click: () => openHome() },
      { label: 'My progress…', click: () => openReport() },
      { label: 'Knowledge map…', click: () => openMap() },
      { label: 'Weekly summary…', click: () => openWeekly() },
      { label: locked ? 'Settings… 🔒' : 'Settings…', click: () => openSettings(language) },
      {
        label: 'Phone as answer pad',
        enabled: !locked,
        submenu: [
          { label: 'Connect a phone…', click: () => void connectPhone(language) },
          {
            label: 'Forget all phones',
            enabled: (phones?.pairedPhones ?? 0) > 0,
            click: () =>
              void phones
                ?.forgetAll()
                .then(() => phones?.stop())
                .then(() => log('phones forgotten')),
          },
        ],
      },
      {
        label: `Player: ${player}`,
        enabled: !locked,
        submenu: [
          ...profiles.profiles.map((p) => ({
            label: p.name,
            type: 'radio' as const,
            checked: p.id === profiles.active,
            click: () => {
              if (p.id !== profiles.active) {
                setActiveProfile(p.id);
                restart(`player switched to ${p.id}`);
              }
            },
          })),
          { type: 'separator' as const },
          { label: 'Add or rename players…', click: () => openSettings(language) },
        ],
      },
      { label: 'Choose content pack…', enabled: !locked, click: () => void choosePack() },
      { label: 'Make a pack from my notes…', enabled: !locked, click: () => openMakePack() },
      { label: locked ? 'Review this pack… 🔒' : 'Review this pack…', click: () => openReview() },
      { label: 'Translate a pack…', enabled: !locked, click: () => openTranslatePack() },
      {
        label: 'Template',
        enabled: !locked,
        submenu: templateList(language).map((t) => ({
          label: t.name,
          toolTip: t.description,
          type: 'radio' as const,
          checked: t.id === preset,
          click: () => {
            if (t.id !== preset) choosePreset(t.id);
          },
        })),
      },
      {
        label: 'Open settings file (advanced)',
        enabled: !locked,
        click: () => void shell.openPath(settingsFile()),
      },
      { label: 'Open log', click: () => void shell.openPath(logFile) },
      { type: 'separator' },
      { label: 'Hide / show XP badge (Ctrl+Shift+H)', click: () => toggleXp() },
      { label: 'Quit (Ctrl+Shift+Q)', click: () => app.quit() },
    ]),
  );
}

function createOverlay(): BrowserWindow {
  const { bounds } = screen.getPrimaryDisplay();
  const win = new BrowserWindow({
    ...bounds,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    hasShadow: false,
    focusable: false, // never steal keyboard focus from the game
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      // Questions are read aloud as soon as they appear, without a click first.
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'));
  return win;
}

/** The overlay is one ordinary protocol client of the hub, exactly like a phone UI would be. */
function connectClient(port: number, token: string, overlay: BrowserWindow) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/`);
  socket.on('open', () =>
    socket.send(
      JSON.stringify({
        type: 'hello',
        protocol: PROTOCOL_VERSION,
        role: 'client',
        token,
        client: { id: 'desktop-overlay', name: 'Desktop overlay', version: app.getVersion() },
      }),
    ),
  );
  hubSocket = socket;
  socket.on('message', (raw) => {
    const message = HubToClient.safeParse(JSON.parse(String(raw)));
    if (!message.success) return;
    // The daily review is for the main window (it asked), not the overlay.
    if (message.data.type === 'daily.question' || message.data.type === 'daily.feedback') {
      if (homeWindow && !homeWindow.isDestroyed()) {
        homeWindow.webContents.send(HOME_IPC.daily, message.data);
      }
      return;
    }
    overlay.webContents.send(IPC.message, message.data);
    if (message.data.type === 'state') {
      latestState = message.data;
      pushHome();
      const game = message.data.games[0];
      if (game) gameSeen(game.integrationId, game.gameName);
    }
  });
  ipcMain.on(IPC.answer, (_e, challengeId: string, answer: Answer, sure?: boolean) =>
    socket.send(
      JSON.stringify({ type: 'answer', challengeId, answer, ...(sure === true ? { sure } : {}) }),
    ),
  );
  ipcMain.on(IPC.dismiss, (_e, challengeId: string) =>
    socket.send(JSON.stringify({ type: 'dismiss', challengeId })),
  );
  ipcMain.on(IPC.lessonDone, (_e, lessonId: string) =>
    socket.send(JSON.stringify({ type: 'lesson.done', lessonId })),
  );
  ipcMain.on(IPC.skipBreak, (_e, breakId: string) =>
    socket.send(JSON.stringify({ type: 'break.skip', breakId })),
  );
  ipcMain.on(IPC.hint, (_e, challengeId: string) =>
    socket.send(JSON.stringify({ type: 'hint.request', challengeId })),
  );
  ipcMain.on(IPC.companionVoice, (_e, voice: unknown) => {
    const v = (voice ?? {}) as { speaking?: unknown; listening?: unknown };
    socket.send(
      JSON.stringify({
        type: 'companion.voice',
        speaking: v.speaking === true,
        listening: v.listening === true,
      }),
    );
  });
  ipcMain.on(IPC.bonus, (_e, size: unknown, reason: unknown) => {
    if (size !== 'small' && size !== 'big') return;
    const why = typeof reason === 'string' ? reason.slice(0, 200) : '';
    socket.send(JSON.stringify({ type: 'companion.bonus', size, reason: why }));
  });
  ipcMain.on(IPC.request, (_e, what: unknown, prompt: unknown) => {
    if (what === 'question' || what === 'lesson') {
      const again = typeof prompt === 'string' && prompt ? { prompt: prompt.slice(0, 500) } : {};
      socket.send(JSON.stringify({ type: 'request', what, ...again }));
    }
  });
  return socket;
}

// Up to 6: ordering questions can have six items. H asks for a hint (sent as key 0).
const ANSWER_KEYS = ['1', '2', '3', '4', '5', '6', 'H'];
let typing = false;

/**
 * Typed answers need real keyboard focus. The overlay is normally unfocusable so it never
 * steals the game's keys; while the player types, it takes focus and the number hotkeys pause.
 */
function setKeyboard(overlay: BrowserWindow, on: boolean) {
  typing = on;
  overlay.setFocusable(on);
  if (on) {
    for (const key of ANSWER_KEYS) globalShortcut.unregister(key);
    overlay.focus();
  } else {
    overlay.blur();
  }
}

let keepOnTop: NodeJS.Timeout | undefined;

/** Games and other apps can push the overlay back; put it on top again, without taking focus. */
function bringToFront(overlay: BrowserWindow) {
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.moveTop();
  if (!overlay.isVisible()) overlay.showInactive();
}

function setInteractive(overlay: BrowserWindow, interactive: boolean) {
  overlay.setIgnoreMouseEvents(!interactive, { forward: true });
  clearInterval(keepOnTop);
  keepOnTop = undefined;
  if (interactive) {
    bringToFront(overlay);
    keepOnTop = setInterval(() => bringToFront(overlay), 1000);
  }
  for (const key of ANSWER_KEYS) {
    if (interactive && !typing && !globalShortcut.isRegistered(key)) {
      // Number keys answer while a card is shown, so the player never has to leave the controller/keyboard.
      globalShortcut.register(key, () =>
        overlay.webContents.send(IPC.hotkey, key === 'H' ? 0 : Number(key)),
      );
    } else if (!interactive && globalShortcut.isRegistered(key)) {
      globalShortcut.unregister(key);
    }
  }
}

// ─── Voice answers ──────────────────────────────────────────────────────────────
// The overlay listens (microphone) and recognises speech on this PC; see docs/PRIVACY.md.

let voiceSettings: Pick<
  Settings,
  | 'voiceAnswers'
  | 'voiceModel'
  | 'voiceHotkey'
  | 'liveVoice'
  | 'liveVoiceAgreed'
  | 'liveVoiceListen'
> = {
  voiceAnswers: false,
  voiceModel: 'base',
  voiceHotkey: '',
  liveVoice: 'off',
  liveVoiceAgreed: false,
  liveVoiceListen: 'when-asked',
};
/** Voice answers or live voice: either uses the microphone and the voice hotkey. */
const micInUse = () =>
  voiceSettings.voiceAnswers ||
  (voiceSettings.liveVoice !== 'off' && voiceSettings.liveVoiceAgreed);
/** The hotkey registered now (only while a question that takes voice answers is waiting). */
let voiceHotkeyOn: string | undefined;
let voiceReady = false;

function voiceConfigOf(settings: Settings): VoiceConfig {
  return {
    enabled: settings.voiceAnswers,
    model: settings.voiceModel,
    hotkey: settings.voiceHotkey.replace(/CommandOrControl|CmdOrCtrl/g, 'Ctrl'),
    testSeam: process.env.GL_VOICE_TEST === '1',
    device:
      process.env.GL_VOICE_DEVICE === 'webgpu' || process.env.GL_VOICE_DEVICE === 'wasm'
        ? process.env.GL_VOICE_DEVICE
        : 'auto',
  };
}

/** The voice hotkey works only while a question waits, so it never takes Ctrl+Shift+V from other apps. */
function updateVoiceHotkey(overlay: BrowserWindow) {
  const wanted =
    micInUse() && voiceReady && voiceSettings.voiceHotkey ? voiceSettings.voiceHotkey : undefined;
  if (wanted === voiceHotkeyOn) return;
  if (voiceHotkeyOn) globalShortcut.unregister(voiceHotkeyOn);
  voiceHotkeyOn = undefined;
  if (!wanted) return;
  try {
    if (globalShortcut.register(wanted, () => overlay.webContents.send(IPC.voiceHotkey))) {
      voiceHotkeyOn = wanted;
    } else {
      log(`voice: the hotkey ${wanted} is taken by another program`);
    }
  } catch {
    log(`voice: "${wanted}" is not a valid hotkey`);
  }
}

/**
 * Only the overlay may use the microphone, only for sound, and only while voice answers are
 * on. Other permissions keep Electron's usual behaviour.
 */
function limitMicrophone(overlay: BrowserWindow) {
  const isOverlay = (contents: Electron.WebContents | null) =>
    contents !== null && !overlay.isDestroyed() && contents.id === overlay.webContents.id;
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    if (permission !== 'media') return callback(true);
    const types = 'mediaTypes' in details ? (details.mediaTypes ?? []) : [];
    callback(micInUse() && isOverlay(contents) && types.every((t) => t === 'audio'));
  });
  session.defaultSession.setPermissionCheckHandler((contents, permission) =>
    permission === 'media' ? micInUse() && isOverlay(contents) : true,
  );
}

// ─── Live voice ─────────────────────────────────────────────────────────────────
// Talking with the companion over the internet (opt-in); see main/live.ts, docs/VOICE-LIVE.md.

/** The player's Gemini key: the same encrypted file "Make a pack" uses. */
/** The pack in use (the companion looks things up in it). */
let studiedPackDir: string | undefined;
const geminiKeys = new KeyStore(join(configDir(), 'gemini-key.bin'), safeStorage);
const groqKeys = new KeyStore(join(configDir(), 'groq-key.bin'), safeStorage, process.env, (env) =>
  env.GROQ_API_KEY ? [env.GROQ_API_KEY] : [],
);
/** What the companion remembers about the player, per profile. */
const memoryFile = () => join(profileDir(), 'companion-memory.json');
/** Sends the live settings to the overlay again (it starts live voice over). */
let reloadLive = () => {};
const live = new LiveService({
  settings: () => currentSettings(),
  geminiKeys,
  groqKeys,
  installId: () => installId(join(configDir(), 'install-id.txt')),
  packDir: () => studiedPackDir,
  log,
});

function setUpLiveIpc(overlay: BrowserWindow) {
  const fromOverlay = (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => {
    if (overlay.isDestroyed() || event.sender.id !== overlay.webContents.id) {
      throw new Error('Only the overlay uses live voice');
    }
  };
  ipcMain.handle(IPC.liveToken, async (event) => {
    fromOverlay(event);
    try {
      return await live.token();
    } catch (error) {
      log(`live voice: ${String(error)}`);
      throw error;
    }
  });
  ipcMain.handle(IPC.liveLookUp, (event, topic: unknown) => {
    fromOverlay(event);
    return live.lookUp(String(topic));
  });
  ipcMain.handle(IPC.liveMemory, (event) => {
    fromOverlay(event);
    return currentSettings().liveVoiceMemory ? readMemory(memoryFile()) : readMemory('');
  });
  ipcMain.on(IPC.saveLiveMemory, (event, data: unknown) => {
    fromOverlay(event);
    if (currentSettings().liveVoiceMemory) writeMemory(memoryFile(), data);
  });
  ipcMain.on(IPC.livePrewarm, (event) => {
    fromOverlay(event);
    live.prewarm();
  });
  ipcMain.handle(IPC.chainStart, (event, systemInstruction: string, language: string) => {
    fromOverlay(event);
    return live.chainStart(String(systemInstruction).slice(0, 20_000), String(language));
  });
  ipcMain.handle(IPC.chainStep, (event, id: string, input: ChainInput) => {
    fromOverlay(event);
    return live.chainStep(String(id), input);
  });
  ipcMain.on(IPC.chainEnd, (event, id: string) => {
    fromOverlay(event);
    live.chainEnd(String(id));
  });
}

// ─── Ask the companion ──────────────────────────────────────────────────────────
// The player types a question; the answer comes from the pack's own lessons and facts, found on
// this PC (main/ask.ts). The main window always has the box; the hotkey opens it on the overlay.

let askSettings: Pick<Settings, 'askHotkey' | 'askOwnAi'> = { askHotkey: '', askOwnAi: false };
let askHotkeyOn: string | undefined;
const shownHotkey = (hotkey: string) => hotkey.replace(/CommandOrControl|CmdOrCtrl/g, 'Ctrl');

function askOpenFor(language: string): AskOpen {
  return { language, hotkey: shownHotkey(askSettings.askHotkey) };
}

function updateAskHotkey(overlay: BrowserWindow, language: string) {
  const wanted = askSettings.askHotkey || undefined;
  if (wanted === askHotkeyOn) return;
  if (askHotkeyOn) globalShortcut.unregister(askHotkeyOn);
  askHotkeyOn = undefined;
  if (!wanted) return;
  try {
    const open = () => overlay.webContents.send(ASK_IPC.open, askOpenFor(language));
    if (globalShortcut.register(wanted, open)) askHotkeyOn = wanted;
    else log(`ask: the hotkey ${wanted} is taken by another program`);
  } catch {
    log(`ask: "${wanted}" is not a valid hotkey`);
  }
}

function registerAskHandlers(packDirNow: string, language: string) {
  const asker = createAsk({
    packDir: () => packDirNow,
    language: () => language,
    ownAi: () => askSettings.askOwnAi,
    log,
  });
  ipcMain.handle(ASK_IPC.ask, (_e, question: unknown) => asker.ask(question));
  ipcMain.handle(ASK_IPC.copyPrompt, async (_e, question: unknown) => {
    if (!askSettings.askOwnAi) return false;
    clipboard.writeText(await asker.prompt(question));
    log('ask: prompt copied for the own AI');
    return true;
  });
}

// No page navigates away or opens a window by itself (a link, a script): only the app loads pages.
app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event, url) => {
    if (!navigationAllowed(contents.getURL(), url)) {
      event.preventDefault();
      log(`blocked a page from going to ${url.slice(0, 120)}`);
    }
  });
});

app.whenReady().then(async () => {
  log(`Game Learning ${app.getVersion()} starting`);
  currentGame = readKnownGames().last;
  const settings = currentSettings();
  if (currentGame) log(`settings for: ${currentGame}`);
  let pack = packDir(settings);
  if (!isPack(pack)) {
    dialog.showErrorBox(
      'Content pack not found',
      `No pack.json in:\n${pack}\n\nUsing the example pack instead. Choose your pack from the tray icon.`,
    );
    pack = bundledPack();
  }
  log(`studying pack: ${pack}`);
  const hubOptions = hubOptionsFrom(settings, pack);
  let running: Awaited<ReturnType<typeof createHub>>;
  try {
    running = await startHub(hubOptions);
  } catch (error) {
    // A broken pack must not leave the player with nothing: explain, then use the example.
    log(`could not open the pack: ${String(error)}`);
    dialog.showErrorBox(
      'Could not open the content pack',
      `${String(error).slice(0, 600)}\n\nUsing the example pack instead.`,
    );
    running = await startHub({ ...hubOptions, packDir: bundledPack() });
  }
  studiedPackDir = running.packDir;
  openReport = () =>
    void showReport(running).catch((error) => {
      log(`report failed: ${String(error)}`);
      dialog.showErrorBox('Could not show progress', String(error).slice(0, 600));
    });
  registerSettingsHandlers();
  mapRunning = running;
  openMap = showMap;
  registerMapHandlers();
  openWeekly = () =>
    void showWeekly(running).catch((error) => log(`weekly summary failed: ${String(error)}`));
  // Once a week, the summary opens by itself (when there was something to show).
  if (weeklyDue()) {
    void showWeekly(running, true).catch((error) => log(`weekly summary failed: ${String(error)}`));
  }
  // Phones: off until the player connects one; on at start if a phone was paired before.
  phones = new PhoneGateway({ hub: running.hub, log });
  if (phones.pairedPhones > 0) {
    await phones.start().catch((error) => log(`phones: could not start (${String(error)})`));
  }
  const uiLanguage = uiLanguageOf(settings, running.manifest.language);
  createTray(running.manifest.title, settings.preset, uiLanguage);
  gameLink = { port: running.hub.port, token: running.hub.token };
  homeInfo = {
    language: uiLanguage,
    pack: {
      title: running.manifest.title,
      questions: running.questions,
      review: running.review,
    },
    lessons: running.manifest.units.flatMap((u) =>
      u.lessons.map((l) => ({ id: l.id, title: l.title })),
    ),
    preset: settings.preset,
    packDir: running.packDir,
  };
  registerHomeHandlers();
  askSettings = settings;
  registerAskHandlers(running.packDir, uiLanguage);
  try {
    cleanUnfinished(myPacksDir());
  } catch (error) {
    log(`could not clean half-made packs: ${String(error)}`);
  }
  const makePack = setUpMakePack({
    packsRoot: myPacksDir(),
    translatable: () => ({
      dirs: [
        packDir(currentSettings()),
        ...Object.values(EXAMPLE_FOR).map((name) => join(examplesDir, name)),
        ...listMyPacks(myPacksDir()).map((p) => p.dir),
      ],
      studying: packDir(currentSettings()),
    }),
    keyFile: join(configDir(), 'gemini-key.bin'),
    language: () => ((homeInfo?.language ?? 'en').startsWith('ar') ? 'ar' : 'en'),
    locked: () => hasPin(),
    log,
    study: studyPack,
    onMade: () => pushHome(),
    prepare: scaleText,
    icon: join(resourcesDir, 'tray.png'),
  });
  openMakePack = makePack.open;
  openTranslatePack = makePack.openTranslate;
  openReview = setUpReview({
    packDir: () => homeInfo?.packDir ?? running.packDir,
    builtIn: (dir) => isInside(examplesDir, dir) || resolve(dir) === resolve(examplesDir),
    language: () => ((homeInfo?.language ?? 'en').startsWith('ar') ? 'ar' : 'en'),
    locked: () => hasPin(),
    tryPin: (pin) => tryPin(pin),
    restart: (reason) => restart(reason),
    onChanged: reviewChanged,
    log,
    prepare: scaleText,
    icon: join(resourcesDir, 'tray.png'),
  }).open;
  if (settings.autoUpdate) {
    installUpdate = startUpdates({
      log,
      onChange: (state) => {
        updateState = state;
        pushHome();
      },
    }).install;
  }
  if (settings.showWindowOnStart && !process.argv.includes('--background')) openHome();
  const packFile = packFileArg(process.argv);
  if (packFile) void openPackFile(packFile);

  voiceSettings = settings;
  const overlay = createOverlay();
  limitMicrophone(overlay);
  // Voice answers report what was heard and how long it took (no audio, only these lines).
  overlay.webContents.on('console-message', (event) => {
    if (event.message.startsWith('voice: ')) log(event.message);
  });
  sendPractising = (area) => {
    if (!overlay.isDestroyed()) overlay.webContents.send(IPC.practising, area);
  };
  // A practice saved before a restart: the card says so from the first question.
  overlay.webContents.once('did-finish-load', () => void syncPractising());
  serveVoiceModels({
    dir: voiceModelsDir(configDir()),
    // Live voice falls back to voice answers on this PC when it cannot be reached.
    allowDownload: () => micInUse(),
    log,
    onProgress: (progress) => {
      if (!overlay.isDestroyed()) overlay.webContents.send(IPC.voiceDownload, progress);
    },
  });
  setUpLiveIpc(overlay);
  ipcMain.on(IPC.voiceReady, (_e, ready: boolean) => {
    voiceReady = ready === true;
    updateVoiceHotkey(overlay);
  });
  overlay.webContents.once('did-finish-load', () => {
    overlay.webContents.send(IPC.voiceConfig, voiceConfigOf(settings));
    overlay.webContents.send(IPC.liveConfig, liveConfigOf(settings, running.manifest.language));
    reloadLive = () => {
      if (overlay.isDestroyed()) return;
      overlay.webContents.send(
        IPC.liveConfig,
        liveConfigOf(currentSettings(), running.manifest.language),
      );
    };
    overlay.webContents.send(IPC.xpBadge, settings.xpBadge);
    overlay.webContents.setZoomFactor(settings.textScale);
    if (settings.readableFont) void overlay.webContents.insertCSS(READABLE_FONT_CSS);
    overlay.webContents.send(IPC.display, displayOf(settings));
    connectClient(running.hub.port, running.hub.token, overlay);
  });
  updateAskHotkey(overlay, uiLanguage);
  raceApp = setUpRace({
    hub: running.hub,
    overlay,
    language: uiLanguage,
    settings: currentSettings,
    playerName: () => activeProfile().name,
    log,
    changed: pushHome,
  });
  const firstLink = process.argv.find((a) => a.startsWith('glrace://'));
  if (firstLink) raceApp.offerLink(firstLink);
  ipcMain.on(IPC.racePlay, (_e, card: unknown, target: unknown) =>
    raceApp?.play(String(card), typeof target === 'string' ? target : undefined),
  );
  ipcMain.on(IPC.interactive, (_e, interactive: boolean) => setInteractive(overlay, interactive));
  ipcMain.on(IPC.keyboard, (_e, on: boolean) => setKeyboard(overlay, on));
  globalShortcut.register('CommandOrControl+Shift+Q', () => app.quit());
  toggleXp = () => overlay.webContents.send(IPC.toggleXpBadge);
  globalShortcut.register('CommandOrControl+Shift+H', () => toggleXp());
  let applied = settings;
  applySettings = (reason, quiet = false) => {
    const next = currentSettings();
    if (
      RESTART_KEYS.some((key) => JSON.stringify(next[key]) !== JSON.stringify(applied[key])) ||
      // Live voice's "keep playing" moves questions out of the game: the game must reconnect.
      questionsInGame(next) !== questionsInGame(applied)
    ) {
      return restart(reason, quiet);
    }
    applied = next;
    running.reconfigure(hubOptionsFrom(next, running.packDir));
    overlay.webContents.send(IPC.xpBadge, next.xpBadge);
    overlay.webContents.setZoomFactor(next.textScale);
    overlay.webContents.send(IPC.display, displayOf(next));
    voiceSettings = next;
    overlay.webContents.send(IPC.voiceConfig, voiceConfigOf(next));
    overlay.webContents.send(IPC.liveConfig, liveConfigOf(next, running.manifest.language));
    updateVoiceHotkey(overlay);
    askSettings = next;
    updateAskHotkey(overlay, uiLanguage);
    createTray(running.manifest.title, next.preset, uiLanguage);
    if (homeInfo) homeInfo = { ...homeInfo, preset: next.preset };
    pushHome();
    log(`${reason}; applied without a restart`);
  };
  startDailyReminder(() => uiLanguage);
  log('overlay ready. Ctrl+Shift+Q quits, Ctrl+Shift+H hides or shows the XP badge.');

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    void raceApp?.stop();
    void running.stop();
  });
});

app.on('window-all-closed', () => app.quit());

type StartOptions = Omit<Parameters<typeof createHub>[0], 'port'>;

/** How the overlay looks and sounds, from the settings. */
function displayOf(settings: Settings) {
  return {
    highContrast: settings.highContrast,
    reduceMotion: settings.reduceMotion,
    feedbackSeconds: settings.feedbackSeconds,
    soundVolume: settings.sounds ? settings.soundVolume : 0,
    companion: settings.companion,
    companionInGame: settings.companionInGame,
    askHotkey: shownHotkey(settings.askHotkey),
    language: homeInfo?.language ?? 'en',
  };
}

/** Rewards that fit the moment, from the settings. */
function momentRewardsOf(settings: Settings) {
  return {
    onDeath: settings.rewardOnDeath,
    beforeBoss: settings.rewardBeforeBoss,
    atBench: settings.rewardAtBench,
    streakLifeblood: settings.rewardStreakLifeblood,
    lifebloodMasks: settings.lifebloodMasks,
  };
}

/** The hub's options from the settings. */
function hubOptionsFrom(settings: Settings, pack: string): StartOptions {
  return {
    packDir: pack,
    onFeedback: () => mapChanged(),
    cooldownSeconds: settings.cooldownSeconds,
    currencyReward: settings.currencyReward,
    rewardsInGame: settings.rewardsInGame,
    companionPowers: settings.companionPowers,
    knowledgeBonus: settings.knowledgeBonus,
    momentRewards: momentRewardsOf(settings),
    streakBonus: settings.streakBonus,
    voice: settings.voice,
    inGameQuestions: questionsInGame(settings),
    dailyGoal: settings.dailyGoal,
    quietHours: { from: settings.quietFrom % 24, to: settings.quietUntil % 24 },
    focusLesson: settings.focusLesson,
    examDate: settings.examDate,
    daily: settings.questionOfTheDay
      ? {
          xp: settings.questionOfTheDayXp,
          reviewSize: settings.reviewQuestions,
          shields: settings.streakShields,
        }
      : false,
    answerSeconds: settings.answerSeconds,
    hints: settings.hints,
    memoryTips: settings.memoryTips,
    whyChance: settings.whyChance,
    whyBonus: settings.whyBonus,
    studyBreak: {
      everyMinutes: settings.studyBreakEveryMinutes,
      unlock: settings.studyBreakUnlock,
      amount: settings.studyBreakAmount,
      skippable: settings.studyBreakSkippable,
    },
    pacing: {
      waitForCalm: settings.waitForCalm,
      calmMaxWaitSeconds: settings.calmMaxWaitSeconds,
      calmFallback: settings.calmFallback,
      maxQuestionsPerHour: settings.maxQuestionsPerHour,
      backOffOnSkip: settings.backOffOnSkip,
    },
    companionBonus: liveConfigOf(settings).enabled && settings.liveVoiceBonus,
    triggers: {
      askOnDeath: settings.askOnDeath,
      askAtBench: settings.askAtBench,
      askOnNewArea: settings.askOnNewArea,
      askBeforeBoss: settings.askBeforeBoss,
      askEveryMinutes: askEveryMinutes(settings),
      warmUpQuestions: settings.warmUpQuestions,
      homeworkMinutes: settings.homeworkMinutes,
      // Live voice teaches the bench lesson out loud, so the hub sends one.
      lessonAtBench:
        settings.lessonAtBench || (liveConfigOf(settings).enabled && settings.liveVoiceTeach),
      factsOnLoading: settings.factsOnLoading,
      npcFacts: settings.npcFacts,
      bossBreatherDeaths: settings.bossBreatherDeaths,
      bossBreatherQuestions: settings.bossBreatherQuestions,
      bossBreatherShieldSeconds: settings.bossBreatherShieldSeconds,
    },
    streamer: {
      enabled: settings.streamerMode,
      channel: settings.streamerChannel,
      chatDecides: settings.streamerChatDecides,
      topChatters: settings.streamerTopChatters,
      voteSeconds: settings.streamerVoteSeconds,
      // Tests only: a local fake Twitch chat server instead of Twitch.
      ...(process.env.GL_TWITCH_IRC ? { ircUrl: process.env.GL_TWITCH_IRC } : {}),
    },
    settingsMenu: gameSettingsMenu,
    log,
  };
}

/** Starts the hub on the usual port, or on a free one if another program uses it. */
async function startHub(options: StartOptions) {
  try {
    return await createHub({ token: hubToken(), ...options, port: DEFAULT_PORT });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
    log(`port ${DEFAULT_PORT} is busy; using a free port`);
    return createHub({ token: hubToken(), ...options, port: 0 });
  }
}

// ─── Daily reminder ──────────────────────────────────────────────────────────────
// Off by default (setting dailyReminder, e.g. "18:30"): one Windows notification a day when the
// question of the day is still waiting. Nothing is sent anywhere; it is a local notification.

const reminderFile = () => join(profileDir(), 'reminder.json');

function startDailyReminder(language: () => string) {
  const check = () => {
    const settings = currentSettings();
    const daily = latestState?.daily;
    if (!settings.dailyReminder || !settings.questionOfTheDay || !daily || daily.answered) return;
    if (!reminderDue(settings.dailyReminder, new Date(), lastReminderDay())) return;
    if (!Notification.isSupported()) return;
    const text = messages(language()).daily;
    const note = new Notification({
      title: text.notifyTitle,
      body: text.notifyBody,
      icon: join(resourcesDir, 'tray.png'),
    });
    note.on('click', () => openHome());
    note.show();
    try {
      writeFileSync(
        reminderFile(),
        `${JSON.stringify({ day: daily.day })}
`,
      );
    } catch (error) {
      log(`reminder: could not save (${String(error)})`);
    }
    log('reminder: question of the day');
  };
  setInterval(check, 30_000).unref();
  check();
}

function lastReminderDay(): string | undefined {
  try {
    return (JSON.parse(readFileSync(reminderFile(), 'utf8')) as { day?: string }).day;
  } catch {
    return undefined;
  }
}
