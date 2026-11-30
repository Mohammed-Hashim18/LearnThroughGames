p = 'apps/desktop/src/main/index.ts'
s = open(p, encoding='utf8').read()


def rep(old, new):
    global s
    assert old in s, old[:80]
    s = s.replace(old, new, 1)


rep("import { createPageHost, type Page } from './pages.ts';",
    "import { STATIC_PAGE_CSS } from './page-style.ts';\nimport { createPageHost, type Page } from './pages.ts';")
for name in ['weeklyWindow', 'reportWindow', 'phoneWindow']:
    rep(f"""  await {name}.webContents.loadURL(`data:text/html;charset=utf-8,${{encodeURIComponent(html)}}`);
  {name}.show();""", f"""  await {name}.webContents.loadURL(`data:text/html;charset=utf-8,${{encodeURIComponent(html)}}`);
  await {name}.webContents.insertCSS(STATIC_PAGE_CSS);
  {name}.show();""")
rep("""<body><h2>${esc(text.title)}</h2><img src="${qr}" alt="QR"><small>${esc(url)}</small>
<ol>${text.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol><small>${esc(text.valid)}</small><small>${esc(text.firewall)}</small></body></html>`;""",
    """<body><div class="phone"><h1>${esc(text.title)}</h1><div class="qr"><img src="${qr}" alt="QR"></div><small>${esc(url)}</small>
<ol>${text.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol><small>${esc(text.valid)}</small><small>${esc(text.firewall)}</small></div></body></html>`;""")
open(p, 'w', encoding='utf8', newline='\n').write(s)
print('ok')
