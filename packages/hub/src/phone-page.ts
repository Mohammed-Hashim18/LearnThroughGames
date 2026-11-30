import { LOCALES } from '@game-learning/locales';
// The phone answer pad: one small page served by the phone gateway (no build step, no framework).
// Kept as plain strings so the installed app needs no extra files.

export const PHONE_PAGE = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#14161c">
<title>Game Learning</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; background: #14161c; color: #eef0f4;
    font: 18px/1.5 system-ui, "Segoe UI", Tahoma, sans-serif; }
  main { max-width: 560px; margin: 0 auto; padding: 18px 16px 40px; }
  .top { display: flex; justify-content: space-between; color: #a7adbb; font-size: 14px; }
  .reason { color: #ffd479; margin: 14px 0 6px; font-size: 15px; }
  .prompt { font-size: 22px; font-weight: 600; margin: 0 0 16px; }
  button, input { font: inherit; color: inherit; }
  .choice { display: flex; gap: 12px; align-items: center; width: 100%; text-align: start;
    margin: 8px 0; padding: 14px 16px; border-radius: 14px; border: 1px solid #3a4152;
    background: #1f232c; }
  .choice:active { background: #2a3140; }
  .num { min-width: 28px; height: 28px; border-radius: 8px; background: #e8c46a; color: #14161c;
    display: inline-flex; align-items: center; justify-content: center; font-weight: 700; }
  input { width: 100%; padding: 14px; border-radius: 14px; border: 2px solid #3a4152;
    background: #1b1f29; font-size: 20px; }
  .row { display: flex; gap: 10px; margin-top: 12px; }
  .small { background: none; border: none; color: #a7adbb; padding: 10px; }
  .primary { background: #2f6fde; border: none; border-radius: 14px; padding: 14px 20px; }
  .picked { color: #9fe0b5; margin: 6px 0 10px; }
  .tip { color: #a8dcff; border-inline-start: 3px solid #7cc8ff; padding-inline-start: 8px; }
  .pair { padding: 8px 12px; border-radius: 10px; background: #1b1f29; margin: 6px 0; }
  .pair.current { outline: 2px solid #6fb3ff; }
  .good { color: #5fd38d; font-size: 24px; font-weight: 700; }
  .bad { color: #ffb454; font-size: 24px; font-weight: 700; }
  .center { text-align: center; color: #a7adbb; margin-top: 30vh; }
  .daily { margin: 18px 0; padding: 16px; border-radius: 16px; background: #1d2233;
    border: 1px solid #39406a; }
  .daily h2 { margin: 0 0 6px; font-size: 20px; color: #ffd479; }
  .daily p { margin: 6px 0; color: #c9cede; }
  .daily .primary { width: 100%; margin-top: 10px; font-weight: 600; }
  .dots { display: flex; gap: 6px; margin: 10px 0 4px; }
  .dot { width: 14px; height: 14px; border-radius: 50%; background: #343a4f; }
  .dot.on { background: #5fd38d; }
  .streak { color: #ffb454; font-weight: 600; }
  button:focus-visible { outline: 3px solid #6fb3ff; outline-offset: 2px; }
  .hint { background: rgba(255,214,102,.12); border: 1px solid rgba(255,214,102,.35); border-radius: 10px; padding: 10px 12px; }
</style>
</head>
<body>
<main id="app" aria-live="polite"><p class="center">…</p></main>
<script src="/phone.js"></script>
</body>
</html>`;

/** The phone page's text (from @game-learning/locales), safe to embed in a script. */
const PHONE_TEXT = JSON.stringify({ ar: LOCALES.ar.phone.page, en: LOCALES.en.phone.page }).replace(
  /</g,
  '\\u003c',
);
/** The question of the day's text. */
const DAILY_TEXT = JSON.stringify({ ar: LOCALES.ar.daily, en: LOCALES.en.daily }).replace(
  /</g,
  '\\u003c',
);

export const PHONE_SCRIPT = `(function () {
  'use strict';
  var KINDS = ['multiple-choice', 'true-false', 'typed', 'ordering', 'matching'];
  var T = ${PHONE_TEXT};
  var D = ${DAILY_TEXT};
  var app = document.getElementById('app');
  var lang = (navigator.language || 'ar').indexOf('ar') === 0 ? 'ar' : 'en';
  var socket = null, state = null, challenge = null, picked = [], xp = 0, audio = null, today = null, studyBreak = null, hint = null, typed = "";
  var daily = null, dailyQ = null, dailyLang = null;

  function t(key) { return (T[lang] || T.en)[key] || key; }
  function d(key, vars) {
    var text = (D[lang] || D.en)[key] || key;
    Object.keys(vars || {}).forEach(function (k) { text = text.split('{' + k + '}').join(String(vars[k])); });
    return text;
  }
  function setLang(l) {
    lang = (l || 'ar').indexOf('ar') === 0 ? 'ar' : 'en';
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }
  function el(tag, props, children) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === 'onclick') node.addEventListener('click', props[k]);
      else if (k === 'text') node.textContent = props[k];
      else node.setAttribute(k, props[k]);
    });
    (children || []).forEach(function (c) { if (c) node.appendChild(c); });
    return node;
  }
  function show(nodes) { app.replaceChildren.apply(app, nodes.filter(function (n) { return n; })); }
  function message(text) { show([el('p', { class: 'center', text: text })]); }
  function send(m) { if (socket && socket.readyState === 1) socket.send(JSON.stringify(m)); }

  // ── Pairing ────────────────────────────────────────────────────────────────
  function start() {
    var match = /pair=([0-9a-f]+)/.exec(location.hash);
    if (match) {
      history.replaceState(null, '', location.pathname);
      fetch('/pair', { method: 'POST', body: JSON.stringify({ code: match[1], name: phoneName() }) })
        .then(function (r) { if (!r.ok) throw new Error('pair'); return r.json(); })
        .then(function (d) { localStorage.setItem('gl-token', d.token); connect(); })
        .catch(function () { message(t('pair')); });
    } else if (localStorage.getItem('gl-token')) {
      connect();
    } else {
      message(t('pair'));
    }
  }
  function phoneName() {
    var ua = navigator.userAgent;
    return /iPhone|iPad/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android phone' : 'Phone';
  }

  // ── Connection ─────────────────────────────────────────────────────────────
  function connect() {
    socket = new WebSocket('ws://' + location.host + '/');
    socket.onopen = function () {
      send({ type: 'hello', protocol: '1', role: 'client', token: localStorage.getItem('gl-token'),
        client: { id: 'phone', name: phoneName(), version: '1' },
        surface: { kind: 'phone', input: ['touch'], audio: true, questionKinds: KINDS } });
      render();
    };
    socket.onmessage = function (e) { handle(JSON.parse(e.data)); };
    socket.onclose = function (e) {
      if (e.code === 4001) { localStorage.removeItem('gl-token'); message(t('pair')); return; }
      message(t('offline'));
      setTimeout(connect, 3000);
    };
  }

  function handle(m) {
    if (m.type === 'state') { xp = m.xp; today = m.today || null; daily = m.daily || null; if (!challenge && !dailyQ) render(); }
    if (m.type === 'daily.question') {
      dailyQ = m; picked = []; typed = ''; dailyLang = m.language; setLang(m.language);
      if (audio) audio.pause();
      audio = m.audioUrl ? new Audio(m.audioUrl) : null;
      if (!challenge) render();
    }
    if (m.type === 'daily.feedback' && dailyQ && m.id === dailyQ.id) {
      if (!challenge) renderDailyFeedback(m); else dailyQ = null;
    }
    if (m.type === 'challenge') {
      challenge = m; picked = []; hint = null; typed = ''; state = 'question'; setLang(m.language);
      if (m.timeLimitSeconds) {
        var started = Date.now(), limit = m.timeLimitSeconds, id = m.id;
        var tick = setInterval(function () {
          var node = document.getElementById('timer');
          if (!challenge || challenge.id !== id || !node) { if (!challenge || challenge.id !== id) clearInterval(tick); return; }
          node.textContent = '⏱ ' + Math.max(0, limit - Math.floor((Date.now() - started) / 1000));
        }, 250);
      }
      if (audio) audio.pause();
      audio = m.audioUrl ? new Audio(m.audioUrl) : null;
      if (audio) audio.play().catch(function () {});
      render();
    }
    if (m.type === 'break') {
      studyBreak = m.state === 'ended' ? null : m;
      if (!challenge) render();
    }
    if (m.type === 'lesson') {
      setLang(m.language);
      show([
        el('div', { class: 'reason', text: t('lesson') }),
        el('div', { class: 'prompt', text: '📖 ' + m.title }),
        el('p', { text: m.body.replace(/[*_#>]/g, '') }),
        el('div', { class: 'row' }, [el('button', { class: 'primary', text: t('ok'), onclick: function () {
          send({ type: 'lesson.done', lessonId: m.id }); message(t('wait')); } })])
      ]);
    }
    if (m.type === 'fact' && !challenge) {
      setLang(m.language);
      show([el('p', { class: 'center', text: '💡 ' + m.text + (m.source ? '  · ' + m.source : '') })]);
      setTimeout(function () { if (!challenge) render(); }, 8000);
    }
    if (m.type === 'hint' && challenge && m.challengeId === challenge.id && state === 'question') {
      hint = m; render();
    }
    if (m.type === 'feedback' && challenge && m.challengeId === challenge.id) {
      state = 'feedback'; renderFeedback(m);
      setTimeout(function () { if (state === 'feedback') { challenge = null; state = null; render(); } }, 8000);
    }
  }

  // ── Screens ────────────────────────────────────────────────────────────────
  function render() {
    if (!challenge && !dailyQ) {
      show([el('div', { class: 'top' }, [el('span', { text: '⭐ ' + xp + ' ' + t('xp') }),
        today ? el('span', { text: '📅 ' + Math.min(today.answered, today.goal) + '/' + today.goal }) : null]),
        studyBreak ? el('div', { class: 'reason', text: t('break') + ': ' + studyBreak.done + '/' + studyBreak.needed }) : null,
        studyBreak && studyBreak.skippable ? el('button', { class: 'small', text: t('skip'), onclick: function () {
          send({ type: 'break.skip', breakId: studyBreak.id }); studyBreak = null; render(); } }) : null,
        dailyCard(),
        el('p', { class: daily ? 'reason' : 'center', text: t('wait') })]);
      return;
    }
    var q = challenge || dailyQ;
    var v = q.view;
    var reason = challenge
      ? ({ 'player.died': t('died'), 'player.rested': t('rested'), 'warm-up': t('warmup') }[challenge.reason] || t('question'))
      : (dailyQ.step === 0 ? '📅 ' + d('title') : '🔁 ' + d('review') + ' · ' + d('step', { step: dailyQ.step + 1, steps: dailyQ.steps }));
    var parts = [el('div', { class: 'reason', text: reason })];
    if (challenge && challenge.timeLimitSeconds) parts.push(el('div', { id: 'timer', class: 'reason' }));
    parts.push(el('div', { class: 'prompt', text: v.prompt }));
    var removed = hint ? hint.removeChoices : [];
    if (v.kind === 'multiple-choice') v.choices.forEach(function (c, i) {
      var b = choice(i + 1, c, function () { answer({ kind: 'choice', index: i }); });
      if (removed.indexOf(i) >= 0) { b.disabled = true; b.style.opacity = '0.3'; b.style.textDecoration = 'line-through'; }
      parts.push(b);
    });
    if (v.kind === 'true-false') {
      parts.push(choice(1, t('yes'), function () { answer({ kind: 'boolean', value: true }); }));
      parts.push(choice(2, t('no'), function () { answer({ kind: 'boolean', value: false }); }));
    }
    if (v.kind === 'typed') {
      var input = el('input', { placeholder: t('type'), dir: 'auto', maxlength: '200' });
      input.value = typed; input.oninput = function () { typed = input.value; };
      parts.push(input, el('div', { class: 'row' }, [el('button', { class: 'primary', text: t('send'), onclick: function () {
        if (input.value.trim()) answer({ kind: 'text', value: input.value.trim() }); } })]));
      setTimeout(function () { input.focus(); }, 50);
    }
    if (v.kind === 'ordering' || v.kind === 'matching') parts = parts.concat(pickParts(v));
    if (challenge && hint && hint.text) parts.push(el('p', { class: 'hint', text: '💡 ' + (hint.title ? hint.title + ': ' : '') + hint.text.replace(/[*_#>]/g, '') }));
    var row = [el('button', { class: 'small', text: t('later'), onclick: function () {
      if (challenge) { send({ type: 'dismiss', challengeId: challenge.id }); challenge = null; } else dailyQ = null;
      render(); } })];
    var hintsLeft = !challenge ? 0 : hint ? hint.remaining : (challenge.hints || 0);
    if (hintsLeft > 0) row.push(el('button', { class: 'small', text: t('hint') + ' · ' + hintsLeft, onclick: function () { send({ type: 'hint.request', challengeId: challenge.id }); } }));
    if (audio) row.push(el('button', { class: 'small', text: t('listen'), onclick: function () { audio.currentTime = 0; audio.play().catch(function () {}); } }));
    parts.push(el('div', { class: 'row' }, row));
    show(parts);
  }

  function pickParts(v) {
    var items = v.kind === 'ordering' ? v.items : v.right;
    var total = v.kind === 'ordering' ? items.length : v.left.length;
    var parts = [];
    if (v.kind === 'matching') v.left.forEach(function (left, i) {
      parts.push(el('div', { class: 'pair' + (i === picked.length ? ' current' : ''), text: left + ' ← ' + (picked[i] || (i === picked.length ? '?' : '')) }));
    });
    else if (picked.length) parts.push(el('div', { class: 'picked', text: picked.map(function (p, i) { return (i + 1) + '. ' + p; }).join('   ') }));
    parts.push(el('div', { class: 'reason', text: v.kind === 'ordering' ? t('order') : t('match') }));
    items.filter(function (it) { return picked.indexOf(it) < 0; }).forEach(function (it, i) {
      parts.push(choice(i + 1, it, function () {
        picked.push(it);
        if (picked.length === total) answer(v.kind === 'ordering' ? { kind: 'order', items: picked } : { kind: 'pairs', right: picked });
        else render();
      }));
    });
    if (picked.length) parts.push(el('button', { class: 'small', text: t('undo'), onclick: function () { picked.pop(); render(); } }));
    return parts;
  }

  function choice(n, label, onclick) {
    return el('button', { class: 'choice', onclick: onclick }, [el('span', { class: 'num', text: String(n) }), el('span', { text: label })]);
  }

  function answer(a) {
    if (challenge) send({ type: 'answer', challengeId: challenge.id, answer: a });
    else if (dailyQ) send({ type: 'daily.answer', id: dailyQ.id, answer: a });
  }

  // ── Question of the day ────────────────────────────────────────────────────
  function dailyCard() {
    if (!daily) return null;
    if (dailyLang) setLang(dailyLang);
    var left = Math.max(0, daily.needed - daily.done);
    var parts = [el('h2', { text: '📅 ' + d('title') })];
    if (daily.dayStreak > 0) parts.push(el('p', { class: 'streak', text: '🔥 ' + daily.dayStreak + ' ' + d('streak') }));
    if (!daily.answered) {
      parts.push(el('p', { text: d('intro') }));
      if (daily.xp > 0) parts.push(el('p', { text: d('reward', { xp: daily.xp }) }));
      parts.push(el('button', { class: 'primary', text: d('start'), onclick: askDaily }));
    } else {
      parts.push(dots(daily.done, daily.needed));
      if (left > 0) {
        parts.push(el('p', { text: daily.shields ? '🛡 ' + d('more', { left: left }) : d('moreNoShield', { left: left }) }));
        parts.push(el('button', { class: 'primary', text: '🔁 ' + d('review'), onclick: askDaily }));
      } else {
        parts.push(el('p', { text: daily.shields ? '🛡 ' + d('done') : d('doneNoShield') }));
        parts.push(el('p', { text: d('doneToday') }));
      }
    }
    return el('section', { class: 'daily', 'aria-label': d('title') }, parts);
  }
  function dots(done, needed) {
    var row = el('div', { class: 'dots', role: 'img', 'aria-label': done + '/' + needed });
    for (var i = 0; i < needed; i++) row.appendChild(el('span', { class: 'dot' + (i < done ? ' on' : '') }));
    return row;
  }
  function askDaily() { send({ type: 'daily.ask' }); }
  function renderDailyFeedback(f) {
    var view = dailyQ.view;
    var parts = [el('div', { class: f.correct ? 'good' : 'bad', text: f.correct ? '✅ ' + d('right') : '💡 ' + d('wrong') })];
    if (!f.correct) parts.push(el('p', { text: d('answer') + ': ' + answerText(f.correctAnswer, view) }));
    if (f.explanation) parts.push(el('p', { text: f.explanation }));
    f.rewards.forEach(function (r) { parts.push(el('p', { class: 'picked', text: '+' + r.amount + ' ' + d('xp') + ' · ' + d('praise') })); });
    parts.push(dots(f.done, f.needed));
    var left = Math.max(0, f.needed - f.done);
    var shields = daily && daily.shields;
    parts.push(el('p', { text: left > 0 ? (shields ? '🛡 ' + d('more', { left: left }) : d('moreNoShield', { left: left })) : (shields ? '🛡 ' + d('done') : d('doneNoShield')) }));
    var row = [];
    if (left > 0) row.push(el('button', { class: 'primary', text: d('next'), onclick: function () { dailyQ = null; askDaily(); } }));
    row.push(el('button', { class: left > 0 ? 'small' : 'primary', text: left > 0 ? d('later') : t('ok'), onclick: function () { dailyQ = null; render(); } }));
    parts.push(el('div', { class: 'row' }, row));
    show(parts);
  }

  function renderFeedback(f) {
    var parts = [el('div', { class: f.correct ? 'good' : 'bad', text: f.correct ? '✅ ' + t('right') : f.timedOut ? '⏱ ' + t('timeup') : '💡 ' + t('wrong') })];
    if (!f.correct) parts.push(el('p', { text: t('answer') + ': ' + answerText(f.correctAnswer, challenge.view) }));
    if (f.explanation) parts.push(el('p', { text: f.explanation }));
    if (f.tip) parts.push(el('p', { class: 'tip', text: t('tip') + ': ' + f.tip }));
    f.rewards.forEach(function (r) { parts.push(el('p', { class: 'picked', text: '+' + r.amount + ' ' + (r.name === 'xp' ? t('xp') : r.name === 'currency.grant' ? 'Geo' : r.name) })); });
    parts.push(el('div', { class: 'row' }, [el('button', { class: 'primary', text: t('ok'), onclick: function () { challenge = null; state = null; render(); } })]));
    show(parts);
  }

  function answerText(a, v) {
    if (a.kind === 'choice') return v.choices[a.index];
    if (a.kind === 'boolean') return a.value ? t('yes') : t('no');
    if (a.kind === 'text') return a.value;
    if (a.kind === 'order') return a.items.join(lang === 'ar' ? ' ← ' : ' → ');
    if (a.kind === 'pairs') return v.left.map(function (l, i) { return l + ': ' + a.right[i]; }).join(' · ');
    return '';
  }

  setLang(lang);
  start();
})();`;
