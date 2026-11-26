// Copies the repo's Markdown docs (the one source of truth) into Starlight's content folder,
// with frontmatter and links rewritten for the site. Run before `astro dev` / `astro build`.
// The generated files are gitignored: edit the originals in docs/, README.md, CONTRIBUTING.md...
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');
const outRoot = resolve(here, '../src/content/docs');
const REPO_URL = 'https://github.com/Mohammed-Hashim18/LearnThroughGames';

/** Repo file → site page (route without leading/trailing slash). Order = sidebar order inside a group. */
export const PAGES = [
  { src: 'README.md', route: 'overview', title: 'What it is', readme: true },
  { src: 'docs/USER-GUIDE.md', route: 'guides/user-guide' },
  { src: 'docs/PLAYTEST-GUIDE.md', route: 'guides/playtest' },
  { src: 'docs/CONTENT-FORMAT.md', route: 'guides/content-packs' },
  { src: 'docs/COMPANION.md', route: 'guides/companion' },
  { src: 'docs/ARCHITECTURE.md', route: 'developers/architecture' },
  { src: 'docs/PROTOCOL.md', route: 'developers/protocol' },
  { src: 'docs/PLATFORMS.md', route: 'developers/platforms' },
  { src: 'CONTRIBUTING.md', route: 'developers/contributing' },
  { src: 'docs/ROADMAP.md', route: 'project/roadmap' },
  { src: 'docs/TESTING-STATUS.md', route: 'project/testing-status' },
  { src: 'CHANGELOG.md', route: 'project/changelog' },
  { src: 'docs/PRIVACY.md', route: 'project/privacy' },
];

const routeBySrc = new Map(PAGES.map((p) => [p.src, p.route]));

/** The first `# Heading` is the title; it is removed from the body (Starlight shows the title). */
export function splitTitle(markdown) {
  const match = markdown.match(/^#\s+(.+?)\s*#*\s*$/m);
  if (!match) return { title: undefined, body: markdown };
  const body = markdown.slice(0, match.index) + markdown.slice(match.index + match[0].length);
  return { title: match[1].trim(), body: body.replace(/^\s*\n/, '') };
}

/**
 * Rewrites one Markdown link target found in `fromSrc` (a repo-relative file path).
 * Docs that are on the site → relative site link; other repo files → GitHub; URLs untouched.
 */
export function rewriteLink(target, fromSrc, fromRoute) {
  if (/^([a-z]+:|#|\/\/)/i.test(target)) return target;
  const [pathPart, hash] = target.split('#');
  const repoPath = posix.normalize(posix.join(posix.dirname(fromSrc), pathPart));
  const anchor = hash ? `#${hash}` : '';
  const route = routeBySrc.get(repoPath);
  if (route) {
    const rel = posix.relative(fromRoute, route);
    return `${rel === '' ? '.' : rel}/${anchor}`.replace(/^(?!\.)/, './');
  }
  // GitHub redirects `blob` to `tree` for folders, so only a trailing slash needs `tree`.
  const kind = pathPart.endsWith('/') ? 'tree' : 'blob';
  return `${REPO_URL}/${kind}/main/${repoPath.replace(/\/$/, '')}${anchor}`;
}

/** Rewrites `[text](target)` and `![alt](target)` links, leaving code blocks alone. */
export function rewriteLinks(markdown, fromSrc, fromRoute) {
  const parts = markdown.split(/(```[\s\S]*?```)/);
  return parts
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(
            /(\]\()([^)\s]+)((?:\s+"[^"]*")?\))/g,
            (_, open, target, close) => `${open}${rewriteLink(target, fromSrc, fromRoute)}${close}`,
          ),
    )
    .join('');
}

/** The README's badges and its docs table are for GitHub; the site has its own navigation. */
function trimReadme(body) {
  return body
    .replace(/^\[!\[.*$\n?/gm, '')
    .replace(/\n## Docs\n[\s\S]*?(?=\n## )/, '\n')
    .replace(/^\s*\n/, '');
}

function yamlString(value) {
  return JSON.stringify(value);
}

export function convert(page, markdown) {
  const split = splitTitle(markdown);
  const title = page.title ?? split.title ?? page.route;
  let body = page.readme ? trimReadme(split.body) : split.body;
  body = rewriteLinks(body, page.src, page.route);
  const editUrl = `${REPO_URL}/edit/main/${page.src}`;
  return [
    '---',
    `title: ${yamlString(title)}`,
    `editUrl: ${yamlString(editUrl)}`,
    '---',
    '',
    `<!-- Generated from ${page.src} by apps/site/scripts/sync-docs.mjs. Edit that file instead. -->`,
    '',
    body.trimEnd(),
    '',
  ].join('\n');
}

export function sync() {
  for (const page of PAGES) {
    const markdown = readFileSync(resolve(repoRoot, page.src), 'utf8');
    const out = resolve(outRoot, `${page.route}.md`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, convert(page, markdown));
  }
  console.log(`sync-docs: ${PAGES.length} pages written to src/content/docs/`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) sync();
