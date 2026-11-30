/**
 * The app's look for the pages made as plain HTML (My progress, the weekly summary, connect a
 * phone): the same night-and-gold as the rest of the main window. Added to the page when it is
 * shown in the main window (webContents.insertCSS), so the pages themselves (also used outside
 * the app) stay as they are. Pages without scripts and with a strict CSP: system fonts only.
 */
export const STATIC_PAGE_CSS = `
:root{color-scheme:dark}
html{background:#0a0c16;min-height:100%}
body{min-height:100vh;box-sizing:border-box}
body{
  font-family:"Segoe UI Variable Text","Segoe UI","Noto Sans Arabic",system-ui,Tahoma,sans-serif !important;
  margin:0 !important;padding:30px 34px 48px !important;max-width:1060px;
  color:#f0f1f8 !important;
  background:
    radial-gradient(800px 420px at 90% -10%,#1c1a3f,transparent 70%),
    radial-gradient(600px 360px at -10% 110%,#1a1430,transparent 70%),#0a0c16 !important;
  background-attachment:fixed !important;
  -webkit-font-smoothing:antialiased;
}
h1{
  font-family:"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;
  font-size:32px !important;font-weight:750;letter-spacing:-.02em;margin:0 0 6px !important;
}
h2{
  display:flex;align-items:center;gap:8px;
  font-family:"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;
  font-size:17px !important;font-weight:650;margin:30px 0 12px !important;color:#f0f1f8;
}
h2::before{content:"";width:4px;height:18px;border-radius:2px;background:#f5b83d;box-shadow:0 0 10px #f5b83d99}
.sub{color:#b7bcd2 !important;margin:0 0 20px !important;font-size:15px}
small,.note{color:#8a90aa !important}

/* Number tiles. */
.cards{display:grid !important;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:14px !important;margin:0 0 24px !important}
.cards .card{
  position:relative;overflow:hidden;min-width:0 !important;
  padding:16px 18px !important;border-radius:16px !important;
  background:linear-gradient(160deg,#171b34,#11142a) !important;
  border:1px solid rgb(255 255 255 / .07);
  color:#8a90aa;font-size:13px;font-weight:600;
}
.cards .card::after{content:"";position:absolute;inset:auto 0 0 0;height:3px;background:#f5b83d;opacity:.8}
.cards .card b{
  display:block;font-family:"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;
  font-size:32px !important;font-weight:700;line-height:1.15;color:#f0f1f8;margin-bottom:2px;
  font-variant-numeric:tabular-nums;
}
.cards .card.strong::after{background:#4fc685}.cards .card.learning::after{background:#8b7bff}
.cards .card.weak::after{background:#ff9f43}.cards .card.not-seen::after{background:#646a86}
.strong{color:#4fc685 !important}.learning{color:#a99dff !important}.weak{color:#ff9f43 !important}.not-seen{color:#8a90aa !important}
.cards .card.strong b,.cards .card.learning b,.cards .card.weak b,.cards .card.not-seen b{color:inherit}

/* The lessons table as a card. */
table{
  width:100%;border-collapse:separate !important;border-spacing:0;overflow:hidden;
  border-radius:16px;background:#11142a;border:1px solid rgb(255 255 255 / .07);
}
th,td{padding:12px 14px !important;border-bottom:1px solid rgb(255 255 255 / .06) !important}
thead th{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#8a90aa;background:#171b34}
tbody tr:last-child th,tbody tr:last-child td{border-bottom:0 !important}
tbody th{font-weight:650}
.bar div{height:10px !important;border-radius:99px !important;background:#20253f !important}
.bar .strong{background:#4fc685 !important}.bar .learning{background:#8b7bff !important}
.bar .weak{background:#ff9f43 !important}.bar .not-seen{background:#2a3050 !important}

/* Lists, mistakes, the calendar, badges. */
ul{padding-inline-start:20px}li{margin:6px 0;line-height:1.5}
.mistake{background:#11142a !important;border:1px solid rgb(255 255 255 / .07);border-radius:14px !important;padding:14px 16px !important}
.mistake .right{color:#4fc685 !important}
.calendar{gap:5px !important}
.day{border-radius:5px !important;background:#20253f !important}
.day.some{background:#8b7bff66 !important}.day.met{background:#f5b83d !important;box-shadow:0 0 8px #f5b83d88}
.day.shield{background:#2b2550 !important}
.badge{border-radius:999px !important}
p.badge:not(.checked):not(.outdated){background:linear-gradient(90deg,#2b2550,#1d1a3a) !important;border:1px solid #8b7bff !important;border-radius:14px !important}
textarea{
  width:100%;box-sizing:border-box;min-height:150px;font:inherit;line-height:1.55;
  background:#11142a !important;color:#f0f1f8 !important;border:1px solid rgb(255 255 255 / .1) !important;
  border-radius:14px !important;padding:14px 16px !important;
}

/* Connect a phone. */
.phone{max-width:560px;margin:0 auto;text-align:center}
.phone h1{margin-bottom:22px !important}
.phone .qr{display:inline-block;padding:14px;border-radius:22px;background:#fff;box-shadow:0 0 0 6px #f5b83d33,0 20px 50px -10px #000}
.phone .qr img{display:block;padding:0 !important;background:none !important}
.phone ol{text-align:start;background:#11142a;border:1px solid rgb(255 255 255 / .07);border-radius:16px;padding:16px 20px 16px 40px;line-height:1.7}
[dir="rtl"] .phone ol{padding:16px 40px 16px 20px}
`;
