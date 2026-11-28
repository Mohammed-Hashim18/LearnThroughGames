import { Pack } from '@game-learning/content/fs';
import {
  buildReport,
  dayKey,
  dayStreak,
  type FactStatus,
  type HeldReward,
  lastDays,
  type ProgressReport,
  redeemAmount,
  validDebts,
} from '@game-learning/core';
import { format, messages } from '@game-learning/locales';
import { type ProgressFile, progressFile, readProgressFile } from './progress-store.ts';
import { rewardList, times } from './redemption-text.ts';

/** A missed question whose reward the Shade holds, for "My progress". */
export interface OpenDebt {
  questionId: string;
  prompt: string;
  missedAt: string;
  heldReward: HeldReward[];
}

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
): Promise<ProgressReport & { daily?: DailyReport; debts?: OpenDebt[] }> {
  const pack = new Pack(packDir);
  const manifest = await pack.manifest();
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
  const questions = await pack.readQuestions();
  const built = buildReport({
    lessons: manifest.units.flatMap((u) =>
      u.lessons.map((l) => ({ id: l.id, title: l.title, unitTitle: u.title })),
    ),
    facts: await pack.readFacts(),
    questions,
    cards: saved.cards as Record<string, { state?: number; reps?: number; lapses?: number }>,
    ...(saved.answers ? { answers: saved.answers } : {}),
    xp: saved.xp,
  });
  const debts = openDebts(saved, questions);
  const report = debts.length ? { ...built, debts } : built;
  return daily ? { ...report, daily } : report;
}

/** The saved debts with their question text, newest first (questions no longer in the pack are left out). */
function openDebts(saved: ProgressFile, questions: { id: string; prompt: string }[]): OpenDebt[] {
  const prompts = new Map(questions.map((q) => [q.id, q.prompt]));
  return validDebts(saved.debts)
    .flatMap((d) => {
      const prompt = prompts.get(d.questionId);
      return prompt === undefined
        ? []
        : [{ questionId: d.questionId, prompt, missedAt: d.missedAt, heldReward: d.heldReward }];
    })
    .sort((a, b) => b.missedAt.localeCompare(a.missedAt));
}

const MARK: Record<FactStatus, string> = {
  strong: '✅',
  learning: '📈',
  weak: '⚠️',
  'not-seen': '·',
};

/** A readable text version: totals, a table per lesson, then the weak facts to practise. */
export function formatReport(
  report: ProgressReport & { debts?: OpenDebt[] },
  options: { all?: boolean; redeemMultiplier?: number } = {},
): string {
  const t = report.totals;
  const percent = t.asked ? Math.round((100 * t.right) / t.asked) : 0;
  const lines = [
    `XP ${report.xp} · ${t.asked} answers, ${percent}% right`,
    `Facts: ${t.strong} strong, ${t.learning} learning, ${t.weak} weak, ${t['not-seen']} not seen (of ${t.facts})`,
    '',
    'Lesson                                    strong  learning  weak  not seen',
  ];
  const debts = (report as { debts?: OpenDebt[] }).debts ?? [];
  if (debts.length > 0) {
    lines.push(
      '',
      `Open debts (${debts.length}): win back x${times(options.redeemMultiplier ?? 2)}`,
    );
    for (const d of debts) lines.push(`  ${rewardList(d.heldReward, 'en')}  ${d.prompt}`);
    lines.push('');
  }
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
  report: ProgressReport & { daily?: DailyReport; debts?: OpenDebt[] },
  options: { title: string; language: string; redeemMultiplier?: number },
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
<h1>${text.heading}</h1><p class="sub"><bdi>${escapeHtml(options.title)}</bdi> · <bdi>XP ${report.xp}</bdi> · <bdi>${t.asked} ${text.answers}</bdi> · <bdi>${percent}% ${text.right}</bdi></p>
<div class="cards">${statuses.map((s) => `<div class="card ${s}"><b>${t[s]}</b>${labels[s]}</div>`).join('')}</div>
<table><thead><tr><th>${text.lesson}</th>${statuses.map((s) => `<th class="${s}">${labels[s]}</th>`).join('')}<th></th></tr></thead><tbody>${rows}</tbody></table>
${debtsHtml(report.debts ?? [], lang, options.redeemMultiplier ?? 2)}
${report.daily ? dailyHtml(report.daily, text) : ''}
<h2>${text.practise}</h2>${weakList}
</body></html>`;
}

/** Open debts: each missed question, what its Shade holds and what winning it back pays. */
function debtsHtml(list: OpenDebt[], lang: 'ar' | 'en', multiplier: number): string {
  if (list.length === 0) return '';
  const text = messages(lang).report;
  const items = list
    .map((d) => {
      const back = d.heldReward.map((r) => ({ ...r, amount: redeemAmount(r.amount, multiplier) }));
      return `<li class="debt"><b><bdi>${escapeHtml(d.prompt)}</bdi></b>
<div class="worth"><span>${text.debtHolds}: <bdi>${escapeHtml(rewardList(d.heldReward, lang))}</bdi></span>
<span class="back">${text.debtWorth}: <bdi>${escapeHtml(rewardList(back, lang))}</bdi></span></div></li>`;
    })
    .join('');
  return `<h2 id="debts">👻 ${text.debtsHeading} <small>(${list.length})</small></h2>
<p><small>${format(text.debtsNote, { times: times(multiplier) })}</small></p>
<ul class="debts">${items}</ul>
<style>.debts{list-style:none;padding:0}.debt{background:#1f232c;border-radius:10px;padding:10px 14px;margin:8px 0;border-inline-start:4px solid #b9a3ff}
.debt .worth{display:flex;gap:16px;flex-wrap:wrap;color:#a7adbb;font-size:14px;margin-top:4px}.debt .back{color:#e6c35c;font-weight:600}</style>`;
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
