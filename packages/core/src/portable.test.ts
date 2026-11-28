import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The engine, the protocol messages and the content schemas must run anywhere: a PC, a phone
// app, a web page, a game server. So they may not use Node-only APIs. See docs/PLATFORMS.md.
const root = resolve(import.meta.dirname, '../../..');
const portable: { dir: string; except: string[] }[] = [
  { dir: 'packages/core/src', except: [] },
  { dir: 'packages/core/src/race', except: [] },
  { dir: 'packages/protocol/src', except: ['discovery.ts', 'export-json-schema.ts'] },
  { dir: 'packages/content/src', except: ['pack.ts', 'fs.ts'] },
];
const nodeOnly =
  /from ['"](node:|fs|path|os|child_process|ws)['"]|\bprocess\.|\bBuffer\b|\b__dirname\b/;

describe('platform-neutral packages', () => {
  for (const { dir, except } of portable) {
    const files = readdirSync(join(root, dir)).filter(
      (f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !except.includes(f),
    );
    it.each(files)(`${dir}/%s uses no Node-only APIs`, (file) => {
      const source = readFileSync(join(root, dir, file), 'utf8');
      expect(source.match(nodeOnly)?.[0]).toBeUndefined();
    });
  }
});
