import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { geminiKeysFromEnv } from '@game-learning/providers';

/** The part of Electron's safeStorage the key store uses (a fake in tests). */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(text: string): Buffer;
  decryptString(data: Buffer): string;
}

export type KeySource = 'saved' | 'session' | 'env' | 'none';

/** A Gemini key looks like one word of letters, digits, "-" and "_". */
export function isPlausibleKey(key: string): boolean {
  // Google's keys are letters, digits, - and _ ("AIza…"); newer formats also use dots.
  return /^[A-Za-z0-9_.-]{20,200}$/.test(key);
}

/**
 * The person's own Gemini key, for making packs. It is stored only encrypted (Electron
 * safeStorage: Windows DPAPI, the macOS keychain…) in its own file in the config folder, never
 * in settings.json and never in a log. When this PC cannot encrypt, the key is kept in memory
 * until the app closes. Developers can use GEMINI_API_KEY* from the environment instead.
 */
export class KeyStore {
  readonly #file: string;
  readonly #safe: SafeStorageLike;
  readonly #env: NodeJS.ProcessEnv;
  readonly #envKeys: (env: NodeJS.ProcessEnv) => string[];
  #session: string | undefined;

  /** `envKeys`: keys from the environment (developers); Gemini's GEMINI_API_KEY* by default. */
  constructor(
    file: string,
    safe: SafeStorageLike,
    env: NodeJS.ProcessEnv = process.env,
    envKeys: (env: NodeJS.ProcessEnv) => string[] = geminiKeysFromEnv,
  ) {
    this.#file = file;
    this.#safe = safe;
    this.#env = env;
    this.#envKeys = envKeys;
  }

  canSave(): boolean {
    try {
      return this.#safe.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  /** The key to use and where it comes from: typed this session, saved, then the environment. */
  get(): { key?: string; source: KeySource } {
    if (this.#session) return { key: this.#session, source: 'session' };
    const saved = this.#readSaved();
    if (saved) return { key: saved, source: 'saved' };
    const env = this.#envKeys(this.#env)[0];
    if (env) return { key: env, source: 'env' };
    return { source: 'none' };
  }

  source(): KeySource {
    return this.get().source;
  }

  /** Saves the key encrypted; returns 'session' when it could only be kept in memory. */
  save(key: string): 'saved' | 'session' {
    const clean = key.trim();
    if (!isPlausibleKey(clean)) throw new Error('not a key');
    if (!this.canSave()) {
      this.#session = clean;
      return 'session';
    }
    mkdirSync(dirname(this.#file), { recursive: true });
    writeFileSync(this.#file, this.#safe.encryptString(clean));
    this.#session = undefined;
    return 'saved';
  }

  clear(): void {
    this.#session = undefined;
    rmSync(this.#file, { force: true });
  }

  #readSaved(): string | undefined {
    if (!existsSync(this.#file) || !this.canSave()) return undefined;
    try {
      const key = this.#safe.decryptString(readFileSync(this.#file)).trim();
      return isPlausibleKey(key) ? key : undefined;
    } catch {
      // Encrypted by another Windows user or a broken file: as if there were no key.
      return undefined;
    }
  }
}

/** Removes the key (and anything that looks like a Gemini key) from text before it is shown or logged. */
export function redact(text: string, key?: string): string {
  let out = text;
  if (key) out = out.split(key).join('[key]');
  return out.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[key]');
}
