import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  BundleError,
  BundleExistsError,
  bundlePack,
  installBundle,
  safeEntryName,
} from './bundle.ts';

const example = resolve(import.meta.dirname, '../../../content/examples/solar-system');
const temp = () => mkdtempSync(join(tmpdir(), 'gl-bundle-'));
const manifest = JSON.parse(readFileSync(join(example, 'pack.json'), 'utf8'));
const enc = (text: string) => new TextEncoder().encode(text);

describe('one-file packs (.glpack)', () => {
  it('round-trips a pack: bundle, install, same files', () => {
    const bytes = bundlePack(example);
    const root = temp();
    const installed = installBundle(bytes, root);
    expect(installed.manifest.id).toBe(manifest.id);
    expect(installed.dir).toBe(join(root, manifest.id));
    for (const file of ['pack.json', 'questions.json', 'facts.json']) {
      expect(readFileSync(join(installed.dir, file))).toEqual(readFileSync(join(example, file)));
    }
    // Installing again asks first: never replaces a pack without being told to.
    writeFileSync(join(installed.dir, 'review.json'), '{}');
    expect(() => installBundle(bytes, root)).toThrow(BundleExistsError);
    expect(existsSync(join(installed.dir, 'review.json'))).toBe(true);
    expect(installBundle(bytes, root, { replace: true }).dir).toBe(installed.dir);
    expect(existsSync(join(installed.dir, 'review.json'))).toBe(false);
  });

  it('leaves the transcribed source pages behind', () => {
    const pack = temp();
    writeFileSync(join(pack, 'pack.json'), JSON.stringify(manifest));
    mkdirSync(join(pack, 'source'));
    writeFileSync(join(pack, 'source', 'page-1.md'), 'page');
    const root = temp();
    const { dir } = installBundle(bundlePack(pack), root);
    expect(existsSync(join(dir, 'source'))).toBe(false);
  });

  it('refuses unsafe or strange files, writing nothing', () => {
    const root = temp();
    const evil = (files: Record<string, Uint8Array>) => () => installBundle(zipSync(files), root);
    expect(evil({ 'pack.json': enc(JSON.stringify(manifest)), '../evil.json': enc('{}') })).toThrow(
      BundleError,
    );
    expect(evil({ 'pack.json': enc(JSON.stringify(manifest)), 'run.exe': enc('MZ') })).toThrow(
      /not allowed/,
    );
    expect(evil({ 'questions.json': enc('[]') })).toThrow(/no pack.json/);
    expect(evil({ 'pack.json': enc('{"id":"x"}') })).toThrow(/not valid/);
    expect(() => installBundle(enc('not a zip'), root)).toThrow(/could not be opened/);
    expect(existsSync(join(root, manifest.id))).toBe(false);
  });

  it('knows a safe path inside a pack', () => {
    expect(safeEntryName('audio/q1.wav')).toBe(true);
    for (const bad of ['', '/etc/x', 'a/../b', 'C:/x', 'a\\b', './a', 'a//b']) {
      expect(safeEntryName(bad)).toBe(false);
    }
  });
});
