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
  .hint { background: rgba(255,214,102,.12); border: 1px solid rgba(255,214,102,.35); border-radius: 10px; padding: 10px 12px; }
</style>
</head>
<body>
<main id="app"><p class="center">…</p></main>
<script src="/phone.js"></script>
</body>
</html>`;

/** The phone page's text (from @game-learning/locales), safe to embed in a script. */
const PHONE_TEXT = JSON.stringify({ ar: LOCALES.ar.phone.page, en: LOCALES.en.phone.page }).replace(
  /</g,
  '\\u003c',
);

export const PHONE_SCRIPT = `(function () {
  'use strict';
  var KINDS = ['multiple-choice', 'true-false', 'typed', 'ordering', 'matching'];
  var T = ${PHONE_TEXT};
  var app = document.getElementById('app');
  var lang = (navigator.language || 'ar').indexOf('ar') === 0 ? 'ar' : 'en';
  var socket = null, state = null, challenge = null, picked = [], xp = 0, audio = null, today = null, studyBreak = null, hint = null, typed = "";

  function t(key) { return (T[lang] || T.en)[key] || key; }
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
  function show(nodes) { app.replaceChildren.apply(app, nodes); }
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
    if (m.type === 'state') { xp = m.xp; today = m.today || null; if (!challenge) render(); }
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
      setTimeout(function () { if (state === 'feedback') { challenge = null; render(); } }, 8000);
    }
  }

  // ── Screens ────────────────────────────────────────────────────────────────
  function render() {
    if (!challenge) {
      show([el('div', { class: 'top' }, [el('span', { text: '⭐ ' + xp + ' ' + t('xp') }),
        today ? el('span', { text: '📅 ' + Math.min(today.answered, today.goal) + '/' + today.goal }) : null]),
        studyBreak ? el('div', { class: 'reason', text: t('break') + ': ' + studyBreak.done + '/' + studyBreak.needed }) : null,
        studyBreak && studyBreak.skippable ? el('button', { class: 'small', text: t('skip'), onclick: function () {
          send({ type: 'break.skip', breakId: studyBreak.id }); studyBreak = null; render(); } }) : null,
        el('p', { class: 'center', text: t('wait') })]);
      return;
    }
    var v = challenge.view;
    var reason = { 'player.died': t('died'), 'player.rested': t('rested'), 'warm-up': t('warmup') }[challenge.reason] || t('question');
    var parts = [el('div', { class: 'reason', text: reason })];
    if (challenge.timeLimitSeconds) parts.push(el('div', { id: 'timer', class: 'reason' }));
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
    if (hint && hint.text) parts.push(el('p', { class: 'hint', text: '💡 ' + (hint.title ? hint.title + ': ' : '') + hint.text.replace(/[*_#>]/g, '') }));
    var row = [el('button', { class: 'small', text: t('later'), onclick: function () { send({ type: 'dismiss', challengeId: challenge.id }); challenge = null; render(); } })];
    var hintsLeft = hint ? hint.remaining : (challenge.hints || 0);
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

  function answer(a) { if (challenge) send({ type: 'answer', challengeId: challenge.id, answer: a }); }

  function renderFeedback(f) {
    var parts = [el('div', { class: f.correct ? 'good' : 'bad', text: f.correct ? '✅ ' + t('right') : f.timedOut ? '⏱ ' + t('timeup') : '💡 ' + t('wrong') })];
    if (!f.correct) parts.push(el('p', { text: t('answer') + ': ' + answerText(f.correctAnswer) }));
    if (f.explanation) parts.push(el('p', { text: f.explanation }));
    if (f.tip) parts.push(el('p', { class: 'tip', text: t('tip') + ': ' + f.tip }));
    f.rewards.forEach(function (r) { parts.push(el('p', { class: 'picked', text: '+' + r.amount + ' ' + (r.name === 'xp' ? t('xp') : r.name === 'currency.grant' ? 'Geo' : r.name) })); });
    parts.push(el('div', { class: 'row' }, [el('button', { class: 'primary', text: t('ok'), onclick: function () { challenge = null; state = null; render(); } })]));
    show(parts);
  }

  function answerText(a) {
    var v = challenge.view;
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
