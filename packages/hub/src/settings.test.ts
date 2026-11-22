import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, loadSettings } from './settings.ts';

const tempFile = () => join(mkdtempSync(join(tmpdir(), 'gl-settings-')), 'settings.json');

describe('loadSettings', () => {
  it('uses the defaults and creates the file when it is missing', () => {
    const file = tempFile();
    expect(loadSettings(file)).toEqual(DEFAULT_SETTINGS);
    expect(existsSync(file)).toBe(true);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ cooldownSeconds: 30 });
  });

  it('reads a valid file and fills missing fields with defaults', () => {
    const file = tempFile();
    writeFileSync(file, JSON.stringify({ cooldownSeconds: 10, packDir: 'C:/packs/science' }));
    expect(loadSettings(file)).toEqual({
      ...DEFAULT_SETTINGS,
      cooldownSeconds: 10,
      packDir: 'C:/packs/science',
    });
  });

  it('falls back to the defaults and explains why when a value is wrong', () => {
    const file = tempFile();
    writeFileSync(file, JSON.stringify({ cooldownSeconds: 'often' }));
    const messages: string[] = [];
    expect(loadSettings(file, (m) => messages.push(m))).toEqual(DEFAULT_SETTINGS);
    expect(messages.join('\n')).toContain('cooldownSeconds');
  });

  it('falls back to the defaults when the file is not JSON', () => {
    const file = tempFile();
    writeFileSync(file, '{ cooldownSeconds: 10');
    const messages: string[] = [];
    expect(loadSettings(file, (m) => messages.push(m))).toEqual(DEFAULT_SETTINGS);
    expect(messages[0]).toContain('not valid JSON');
  });

  it('keeps valid fields when a single field is invalid', () => {
    const file = tempFile();
    writeFileSync(
      file,
      JSON.stringify({ cooldownSeconds: 'abc', currencyReward: 100, voice: false }),
    );
    const messages: string[] = [];
    expect(loadSettings(file, (m) => messages.push(m))).toEqual({
      ...DEFAULT_SETTINGS,
      currencyReward: 100,
      voice: false,
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('cooldownSeconds');
  });

  it('logs one line per invalid field while preserving valid fields', () => {
    const file = tempFile();
    writeFileSync(
      file,
      JSON.stringify({ cooldownSeconds: 'abc', textScale: 99, xpBadge: 'never' }),
    );
    const messages: string[] = [];
    expect(loadSettings(file, (m) => messages.push(m))).toEqual({
      ...DEFAULT_SETTINGS,
      xpBadge: 'never',
    });
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain('cooldownSeconds');
    expect(messages[1]).toContain('textScale');
  });

  it('falls back to the defaults when JSON is not an object', () => {
    const file = tempFile();
    writeFileSync(file, JSON.stringify([1, 2, 3]));
    const messages: string[] = [];
    expect(loadSettings(file, (m) => messages.push(m))).toEqual(DEFAULT_SETTINGS);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('must be a JSON object');
  });
});
