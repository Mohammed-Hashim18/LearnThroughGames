import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, loadSettings, PRESETS } from './settings.ts';

const tempFile = () => join(mkdtempSync(join(tmpdir(), 'gl-settings-')), 'settings.json');

describe('loadSettings', () => {
  it('uses the defaults and creates the file when it is missing', () => {
    const file = tempFile();
    expect(loadSettings(file)).toEqual(DEFAULT_SETTINGS);
    expect(existsSync(file)).toBe(true);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ preset: 'gentle' });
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

  it('keeps the in-game companion following by default and accepts the other places', () => {
    expect(DEFAULT_SETTINGS.companionPlace).toBe('follow');
    const file = tempFile();
    writeFileSync(file, JSON.stringify({ companionPlace: 'corner' }));
    expect(loadSettings(file).companionPlace).toBe('corner');
    writeFileSync(file, JSON.stringify({ companionPlace: 'somewhere' }));
    expect(loadSettings(file, () => {}).companionPlace).toBe('follow');
  });

  it('keeps streamer mode off by default and reads its settings', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      streamerMode: false,
      streamerChannel: '',
      streamerChatDecides: false,
      streamerTopChatters: true,
    });
    const file = tempFile();
    writeFileSync(
      file,
      JSON.stringify({ streamerMode: true, streamerChannel: 'my_channel', streamerVoteSeconds: 2 }),
    );
    const settings = loadSettings(file, () => {});
    expect(settings.streamerMode).toBe(true);
    expect(settings.streamerChannel).toBe('my_channel');
    expect(settings.streamerVoteSeconds).toBe(20); // too short: the default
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

  it('applies a preset, and values written in the file win over it', () => {
    const file = tempFile();
    writeFileSync(file, JSON.stringify({ preset: 'hardcore', currencyReward: 70 }));
    expect(loadSettings(file)).toEqual({
      ...DEFAULT_SETTINGS,
      ...PRESETS.hardcore,
      preset: 'hardcore',
      currencyReward: 70,
    });
  });

  it('uses the gentle preset when the preset name is unknown', () => {
    const file = tempFile();
    writeFileSync(file, JSON.stringify({ preset: 'impossible' }));
    const messages: string[] = [];
    expect(loadSettings(file, (m) => messages.push(m))).toEqual(DEFAULT_SETTINGS);
    expect(messages[0]).toContain('preset');
  });

  it("applies a game's own settings on top, only for that game", () => {
    const file = tempFile();
    writeFileSync(
      file,
      JSON.stringify({ hints: 1, games: { 'hollow-knight': { hints: 3, answerSeconds: 20 } } }),
    );
    expect(loadSettings(file).hints).toBe(1);
    expect(loadSettings(file, undefined, 'minecraft').hints).toBe(1);
    expect(loadSettings(file, undefined, 'hollow-knight')).toMatchObject({
      hints: 3,
      answerSeconds: 20,
    });
  });

  it('starts a game with its own template from that template, not the main values', () => {
    const file = tempFile();
    writeFileSync(
      file,
      JSON.stringify({
        packDir: 'C:/packs/science',
        cooldownSeconds: 45,
        games: { 'hollow-knight': { preset: 'hardcore' } },
      }),
    );
    const settings = loadSettings(file, undefined, 'hollow-knight');
    expect(settings.cooldownSeconds).toBe(PRESETS.hardcore.cooldownSeconds);
    expect(settings.packDir).toBe('C:/packs/science');
  });

  it("ignores a bad value in a game's settings and keeps the rest", () => {
    const file = tempFile();
    writeFileSync(
      file,
      JSON.stringify({ games: { 'hollow-knight': { hints: 'lots', voice: false } } }),
    );
    const messages: string[] = [];
    const settings = loadSettings(file, (m) => messages.push(m), 'hollow-knight');
    expect(settings).toMatchObject({ hints: 0, voice: false });
    expect(messages.join(' ')).toContain('hints');
  });
});
