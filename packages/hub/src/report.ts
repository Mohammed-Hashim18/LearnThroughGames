import type { ReviewBadge } from '@game-learning/content';
import {
  buildReport,
  dayKey,
  dayStreak,
  earnedCertificates,
  type FactStatus,
  lastDays,
  type Mistake,
  mistakes,
  type ProgressReport,
} from '@game-learning/core';
import { format, messages } from '@game-learning/locales';
import { type ProgressFile, progressFile, readProgressFile } from './progress-store.ts';
import { readReviewedPack } from './review.ts';

/** Builds the progress report of one pack from its files and the saved progress. */
export interface DailyReport {
  goal: number;
  answeredToday: number;
  /** Days in a row with the goal met. */
  streak: number;
  /** The last 4 weeks, oldest first. */
  calendar: { day: string; asked: number; met: boolean }[];
}

export async function packReport(
  packDir: string,
  progress?: ProgressFile,
  options: { dailyGoal?: number; now?: Date } = {},
): Promise<ProgressReport & { daily?: DailyReport; review?: ReviewBadge; mistakes?: Mistake[] }> {
  const reviewed = await readReviewedPack(packDir);
  const manifest = reviewed.manifest;
  const saved = progress ?? readProgressFile(progressFile(manifest.id));
  const goal = options.dailyGoal ?? 0;
  const now = options.now ?? new Date();
  const days = saved.days ?? {};
  const daily: DailyReport | undefined =
    goal > 0
      ? {
          goal,
          answeredToday: days[dayKey(now)]?.asked ?? 0,
          streak: dayStreak(days, goal, now),
          calendar: lastDays(days, goal, now, 28),
        }
      : undefined;
  const missed = mistakes(reviewed.questions, saved.answers, 20, manifest.language);
  const report = buildReport({
    lessons: manifest.units.flatMap((u) =>
      u.lessons.map((l) => ({ id: l.id, title: l.title, unitTitle: u.title })),
    ),
    facts: reviewed.facts,
    questions: reviewed.questions,
    cards: saved.cards as Record<string, { state?: number; reps?: number; lapses?: number }>,
    ...(saved.answers ? { answers: saved.answers } : {}),
    xp: saved.xp,
  });
  return {
    ...report,
    ...(daily ? { daily } : {}),
    ...(missed.length ? { mistakes: missed } : {}),
    review: reviewed.badge,
  };
}

const MARK: Record<FactStatus, string> = {
  strong: '✅',
  learning: '📈',
  weak: '⚠️',
  'not-seen': '·',
};

/** A readable text version: totals, a table per lesson, then the weak facts to practise. */
export function formatReport(report: ProgressReport, options: { all?: boolean } = {}): string {
  const t = report.totals;
  const percent = t.asked ? Math.round((100 * t.right) / t.asked) : 0;
  const lines = [
    `XP ${report.xp} · ${t.asked} answers, ${percent}% right`,
    `Facts: ${t.strong} strong, ${t.learning} learning, ${t.weak} weak, ${t['not-seen']} not seen (of ${t.facts})`,
    '',
    'Lesson                                    strong  learning  weak  not seen',
  ];
  for (const lesson of report.lessons) {
    if (lesson.facts.length === 0) continue;
    const c = lesson.counts;
    const name = `${lesson.id} ${lesson.title}`.slice(0, 40).padEnd(40);
    lines.push(
      `${name}  ${pad(c.strong, 6)}  ${pad(c.learning, 8)}  ${pad(c.weak, 4)}  ${pad(c['not-seen'], 8)}`,
    );
  }

  const shown: FactStatus[] = options.all ? ['weak', 'learning', 'strong'] : ['weak'];
  for (const status of shown) {
    const facts = report.lessons.flatMap((l) => l.facts.filter((f) => f.status === status));
    lines.push('', `${MARK[status]} ${status} (${facts.length})`);
    if (facts.length === 0) lines.push('  none');
    for (const f of facts) lines.push(`  ${f.id}  ${f.right}/${f.asked}  ${f.statement}`);
  }
  return lines.join('\n');
}

const pad = (n: number, width: number) => String(n).padStart(width);

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A self-contained HTML page (no scripts) for the app's "My progress" window. */
export function reportHtml(
  report: ProgressReport & { daily?: DailyReport; review?: ReviewBadge; mistakes?: Mistake[] },
  options: { title: string; language: string; player?: string; now?: Date },
): string {
  const lang = options.language.split('-')[0] === 'ar' ? 'ar' : 'en';
  const text = messages(lang).report as unknown as Record<string, string>;
  const labels = messages(lang).report.status as Record<FactStatus, string>;
  const t = report.totals;
  const percent = t.asked ? Math.round((100 * t.right) / t.asked) : 0;
  const statuses: FactStatus[] = ['strong', 'learning', 'weak', 'not-seen'];

  const rows = report.lessons
    .filter((l) => l.facts.length > 0)
    .map((l) => {
      const cells = statuses.map((s) => `<td class="${s}">${l.counts[s]}</td>`).join('');
      const bar = statuses
        .map((s) => `<span class="${s}" style="flex:${l.counts[s]}"></span>`)
        .join('');
      return `<tr><th>${escapeHtml(l.title)}</th>${cells}<td class="bar"><div>${bar}</div></td></tr>`;
    })
    .join('');
  const weak = report.lessons.flatMap((l) => l.facts.filter((f) => f.status === 'weak'));
  const weakList = weak.length
    ? `<ul>${weak.map((f) => `<li>${escapeHtml(f.statement)} <small>${f.right}/${f.asked}</small></li>`).join('')}</ul>`
    : `<p>${text.none}</p>`;

  return `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${text.heading}: ${escapeHtml(options.title)}</title>
<style>
body{font-family:system-ui,'Segoe UI',Tahoma,sans-serif;margin:24px;background:#14161c;color:#eef0f4}
h1{margin:0 0 4px;font-size:22px}.sub{color:#a7adbb;margin:0 0 16px}
.cards{display:flex;gap:12px;margin:0 0 20px;flex-wrap:wrap}.card{background:#1f232c;border-radius:10px;padding:10px 16px;min-width:110px}
.card b{display:block;font-size:24px}table{border-collapse:collapse;width:100%}th,td{padding:6px 8px;border-bottom:1px solid #2a2f3a;text-align:start}
td{text-align:center;width:70px}.bar{width:30%}.bar div{display:flex;height:10px;border-radius:5px;overflow:hidden;background:#2a2f3a}
.strong{color:#5fd38d}.learning{color:#6fb3ff}.weak{color:#ffb454}.not-seen{color:#7d8494}
.bar .strong{background:#5fd38d}.bar .learning{background:#6fb3ff}.bar .weak{background:#ffb454}.bar .not-seen{background:#3a404c}
li{margin:4px 0}small{color:#a7adbb}
</style></head><body>
<h1>${text.heading}</h1>${report.review ? badgeHtml(report.review, lang) : ''}<p class="sub"><bdi>${escapeHtml(options.title)}</bdi> · <bdi>XP ${report.xp}</bdi> · <bdi>${t.asked} ${text.answers}</bdi> · <bdi>${percent}% ${text.right}</bdi></p>
<div class="cards">${statuses.map((s) => `<div class="card ${s}"><b>${t[s]}</b>${labels[s]}</div>`).join('')}</div>
<table><thead><tr><th>${text.lesson}</th>${statuses.map((s) => `<th class="${s}">${labels[s]}</th>`).join('')}<th></th></tr></thead><tbody>${rows}</tbody></table>
${report.daily ? dailyHtml(report.daily, text) : ''}
${mistakesHtml(report.mistakes ?? [], lang, text)}
<h2>${text.practise}</h2>${weakList}
${certificatesHtml(report, options, lang, text)}
</body></html>`;
}

/** "Checked by a teacher" (or how many new questions are not reviewed). Nothing when unreviewed. */
export function badgeHtml(badge: ReviewBadge, language: string): string {
  const t = messages(language).review.badge;
  const day = (iso: string) => escapeHtml(iso.slice(0, 10));
  if (badge.state === 'checked') {
    const by = badge.reviewer ? format(t.by, { name: escapeHtml(badge.reviewer) }) : '';
    return `<p class="badge checked" role="note">✔ ${t.checked}${by ? ` · <bdi>${by}</bdi>` : ''} · <bdi>${day(badge.date)}</bdi></p>
<style>.badge{display:inline-block;margin:6px 0 10px;padding:4px 12px;border-radius:999px;font-size:14px}.badge.checked{background:#1d3a2a;color:#7be0a4}.badge.outdated{background:#3a2f1d;color:#ffc56e}</style>`;
  }
  if (badge.state === 'outdated') {
    return `<p class="badge outdated" role="note">⚠ ${format(t.outdated, { count: badge.notReviewed })}</p>
<style>.badge{display:inline-block;margin:6px 0 10px;padding:4px 12px;border-radius:999px;font-size:14px}.badge.outdated{background:#3a2f1d;color:#ffc56e}</style>`;
  }
  return '';
}

/** The mistake notebook: what was missed last time, with the right answer and why. */
function mistakesHtml(list: Mistake[], lang: 'ar' | 'en', text: Record<string, string>): string {
  if (list.length === 0) return '';
  const overlay = messages(lang).overlay as Record<string, string>;
  const shown = (answer: string) =>
    answer === 'true'
      ? (overlay.true ?? answer)
      : answer === 'false'
        ? (overlay.false ?? answer)
        : answer;
  const items = list
    .map(
      (m) => `<li class="mistake"><b><bdi>${escapeHtml(m.prompt)}</bdi></b>
<div class="right">${text.mistakeAnswer}: <bdi>${escapeHtml(shown(m.answer))}</bdi></div>
${m.explanation ? `<div class="why"><bdi>${escapeHtml(m.explanation)}</bdi></div>` : ''}</li>`,
    )
    .join('');
  return `<h2>${text.mistakesHeading}</h2><p><small>${text.mistakesNote}</small></p>
<ul class="mistakes">${items}</ul>
<style>.mistakes{list-style:none;padding:0}.mistake{background:#1f232c;border-radius:10px;padding:10px 14px;margin:8px 0}
.mistake .right{color:#5fd38d;margin-top:4px}.mistake .why{color:#a7adbb;font-size:14px;margin-top:4px}</style>`;
}

/**
 * Certificates for mastered lessons (see core's earnedCertificates). The page prints only
 * them (Ctrl+P: print, or save as PDF).
 */
function certificatesHtml(
  report: ProgressReport,
  options: { title: string; player?: string; now?: Date },
  lang: 'ar' | 'en',
  text: Record<string, string>,
): string {
  const earned = earnedCertificates(report);
  const date = (options.now ?? new Date()).toLocaleDateString(lang === 'ar' ? 'ar' : 'en-GB', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const player = escapeHtml(options.player ?? '');
  const certificates = earned
    .map(
      (l) => `<section class="certificate"><div class="seal">★</div>
<h3>${text.certTitle}</h3>
<p class="who">${player}</p>
<p>${text.certMastered}</p>
<p class="what"><bdi>${escapeHtml(l.title)}</bdi></p>
<p class="pack"><bdi>${escapeHtml(options.title)}</bdi></p>
<p class="date">${escapeHtml(date)} · Game Learning</p></section>`,
    )
    .join('');
  return `<h2 class="no-print">${text.certHeading}</h2>
<p class="no-print"><small>${earned.length ? text.certPrint : text.certNone}</small></p>
<div class="certificates">${certificates}</div>
<style>
.certificate{background:#fbf7ec;color:#2a2418;border:6px double #b8902f;border-radius:14px;padding:28px 24px;margin:16px 0;text-align:center;max-width:640px}
.certificate h3{font-size:26px;margin:6px 0 14px;color:#7a5a12}.certificate .seal{font-size:34px;color:#b8902f}
.certificate .who{font-size:24px;font-weight:bold;margin:8px 0}.certificate .what{font-size:22px;font-weight:bold;color:#1d4f8f}
.certificate .pack,.certificate .date{color:#6b5e45;font-size:14px}
@media print{body{background:#fff;margin:0}body>*:not(.certificates){display:none}
.certificates{display:block}.certificate{page-break-after:always;margin:40px auto}}
</style>`;
}

/** The daily goal: today's progress, the streak, and the last 4 weeks as a calendar. */
function dailyHtml(daily: DailyReport, text: Record<string, string>): string {
  const cells = daily.calendar
    .map(
      (d) =>
        `<span class="day ${d.met ? 'met' : d.asked > 0 ? 'some' : ''}" title="${d.day}: ${d.asked}"></span>`,
    )
    .join('');
  return `<h2>${text.daily}</h2>
<p class="sub"><bdi>${Math.min(daily.answeredToday, daily.goal)}/${daily.goal} ${text.today}</bdi> · <bdi>🔥 ${daily.streak} ${text.daysInRow}</bdi></p>
<div class="calendar">${cells}</div>
<style>.calendar{display:grid;grid-template-columns:repeat(14,18px);gap:4px;direction:ltr}
.day{width:18px;height:18px;border-radius:4px;background:#2a2f3a}.day.some{background:#6fb3ff55}.day.met{background:#5fd38d}</style>`;
}
