import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Pack } from '@game-learning/content/fs';
import { dayKey } from '@game-learning/core';
import { messages } from '@game-learning/locales';
import { profileDir } from './profiles.ts';
import { type ProgressFile, progressFile, readProgressFile } from './progress-store.ts';
import { packReport } from './report.ts';

export interface WeeklySummary {
  title: string;
  /** First and last day, e.g. "2026-11-17" … "2026-11-23". */
  from: string;
  to: string;
  asked: number;
  right: number;
  playMinutes: number;
  daysPlayed: number;
  /** Days with the daily goal met (when there is a goal). */
  goalDays?: number;
  /** Facts the player knows long-term and answered this week. */
  learned: string[];
  /** Facts to practise. */
  weak: string[];
}

/** What happened in the last 7 days (today included). Everything stays on this PC. */
export async function weeklySummary(
  packDir: string,
  options: { now?: Date; dailyGoal?: number; progress?: ProgressFile } = {},
): Promise<WeeklySummary> {
  const now = options.now ?? new Date();
  const report = await packReport(packDir, options.progress);
  const pack = new Pack(packDir);
  const manifest = await pack.manifest();
  const questions = await pack.readQuestions();
  const progress = options.progress ?? readProgressFile(progressFile(manifest.id));
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() - (6 - i));
    return dayKey(d);
  });
  const days = week.map((k) => progress.days?.[k] ?? { asked: 0, right: 0 });
  const weekStart = new Date(now);
  weekStart.setDate(weekStart.getDate() - 6);
  weekStart.setHours(0, 0, 0, 0);
  const answeredThisWeek = new Set(
    Object.entries(progress.answers ?? {})
      .filter(([, a]) => new Date(a.lastAt).getTime() >= weekStart.getTime())
      .map(([id]) => id),
  );
  // A fact is "learned this week" when it is strong and one of its questions was answered
  // this week.
  const touched = new Set(
    questions.filter((q) => answeredThisWeek.has(q.id)).flatMap((q) => q.factIds),
  );
  const facts = report.lessons.flatMap((l) => l.facts);
  const goal = options.dailyGoal ?? 0;
  return {
    title: manifest.title,
    from: week[0] as string,
    to: week[6] as string,
    asked: days.reduce((n, d) => n + d.asked, 0),
    right: days.reduce((n, d) => n + d.right, 0),
    playMinutes: Math.round(days.reduce((n, d) => n + (d.playMs ?? 0), 0) / 60_000),
    daysPlayed: days.filter((d) => d.asked > 0 || (d.playMs ?? 0) > 0).length,
    ...(goal > 0 ? { goalDays: days.filter((d) => d.asked >= goal).length } : {}),
    learned: facts
      .filter((f) => f.status === 'strong' && touched.has(f.id))
      .map((f) => f.statement)
      .slice(0, 10),
    weak: facts
      .filter((f) => f.status === 'weak')
      .map((f) => f.statement)
      .slice(0, 5),
  };
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));

/**
 * A short message about the week for a parent to send (WhatsApp, e-mail): plain text, no name
 * and nothing private, at most three facts learned and two to practise.
 */
export function weeklyMessage(summary: WeeklySummary, language: string): string {
  const t = messages(language.startsWith('ar') ? 'ar' : 'en').weekly;
  const percent = summary.asked ? Math.round((100 * summary.right) / summary.asked) : 0;
  const sep = language.startsWith('ar') ? '، ' : '; ';
  const lines = [fill(t.msgHead, { title: summary.title })];
  if (summary.asked === 0 && summary.playMinutes === 0) {
    lines.push(t.msgNothing);
  } else {
    lines.push(fill(t.msgAnswers, { asked: summary.asked, percent }));
    lines.push(fill(t.msgPlay, { minutes: summary.playMinutes, days: summary.daysPlayed }));
    if (summary.learned.length) {
      lines.push(fill(t.msgLearned, { items: summary.learned.slice(0, 3).join(sep) }));
    }
    if (summary.weak.length) {
      lines.push(fill(t.msgWeak, { items: summary.weak.slice(0, 2).join(sep) }));
    }
  }
  lines.push(t.msgFooter);
  return lines.join('\n');
}

/** A self-contained page (no scripts) for the weekly summary window. */
export function weeklyHtml(summary: WeeklySummary, language: string): string {
  const lang = language.startsWith('ar') ? 'ar' : 'en';
  const t = messages(lang).weekly;
  const percent = summary.asked ? Math.round((100 * summary.right) / summary.asked) : 0;
  const card = (value: string | number, label: string) =>
    `<div class="card"><b>${value}</b>${label}</div>`;
  const list = (items: string[]) =>
    items.length
      ? `<ul>${items.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul>`
      : `<p>${t.none}</p>`;
  return `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${t.heading}</title><style>
body{font-family:system-ui,'Segoe UI',Tahoma,sans-serif;margin:24px;background:#14161c;color:#eef0f4}
h1{margin:0}.sub{color:#a7adbb;margin:4px 0 18px}.cards{display:flex;flex-wrap:wrap;gap:12px}
.card{background:#1f232c;border-radius:10px;padding:10px 16px;min-width:120px}.card b{display:block;font-size:24px}
h2{font-size:17px;margin-top:22px}li{margin:4px 0}
textarea{width:100%;box-sizing:border-box;min-height:150px;background:#1f232c;color:#eef0f4;border:1px solid #33425e;border-radius:10px;padding:10px;font:inherit}
.note{color:#a7adbb;font-size:13px}</style></head><body>
<h1>📅 ${t.heading}</h1><p class="sub">${escapeHtml(summary.title)} · <bdi>${summary.from}</bdi> → <bdi>${summary.to}</bdi></p>
<div class="cards">${card(summary.asked, t.answers)}${card(`${percent}%`, t.right)}${card(summary.playMinutes, t.minutes)}${card(summary.daysPlayed, t.days)}${summary.goalDays !== undefined ? card(summary.goalDays, t.goal) : ''}</div>
<h2>✅ ${t.learned}</h2>${list(summary.learned)}
<h2>⚠️ ${t.weak}</h2>${list(summary.weak)}
<h2>💬 ${t.messageTitle}</h2><p class="note">${t.messageNote}</p>
<textarea readonly aria-label="${t.messageTitle}">${escapeHtml(weeklyMessage(summary, lang))}</textarea>
</body></html>`;
}

/** Once a week: true when the last summary was shown 7+ days ago (or never). Remembers now. */
export function weeklyDue(now = new Date()): boolean {
  const file = join(profileDir(), 'weekly.json');
  let last = 0;
  if (existsSync(file)) {
    try {
      last = Number((JSON.parse(readFileSync(file, 'utf8')) as { shownAt?: number }).shownAt ?? 0);
    } catch {
      last = 0;
    }
  }
  if (last === 0) {
    // First run: start counting, show the first summary a week from now.
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ shownAt: now.getTime() }));
    return false;
  }
  if (now.getTime() - last < 7 * 24 * 3_600_000) return false;
  writeFileSync(file, JSON.stringify({ shownAt: now.getTime() }));
  return true;
}
