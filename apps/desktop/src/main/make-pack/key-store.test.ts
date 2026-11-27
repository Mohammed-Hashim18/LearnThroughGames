import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isPlausibleKey, KeyStore, redact, type SafeStorageLike } from './key-store.ts';

const KEY = 'AIzaTESTkey0123456789abcdefghijklmnopq';

/** Like safeStorage, with a reversible "encryption" that never stores the plain text. */
function fakeSafe(available = true): SafeStorageLike {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (text) => Buffer.from(`enc:${Buffer.from(text).toString('base64')}`),
    decryptString: (data) => {
      const text = data.toString();
      if (!text.startsWith('enc:')) throw new Error('cannot decrypt');
      return Buffer.from(text.slice(4), 'base64').toString();
    },
  };
}

const file = () => join(mkdtempSync(join(tmpdir(), 'gl-key-')), 'gemini-key.bin');

describe('KeyStore', () => {
  it('saves the key encrypted and reads it back', () => {
    const path = file();
    const store = new KeyStore(path, fakeSafe(), {});
    expect(store.get()).toEqual({ source: 'none' });
    expect(store.save(` ${KEY} `)).toBe('saved');
    expect(readFileSync(path, 'utf8')).not.toContain(KEY);
    expect(new KeyStore(path, fakeSafe(), {}).get()).toEqual({ key: KEY, source: 'saved' });
  });

  it('keeps the key only in memory when this PC cannot encrypt', () => {
    const path = file();
    const store = new KeyStore(path, fakeSafe(false), {});
    expect(store.save(KEY)).toBe('session');
    expect(existsSync(path)).toBe(false);
    expect(store.get()).toEqual({ key: KEY, source: 'session' });
  });

  it('falls back to GEMINI_API_KEY* for developers', () => {
    const store = new KeyStore(file(), fakeSafe(), { GEMINI_API_KEY1: KEY });
    expect(store.get()).toEqual({ key: KEY, source: 'env' });
  });

  it('removes the key', () => {
    const path = file();
    const store = new KeyStore(path, fakeSafe(), {});
    store.save(KEY);
    store.clear();
    expect(existsSync(path)).toBe(false);
    expect(store.source()).toBe('none');
  });

  it('ignores a file it cannot decrypt (another Windows user)', () => {
    const path = file();
    writeFileSync(path, 'garbage');
    expect(new KeyStore(path, fakeSafe(), {}).source()).toBe('none');
  });

  it('refuses text that is not a key', () => {
    const store = new KeyStore(file(), fakeSafe(), {});
    expect(() => store.save('my key has spaces')).toThrow();
    expect(isPlausibleKey(KEY)).toBe(true);
    expect(isPlausibleKey('short')).toBe(false);
  });
});

describe('redact', () => {
  it('hides the key and anything that looks like a Gemini key', () => {
    expect(redact(`failed with ${KEY}`, KEY)).toBe('failed with [key]');
    expect(redact('key=AIzaSyA0123456789012345678901234567890')).toBe('key=[key]');
  });
});
