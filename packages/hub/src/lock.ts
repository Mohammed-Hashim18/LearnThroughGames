import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { configDir } from '@game-learning/protocol/discovery';

/**
 * Settings lock: a parent or teacher sets a PIN; then the settings, templates, players and the
 * content pack can only be changed after entering it. One lock for the whole PC (otherwise a
 * child could switch to an unlocked player).
 *
 * The PIN is stored only as a salted scrypt hash in <config>/lock.json. This is a soft lock:
 * someone who can edit files on the PC can still change settings.json by hand.
 */
const file = () => join(configDir(), 'lock.json');
/** Wrong tries in a row and until when the next try must wait (kept across app restarts). */
const attemptsFile = () => join(configDir(), 'lock-attempts.json');

/** Wrong PINs allowed in a row before tries must wait. */
export const FREE_PIN_TRIES = 5;

/**
 * How long the next try waits after this many wrong tries in a row: nothing for the first 5,
 * then 30 s, doubling with each further wrong try, at most 15 minutes. A 4-digit PIN then takes
 * days to guess, while a parent who mistypes waits half a minute.
 */
export function pinWaitSeconds(failures: number): number {
  if (failures < FREE_PIN_TRIES) return 0;
  return Math.min(30 * 2 ** (failures - FREE_PIN_TRIES), 15 * 60);
}

function readAttempts(): { failures: number; until: number } {
  try {
    const data = JSON.parse(readFileSync(attemptsFile(), 'utf8')) as Record<string, unknown>;
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    return { failures: n(data.failures), until: n(data.until) };
  } catch {
    return { failures: 0, until: 0 };
  }
}

function writeAttempts(failures: number, until: number) {
  if (failures === 0) {
    rmSync(attemptsFile(), { force: true });
    return;
  }
  mkdirSync(dirname(attemptsFile()), { recursive: true });
  writeFileSync(
    attemptsFile(),
    `${JSON.stringify({ failures, until })}
`,
  );
}

/**
 * One try at the PIN, with the limit: while a wait is on, the PIN is not even checked.
 * `waitSeconds` > 0: how long until the next try.
 */
export function tryPin(pin: string, now = Date.now()): { ok: boolean; waitSeconds: number } {
  const state = readAttempts();
  if (state.until > now) return { ok: false, waitSeconds: Math.ceil((state.until - now) / 1000) };
  if (checkPin(pin)) {
    writeAttempts(0, 0);
    return { ok: true, waitSeconds: 0 };
  }
  const failures = state.failures + 1;
  const wait = pinWaitSeconds(failures);
  writeAttempts(failures, wait > 0 ? now + wait * 1000 : 0);
  return { ok: false, waitSeconds: wait };
}

export function hasPin(): boolean {
  return existsSync(file());
}

export function setPin(pin: string): void {
  if (!/^\d{4,8}$/.test(pin)) throw new Error('The PIN must be 4 to 8 digits.');
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(pin, salt, 32).toString('hex');
  mkdirSync(dirname(file()), { recursive: true });
  writeFileSync(file(), `${JSON.stringify({ salt, hash }, null, 2)}\n`);
  writeAttempts(0, 0);
}

export function checkPin(pin: string): boolean {
  try {
    const { salt, hash } = JSON.parse(readFileSync(file(), 'utf8')) as {
      salt: string;
      hash: string;
    };
    const given = scryptSync(pin, salt, 32);
    const known = Buffer.from(hash, 'hex');
    return known.length === given.length && timingSafeEqual(known, given);
  } catch {
    return false;
  }
}

/** Removes the lock (call only after checkPin). */
export function clearPin(): void {
  rmSync(file(), { force: true });
  writeAttempts(0, 0);
}
