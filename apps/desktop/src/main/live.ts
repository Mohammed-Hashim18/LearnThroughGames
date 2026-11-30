import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Pack } from '@game-learning/content/fs';
import type { Settings } from '@game-learning/hub';
import {
  ChainBrain,
  type ChainInput,
  type MemoryData,
  packSnippetsOf,
  parseMemory,
  type Snippet,
  searchSnippets,
  toolDeclarations,
  wakePhrases,
} from '@game-learning/live';
import { mintLiveToken } from '@game-learning/live/token';
import type { LiveConfig, LiveTokenReply } from '../shared/bridge.ts';
import { type KeyStore, redact } from './make-pack/key-store.ts';

/**
 * Live voice in the main process: the keys live here and never reach the overlay. For Gemini
 * Live it mints a short-lived token per session (own key) or asks our server for one (hosted
 * free minutes). For the chain engine it runs the Groq calls (docs/VOICE-LIVE.md).
 */

export function liveConfigOf(settings: Settings, packLanguage = 'en'): LiveConfig {
  return {
    language: packLanguage,
    enabled: settings.liveVoice !== 'off' && settings.liveVoiceAgreed,
    engine: settings.liveVoice === 'hosted' ? 'gemini' : settings.liveVoiceEngine,
    mode: settings.liveVoiceMode,
    listen: settings.liveVoiceListen,
    wakeWords: wakePhrases(settings.liveVoiceWakeWords),
    teach: settings.liveVoiceTeach,
    facts: settings.liveVoiceFacts,
    memory: settings.liveVoiceMemory,
    react: settings.liveVoiceReact,
    voice: settings.liveVoiceVoice === 'default' ? undefined : settings.liveVoiceVoice,
    dialect: settings.liveVoiceDialect,
    languageOnly: settings.liveVoiceLanguageOnly,
    voiceOnly: settings.liveVoiceCard === 'voice-only',
    bonus: settings.liveVoiceBonus,
    topics: settings.liveVoiceTopics,
    model: settings.liveVoiceModel,
    hotkey: settings.voiceHotkey.replace(/CommandOrControl|CmdOrCtrl/g, 'Ctrl'),
  };
}

/**
 * Minutes between timed questions: with live voice on, its own (shorter) timer, unless the
 * usual one is already shorter. 0 = none.
 */
export function askEveryMinutes(settings: Settings): number {
  const usual = settings.askEveryMinutes;
  const live = liveConfigOf(settings).enabled ? settings.liveVoiceAskEveryMinutes : 0;
  if (usual > 0 && live > 0) return Math.min(usual, live);
  return usual > 0 ? usual : live;
}

/** Whether the game should draw questions: not in "keep playing" live mode (it would pause). */
export function questionsInGame(settings: Settings): boolean {
  const keepPlaying = liveConfigOf(settings).enabled && settings.liveVoiceMode === 'keep-playing';
  return settings.questionScreen === 'game' && !keepPlaying;
}

/** What the companion remembers (companion-memory.json in the profile folder). */
export function readMemory(file: string): MemoryData {
  try {
    return parseMemory(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined);
  } catch {
    return parseMemory(undefined);
  }
}

export function writeMemory(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    `${JSON.stringify(parseMemory(data), null, 2)}
`,
  );
}

/** A random id for this install, so the hosted server can share its free minutes fairly. */
export function installId(file: string): string {
  try {
    if (existsSync(file)) {
      const id = readFileSync(file, 'utf8').trim();
      if (/^[\w-]{8,64}$/.test(id)) return id;
    }
  } catch {
    // make a new one
  }
  const id = randomUUID();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, id);
  return id;
}

/** Everything the companion can look up in a pack: lesson sections, key words, facts. */
export async function packSnippets(packDir: string): Promise<Snippet[]> {
  const pack = new Pack(packDir);
  return packSnippetsOf({
    lessons: await pack.readLessons().catch(() => []),
    facts: await pack.readFacts().catch(() => []),
  });
}

export interface LiveDeps {
  settings(): Settings;
  geminiKeys: KeyStore;
  groqKeys: KeyStore;
  installId(): string;
  /** The pack being studied (for look_up). */
  packDir?(): string | undefined;
  log(message: string): void;
  fetch?: typeof fetch;
}

/** A spare token may wait this long before its session starts. */
const SPARE_SECONDS = 5 * 60;

export class LiveService {
  readonly #d: LiveDeps;
  readonly #chains = new Map<string, ChainBrain>();
  /** One token minted ahead (own key only), so a session opens about a second sooner. */
  #spare: { token: LiveTokenReply; startBy: number; key: string } | undefined;
  #filling: Promise<void> | undefined;

  constructor(deps: LiveDeps) {
    this.#d = deps;
  }

  #check(): Settings {
    const settings = this.#d.settings();
    if (settings.liveVoice === 'off') throw new Error('Live voice is off.');
    if (!settings.liveVoiceAgreed) throw new Error('Live voice was not agreed to in the settings.');
    return settings;
  }

  /** A token for one Gemini Live session. */
  async token(): Promise<LiveTokenReply> {
    const settings = this.#check();
    const model = settings.liveVoiceModel;
    if (settings.liveVoice === 'hosted') return this.#hostedToken(settings, model);
    const { key } = this.#d.geminiKeys.get();
    if (!key) throw new Error('No Gemini key yet: add one in Settings → Live voice.');
    const spare = this.#spare;
    this.#spare = undefined;
    if (
      spare &&
      spare.key === key &&
      spare.token.model === model &&
      spare.startBy - Date.now() > 15_000
    ) {
      this.prewarm();
      return spare.token;
    }
    const token = await this.#mint(key, model);
    this.prewarm();
    return token.token;
  }

  /**
   * Mints a spare token in the background (own key only: the free minutes count every token).
   * Called when a game starts and after each session starts.
   */
  prewarm(): void {
    if (this.#filling || this.#spare) return;
    let settings: Settings;
    try {
      settings = this.#check();
    } catch {
      return;
    }
    if (settings.liveVoice !== 'own-key' || settings.liveVoiceEngine !== 'gemini') return;
    const { key } = this.#d.geminiKeys.get();
    if (!key) return;
    this.#filling = this.#mint(key, settings.liveVoiceModel, SPARE_SECONDS)
      .then((spare) => {
        this.#spare = spare;
      })
      .catch((error: unknown) => this.#d.log(`live voice: spare token failed: ${String(error)}`))
      .finally(() => {
        this.#filling = undefined;
      });
  }

  async #mint(key: string, model: string, startWithinSeconds?: number) {
    try {
      const token = await mintLiveToken({
        apiKey: key,
        model,
        ...(startWithinSeconds ? { startWithinSeconds } : {}),
        ...(this.#d.fetch ? { fetch: this.#d.fetch } : {}),
      });
      return {
        token: { token: token.token, model: token.model },
        startBy: Date.parse(token.startBy),
        key,
      };
    } catch (error) {
      throw new Error(redact(error instanceof Error ? error.message : String(error), key));
    }
  }

  async #hostedToken(settings: Settings, model: string): Promise<LiveTokenReply> {
    const server = settings.liveVoiceServer.trim().replace(/\/+$/, '');
    if (!/^https:\/\//.test(server)) {
      throw new Error('No free-minutes server is set yet (Settings → Live voice).');
    }
    const doFetch = this.#d.fetch ?? fetch;
    const ask = () =>
      doFetch(`${server}/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ install: this.#d.installId(), model }),
      });
    // A network hiccup ("fetch failed") gets two more tries before the question falls back to
    // voice answers on this PC; the log says why it failed (the cause, not just "fetch failed").
    let response: Response | undefined;
    for (let attempt = 1; !response; attempt++) {
      try {
        response = await ask();
      } catch (error) {
        const cause = (error as { cause?: { code?: string; message?: string } }).cause;
        const why = cause?.code ?? cause?.message ?? String(error);
        if (attempt >= 3) throw new Error(`The free-minutes server could not be reached (${why}).`);
        this.#d.log(`live voice: free-minutes server not reached (${why}), trying again`);
        await new Promise((resolve) => setTimeout(resolve, 700 * attempt));
      }
    }
    const data = (await response.json().catch(() => ({}))) as {
      token?: string;
      model?: string;
      error?: string;
      sessionsLeftToday?: number;
    };
    if (!response.ok || !data.token) {
      throw new Error(data.error ?? `The free-minutes server said ${response.status}.`);
    }
    return {
      token: data.token,
      model: data.model ?? model,
      ...(typeof data.sessionsLeftToday === 'number'
        ? { sessionsLeftToday: data.sessionsLeftToday }
        : {}),
    };
  }

  /** Our free minutes: how many sessions this PC has left today (none used to ask). */
  async sessionsLeft(): Promise<{ left: number; perDay: number } | undefined> {
    const settings = this.#d.settings();
    if (settings.liveVoice !== 'hosted') return undefined;
    const server = settings.liveVoiceServer.trim().replace(/\/+$/, '');
    if (!/^https:\/\//.test(server)) return undefined;
    try {
      const response = await (this.#d.fetch ?? fetch)(`${server}/left`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ install: this.#d.installId() }),
      });
      const data = (await response.json()) as { sessionsLeftToday?: unknown; perDay?: unknown };
      if (!response.ok || typeof data.sessionsLeftToday !== 'number') return undefined;
      return {
        left: data.sessionsLeftToday,
        perDay: typeof data.perDay === 'number' ? data.perDay : data.sessionsLeftToday,
      };
    } catch {
      return undefined;
    }
  }

  /** Starts a chain (Groq) conversation. */
  chainStart(systemInstruction: string, language: string): string {
    const settings = this.#check();
    const { key } = this.#d.groqKeys.get();
    if (!key) throw new Error('No Groq key yet: add one in Settings → Live voice.');
    const id = randomUUID();
    // One conversation at a time is plenty; drop old ones.
    if (this.#chains.size > 2) this.#chains.clear();
    this.#chains.set(
      id,
      new ChainBrain({
        apiKey: key,
        model: settings.liveVoiceGroqModel,
        systemInstruction,
        tools: toolDeclarations({ memory: settings.liveVoiceMemory }),
        language,
        ...(this.#d.fetch ? { fetch: this.#d.fetch } : {}),
      }),
    );
    return id;
  }

  async chainStep(id: string, input: ChainInput) {
    const brain = this.#chains.get(id);
    if (!brain) throw new Error('This conversation has ended.');
    try {
      return await brain.step(input);
    } catch (error) {
      const { key } = this.#d.groqKeys.get();
      let message = redact(error instanceof Error ? error.message : String(error), key);
      // Groq retires models from time to time: say where to change it.
      if (/Groq 40[04]/.test(message) && /model/i.test(message)) {
        message +=
          ' (change "Groq text model" in Settings → Live voice; see console.groq.com/docs/models)';
      }
      throw new Error(message);
    }
  }

  chainEnd(id: string): void {
    this.#chains.delete(id);
  }

  #snippets: { dir: string; list: Promise<Snippet[]> } | undefined;

  /** The look_up tool: the pack's snippets that best match the topic. */
  async lookUp(topic: string): Promise<Snippet[]> {
    this.#check();
    const dir = this.#d.packDir?.();
    if (!dir) return [];
    if (this.#snippets?.dir !== dir) this.#snippets = { dir, list: packSnippets(dir) };
    return searchSnippets(await this.#snippets.list, String(topic).slice(0, 200), 3);
  }
}
