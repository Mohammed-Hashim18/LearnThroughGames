/**
 * Turns docs/TEST-EVERYTHING.md into docs/test-everything.html: one page to test with. Each item
 * can be marked works / broken / skip with a note; progress stays in the browser (localStorage);
 * "Copy report" gives one text to send back. Run again after changing the checklist:
 *
 *   node scripts/test-checklist.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const md = readFileSync(join(root, 'docs', 'TEST-EVERYTHING.md'), 'utf8').replace(/\r\n/g, '\n');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Inline Markdown: `code`, **bold**, _em_. */
const inline = (s) =>
  esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|\s)_([^_]+)_/g, '$1<em>$2</em>');
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

// ── Parse ──────────────────────────────────────────────────────────────────────
const lines = md.split('\n');
const title = (lines.find((l) => l.startsWith('# ')) ?? '# Test everything')
  .slice(2)
  .replace(/`/g, '');
const intro = [];
const sections = [];
let current;
let group;
let table;
for (const line of lines) {
  if (line.startsWith('# ')) continue;
  if (line.startsWith('## ')) {
    current = { title: line.slice(3), id: slug(line.slice(3)), blocks: [], items: 0 };
    sections.push(current);
    group = undefined;
    table = undefined;
    continue;
  }
  const target = current ? current.blocks : intro;
  const item = /^- \[ \] (.*)$/.exec(line);
  if (item && current) {
    current.items++;
    const id = `${current.id}-${current.items}`;
    if (!group || group.type !== 'items') {
      group = { type: 'items', items: [] };
      target.push(group);
    }
    group.items.push({ id, text: item[1] });
    continue;
  }
  if (line.startsWith('|')) {
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.every((c) => /^-+$/.test(c))) continue;
    if (!table) {
      table = { type: 'table', head: cells, rows: [] };
      target.push(table);
    } else table.rows.push(cells);
    continue;
  }
  table = undefined;
  if (/^\*\*[^*]+\*\*$/.test(line.trim())) {
    target.push({ type: 'sub', text: line.trim().slice(2, -2) });
    group = undefined;
    continue;
  }
  if (/^\s*```/.test(line)) {
    group = group?.type === 'code' ? undefined : { type: 'code', lines: [] };
    if (group) target.push(group);
    continue;
  }
  if (group?.type === 'code') {
    group.lines.push(line.trim());
    continue;
  }
  const bullet = /^(\s*)(?:-|\d+\.) (.*)$/.exec(line);
  if (bullet) {
    if (!group || group.type !== 'list') {
      group = { type: 'list', items: [] };
      target.push(group);
    }
    group.items.push({ depth: bullet[1].length > 0 ? 1 : 0, text: bullet[2] });
    continue;
  }
  if (line.trim() === '---' || line.trim() === '') {
    if (group?.type !== 'code') group = undefined;
    continue;
  }
  target.push({ type: 'p', text: line.trim() });
  group = undefined;
}

// ── Render ─────────────────────────────────────────────────────────────────────
const renderBlocks = (blocks) =>
  blocks
    .map((b) => {
      if (b.type === 'p') return `<p>${inline(b.text)}</p>`;
      if (b.type === 'sub') return `<h3>${inline(b.text)}</h3>`;
      if (b.type === 'code') return `<pre><code>${esc(b.lines.join('\n'))}</code></pre>`;
      if (b.type === 'list')
        return `<ul class="notes">${b.items.map((i) => `<li class="d${i.depth}">${inline(i.text)}</li>`).join('')}</ul>`;
      if (b.type === 'table')
        return `<div class="table"><table><thead><tr>${b.head.map((h) => `<th>${inline(h)}</th>`).join('')}</tr></thead><tbody>${b.rows
          .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></div>`;
      return `<ol class="items">${b.items
        .map(
          (i) => `<li class="item" data-id="${i.id}">
  <div class="item-main"><span class="dot" aria-hidden="true"></span><span class="text">${inline(i.text)}</span></div>
  <div class="actions" role="group" aria-label="Result">
    <button type="button" data-set="ok" title="Works (W)">✓ Works</button>
    <button type="button" data-set="bad" title="Broken (B)">✗ Broken</button>
    <button type="button" data-set="skip" title="Skip (S)">– Skip</button>
    <button type="button" class="note-btn" title="Add a note">+ Note</button>
  </div>
  <textarea class="note" rows="2" placeholder="What did you do, what did you see?" aria-label="Note"></textarea>
</li>`,
        )
        .join('')}</ol>`;
    })
    .join('\n');

const testable = sections.filter((s) => s.items > 0);
const nav = testable
  .map(
    (s) =>
      `<a href="#${s.id}" data-sec="${s.id}"><span class="nav-title">${inline(s.title.replace(/^Session \d+: /, ''))}</span><span class="nav-count" data-count="${s.id}">0/${s.items}</span></a>`,
  )
  .join('');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
:root {
  --bg: #0e1116; --panel: #161b23; --panel2: #1c222c; --line: #2a3240; --text: #e8ebf1;
  --muted: #9aa3b2; --gold: #f4b942; --ok: #4fc685; --bad: #ef6b6b; --skip: #7d8696;
  --radius: 12px;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 90px; }
body { margin: 0; background: var(--bg); color: var(--text);
  font: 15px/1.55 "Segoe UI", system-ui, -apple-system, sans-serif; }
code { background: #232a35; border: 1px solid var(--line); border-radius: 6px; padding: 1px 6px;
  font: 13px Consolas, "Cascadia Code", monospace; color: #ffd98a; }
pre { background: #0a0d12; border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px;
  overflow-x: auto; } pre code { background: none; border: 0; padding: 0; color: #cfe3ff; }
strong { color: #fff; }
header.top { position: sticky; top: 0; z-index: 5; background: rgba(14,17,22,.92);
  backdrop-filter: blur(8px); border-bottom: 1px solid var(--line); }
.top-inner { max-width: 1180px; margin: 0 auto; padding: 12px 20px; display: flex; gap: 16px;
  align-items: center; flex-wrap: wrap; }
.brand { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 17px; }
.orb { width: 26px; height: 26px; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #fff4c2, var(--gold) 60%, #b07a14);
  box-shadow: 0 0 14px rgba(244,185,66,.45); }
.overall { flex: 1; min-width: 220px; }
.bar { height: 8px; background: var(--panel2); border-radius: 99px; overflow: hidden; display: flex; }
.bar span { display: block; height: 100%; transition: width .3s; }
.bar .ok { background: var(--ok); } .bar .bad { background: var(--bad); } .bar .skip { background: var(--skip); }
.summary { font-size: 13px; color: var(--muted); margin-top: 4px; display: flex; gap: 14px; flex-wrap: wrap; }
.summary b.ok { color: var(--ok); } .summary b.bad { color: var(--bad); } .summary b.skip { color: var(--skip); }
.tools { display: flex; gap: 8px; flex-wrap: wrap; }
.btn { background: var(--panel2); color: var(--text); border: 1px solid var(--line); border-radius: 9px;
  padding: 7px 12px; font: inherit; font-size: 14px; cursor: pointer; }
.btn:hover { border-color: #3d4759; } .btn.primary { background: var(--gold); color: #1a1406; border-color: var(--gold); font-weight: 600; }
.btn.primary:hover { filter: brightness(1.06); }
select.btn { padding-inline-end: 28px; }
.layout { max-width: 1180px; margin: 0 auto; padding: 22px 20px 80px; display: grid;
  grid-template-columns: 260px 1fr; gap: 26px; }
nav.side { position: sticky; top: 86px; align-self: start; display: flex; flex-direction: column; gap: 4px; }
nav.side .label { font-size: 12px; text-transform: uppercase; letter-spacing: .08em; color: var(--muted); margin: 0 0 6px 10px; }
nav.side a { display: flex; justify-content: space-between; gap: 10px; align-items: center; padding: 9px 12px;
  border-radius: 9px; color: var(--text); text-decoration: none; font-size: 14px; border: 1px solid transparent; }
nav.side a:hover { background: var(--panel); } nav.side a.active { background: var(--panel); border-color: var(--line); }
.nav-count { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
.nav-count.done { color: var(--ok); } .nav-count.has-bad { color: var(--bad); }
main { min-width: 0; }
.intro, section.sec { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius);
  padding: 20px 22px; margin-bottom: 18px; }
.intro h1 { margin: 0 0 8px; font-size: 26px; }
section.sec > h2 { margin: 0; font-size: 20px; display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.sec-bar { height: 4px; margin: 12px 0 6px; } .sec-bar.bar { background: var(--panel2); }
h3 { font-size: 15px; color: var(--gold); margin: 18px 0 8px; }
ul.notes { margin: 8px 0; padding-inline-start: 20px; } ul.notes li.d1 { margin-inline-start: 18px; list-style: circle; }
ol.items { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.item { background: var(--panel2); border: 1px solid var(--line); border-radius: 10px; padding: 11px 12px;
  display: grid; grid-template-columns: 1fr auto; gap: 8px 14px; align-items: center; transition: border-color .2s, opacity .2s; }
.item-main { display: flex; gap: 10px; align-items: flex-start; }
.dot { flex: none; width: 12px; height: 12px; border-radius: 50%; margin-top: 6px; border: 2px solid #4a5468; }
.item[data-state="ok"] { border-color: rgba(79,198,133,.45); } .item[data-state="ok"] .dot { background: var(--ok); border-color: var(--ok); }
.item[data-state="bad"] { border-color: rgba(239,107,107,.6); } .item[data-state="bad"] .dot { background: var(--bad); border-color: var(--bad); }
.item[data-state="skip"] { opacity: .62; } .item[data-state="skip"] .dot { background: var(--skip); border-color: var(--skip); }
.item[data-state="ok"] .text { color: #c9d1dd; }
.actions { display: flex; gap: 6px; }
.actions button { background: transparent; color: var(--muted); border: 1px solid var(--line); border-radius: 8px;
  padding: 5px 10px; font: inherit; font-size: 13px; cursor: pointer; white-space: nowrap; }
.actions button:hover { color: var(--text); border-color: #3d4759; }
.item[data-state="ok"] [data-set="ok"] { background: var(--ok); color: #06210f; border-color: var(--ok); }
.item[data-state="bad"] [data-set="bad"] { background: var(--bad); color: #2a0606; border-color: var(--bad); }
.item[data-state="skip"] [data-set="skip"] { background: var(--skip); color: #0d0f13; border-color: var(--skip); }
.note { grid-column: 1 / -1; display: none; width: 100%; background: #0f1319; color: var(--text);
  border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; font: inherit; font-size: 14px; resize: vertical; }
.item[data-state="bad"] .note, .item.has-note .note, .item.note-open .note { display: block; }
.actions .note-btn { border-style: dashed; }
.note:focus, .actions button:focus-visible, .btn:focus-visible, nav.side a:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
.item.hidden { display: none; }
.table { overflow-x: auto; } table { border-collapse: collapse; width: 100%; font-size: 14px; }
th, td { text-align: start; padding: 8px 10px; border-bottom: 1px solid var(--line); vertical-align: top; }
th { color: var(--muted); font-weight: 600; }
.toast { position: fixed; bottom: 22px; left: 50%; transform: translateX(-50%) translateY(30px); opacity: 0;
  background: var(--ok); color: #06210f; padding: 10px 18px; border-radius: 10px; font-weight: 600; transition: .25s; pointer-events: none; }
.toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
.hint { font-size: 13px; color: var(--muted); }
@media (max-width: 860px) { .layout { grid-template-columns: 1fr; } nav.side { position: static; } .item { grid-template-columns: 1fr; } }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; scroll-behavior: auto !important; } }
@media print { header.top, nav.side, .actions, .tools { display: none; } body { background: #fff; color: #000; }
  .intro, section.sec, .item { background: #fff; border-color: #ccc; } .note { display: block; } }
</style>
</head>
<body>
<header class="top"><div class="top-inner">
  <div class="brand"><span class="orb" aria-hidden="true"></span>${esc(title)}</div>
  <div class="overall">
    <div class="bar" id="bar"><span class="ok"></span><span class="bad"></span><span class="skip"></span></div>
    <div class="summary" id="summary"></div>
  </div>
  <div class="tools">
    <select class="btn" id="filter" aria-label="Show">
      <option value="all">Show all</option><option value="todo">Not tested yet</option>
      <option value="bad">Broken</option><option value="ok">Works</option>
    </select>
    <button class="btn primary" id="copy" type="button">Copy report</button>
    <button class="btn" id="reset" type="button" title="Clear every result">Reset</button>
  </div>
</div></header>
<div class="layout">
  <nav class="side" aria-label="Sessions"><div class="label">Sessions</div>${nav}
    <p class="hint" style="margin:14px 10px 0">Keys: hover an item, then <b>W</b> works, <b>B</b> broken, <b>S</b> skip. Results stay in this browser.</p>
  </nav>
  <main>
    <div class="intro"><h1>${esc(title)}</h1>${renderBlocks(intro)}</div>
    ${sections
      .map(
        (s) => `<section class="sec" id="${s.id}" data-sec="${s.id}">
  <h2><span>${inline(s.title)}</span>${s.items ? `<span class="nav-count" data-count="${s.id}">0/${s.items}</span>` : ''}</h2>
  ${s.items ? `<div class="bar sec-bar" data-bar="${s.id}"><span class="ok"></span><span class="bad"></span><span class="skip"></span></div>` : ''}
  ${renderBlocks(s.blocks)}
</section>`,
      )
      .join('\n')}
  </main>
</div>
<div class="toast" id="toast">Copied</div>
<script>
(() => {
  const KEY = 'gl-test-everything-v1';
  const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  const items = [...document.querySelectorAll('.item')];
  const save = () => localStorage.setItem(KEY, JSON.stringify(saved));
  const textOf = (li) => li.querySelector('.text').textContent.trim();
  const sectionOf = (li) => li.closest('section');

  function paint(li) {
    const s = saved[li.dataset.id] || {};
    if (s.state) li.dataset.state = s.state; else delete li.dataset.state;
    const note = li.querySelector('.note');
    if (note.value !== (s.note || '')) note.value = s.note || '';
    li.classList.toggle('has-note', !!s.note);
  }
  function setBar(bar, ok, bad, skip, total) {
    const [a, b, c] = bar.children;
    a.style.width = (ok / total * 100) + '%'; b.style.width = (bad / total * 100) + '%'; c.style.width = (skip / total * 100) + '%';
  }
  function totals() {
    let ok = 0, bad = 0, skip = 0;
    document.querySelectorAll('section.sec').forEach((sec) => {
      const list = [...sec.querySelectorAll('.item')]; if (!list.length) return;
      const n = { ok: 0, bad: 0, skip: 0 };
      list.forEach((li) => { const st = (saved[li.dataset.id] || {}).state; if (st) n[st]++; });
      ok += n.ok; bad += n.bad; skip += n.skip;
      const done = n.ok + n.bad + n.skip;
      document.querySelectorAll('[data-count="' + sec.id + '"]').forEach((el) => {
        el.textContent = done + '/' + list.length;
        el.classList.toggle('done', done === list.length && !n.bad);
        el.classList.toggle('has-bad', n.bad > 0);
      });
      const bar = sec.querySelector('[data-bar]'); if (bar) setBar(bar, n.ok, n.bad, n.skip, list.length);
    });
    const total = items.length, done = ok + bad + skip;
    setBar(document.getElementById('bar'), ok, bad, skip, total);
    document.getElementById('summary').innerHTML =
      '<span>' + done + ' of ' + total + ' tested</span><b class="ok">' + ok + ' work</b><b class="bad">' + bad + ' broken</b><b class="skip">' + skip + ' skipped</b>';
  }
  function set(li, state) {
    const s = saved[li.dataset.id] || (saved[li.dataset.id] = {});
    s.state = s.state === state ? undefined : state;
    if (!s.state && !s.note) delete saved[li.dataset.id];
    save(); paint(li); totals(); applyFilter();
    if (s.state === 'bad') li.querySelector('.note').focus();
  }
  items.forEach((li) => {
    paint(li);
    li.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', () => set(li, b.dataset.set)));
    li.querySelector('.note-btn').addEventListener('click', () => {
      li.classList.add('note-open');
      li.querySelector('.note').focus();
    });
    li.querySelector('.note').addEventListener('input', (e) => {
      const s = saved[li.dataset.id] || (saved[li.dataset.id] = {});
      s.note = e.target.value; if (!s.state && !s.note) delete saved[li.dataset.id];
      li.classList.toggle('has-note', !!s.note); save();
    });
  });
  let hovered;
  items.forEach((li) => li.addEventListener('mouseenter', () => (hovered = li)));
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('textarea, select, input') || e.ctrlKey || e.metaKey || e.altKey || !hovered) return;
    const map = { w: 'ok', b: 'bad', s: 'skip' }; const st = map[e.key.toLowerCase()];
    if (st) { e.preventDefault(); set(hovered, st); }
  });
  const filter = document.getElementById('filter');
  function applyFilter() {
    const f = filter.value;
    items.forEach((li) => {
      const st = (saved[li.dataset.id] || {}).state;
      li.classList.toggle('hidden', f === 'todo' ? !!st : f === 'all' ? false : st !== f);
    });
  }
  filter.addEventListener('change', applyFilter);
  document.getElementById('copy').addEventListener('click', async () => {
    const out = ['Test report (try/all) — ' + new Date().toLocaleString()];
    const line = (li, mark) => {
      const s = saved[li.dataset.id] || {};
      return '- ' + mark + ' ' + textOf(li).replace(/\\s+/g, ' ') + (s.note ? '\\n    note: ' + s.note.trim().replace(/\\n/g, ' / ') : '');
    };
    const groups = { bad: [], ok: [], skip: [], todo: [] };
    items.forEach((li) => { const st = (saved[li.dataset.id] || {}).state || 'todo'; groups[st].push(li); });
    const sec = (li) => sectionOf(li).querySelector('h2 span').textContent;
    const block = (title, list, mark) => {
      if (!list.length) return;
      out.push('', '## ' + title + ' (' + list.length + ')');
      let last;
      list.forEach((li) => { const s = sec(li); if (s !== last) { out.push('[' + s + ']'); last = s; } out.push(line(li, mark)); });
    };
    block('Broken', groups.bad, '✗'); block('Works', groups.ok, '✓'); block('Skipped', groups.skip, '–');
    out.push('', 'Not tested yet: ' + groups.todo.length);
    const text = out.join('\\n');
    try { await navigator.clipboard.writeText(text); }
    catch { const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); }
    const toast = document.getElementById('toast'); toast.textContent = 'Report copied: paste it to Claude';
    toast.classList.add('show'); setTimeout(() => toast.classList.remove('show'), 1800);
  });
  document.getElementById('reset').addEventListener('click', () => {
    if (!confirm('Clear every result and note?')) return;
    for (const k of Object.keys(saved)) delete saved[k];
    save(); items.forEach(paint); totals(); applyFilter();
  });
  // Highlight the session in view.
  const links = new Map([...document.querySelectorAll('nav.side a')].map((a) => [a.dataset.sec, a]));
  const spy = new IntersectionObserver((entries) => entries.forEach((en) => {
    if (!en.isIntersecting) return;
    links.forEach((a) => a.classList.remove('active'));
    links.get(en.target.id)?.classList.add('active');
  }), { rootMargin: '-40% 0px -55% 0px' });
  document.querySelectorAll('section.sec').forEach((sec) => spy.observe(sec));
  totals();
})();
</script>
</body>
</html>
`;

writeFileSync(join(root, 'docs', 'test-everything.html'), html);
console.log(
  `wrote docs/test-everything.html: ${sections.length} sections, ${testable.reduce((n, s) => n + s.items, 0)} items`,
);
