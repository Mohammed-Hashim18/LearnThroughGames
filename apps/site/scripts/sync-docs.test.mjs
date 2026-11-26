import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convert, rewriteLink, splitTitle } from './sync-docs.mjs';

test('the first heading becomes the title and leaves the body', () => {
  const { title, body } = splitTitle('# User guide\n\nHello.\n\n## Part\n');
  assert.equal(title, 'User guide');
  assert.equal(body, 'Hello.\n\n## Part\n');
});

test('links between synced docs become relative site links', () => {
  assert.equal(
    rewriteLink('PROTOCOL.md', 'docs/ARCHITECTURE.md', 'developers/architecture'),
    '../protocol/',
  );
  assert.equal(
    rewriteLink('PLATFORMS.md#lan', 'docs/ROADMAP.md', 'project/roadmap'),
    '../../developers/platforms/#lan',
  );
  assert.equal(rewriteLink('docs/USER-GUIDE.md', 'README.md', 'overview'), '../guides/user-guide/');
});

test('other repo files go to GitHub; URLs and anchors stay', () => {
  assert.equal(
    rewriteLink(
      '../packages/content/src/schema.ts',
      'docs/CONTENT-FORMAT.md',
      'guides/content-packs',
    ),
    'https://github.com/Mohammed-Hashim18/LearnThroughGames/blob/main/packages/content/src/schema.ts',
  );
  assert.equal(
    rewriteLink('adr/', 'docs/ROADMAP.md', 'project/roadmap'),
    'https://github.com/Mohammed-Hashim18/LearnThroughGames/tree/main/docs/adr',
  );
  assert.equal(
    rewriteLink('https://example.org/a.md', 'README.md', 'overview'),
    'https://example.org/a.md',
  );
  assert.equal(rewriteLink('#top', 'README.md', 'overview'), '#top');
});

test('convert adds frontmatter and leaves code blocks alone', () => {
  const page = { src: 'docs/PRIVACY.md', route: 'project/privacy' };
  const out = convert(
    page,
    '# Privacy\n\nSee [roadmap](ROADMAP.md).\n\n```md\n[x](ROADMAP.md)\n```\n',
  );
  assert.match(out, /^---\ntitle: "Privacy"\n/);
  assert.match(out, /\[roadmap\]\(\.\.\/roadmap\/\)/);
  assert.match(out, /```md\n\[x\]\(ROADMAP\.md\)\n```/);
});
