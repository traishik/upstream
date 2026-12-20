/**
 * Market recaps from the daily history (data/history/*.json, written by pipeline/history.ts):
 *   weekly    Saturday–Friday (Pacific), published the weekend after
 *   monthly   published after the month ends
 *   quarterly published after the quarter ends
 *   yearly    published after the year ends
 *
 * Run by every refresh (before the site build): writes any finished period that has no report yet to
 * content/reports/<kind>/<id>.json. The site renders them at /insights/reports/, and scripts/send-reports.ts
 * emails new ones to newsletter subscribers. Every sentence is generated from the numbers; nothing is invented.
 *
 *   npx tsx scripts/reports.ts            # write missing reports
 *   npx tsx scripts/reports.ts --rebuild  # rewrite all reports (keeps their sentAt)
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { emptyCounts, mergeCounts, pacificDate, type Counts, type DayHistory } from '../pipeline/history.ts';

export type Kind = 'weekly' | 'monthly' | 'quarterly' | 'yearly';
export interface Period { kind: Kind; id: string; start: string; end: string; title: string }
type Row = { id: string; label: string; added: number; removed: number; net: number; live: number; prevAdded?: number; changePct?: number | null };
export interface Report {
  kind: Kind; id: string; title: string; start: string; end: string; generatedAt: string; sentAt?: string;
  coverage: { days: number; daysInPeriod: number; detailDays: number; first: string; last: string; trackingStarted: string };
  totals: { added: number; removed: number; net: number; liveStart: number; liveEnd: number; coverageAdded: number; coverageRemoved: number; perDay: number; busiest?: { date: string; added: number }; weekendShare: number };
  previous?: { id: string; title: string; added: number; removed: number; net: number; changePct: number | null };
  industries: Row[];
  companies: { mostAdded: Row[]; mostNet: Row[]; mostRemoved: Row[] };
  functions?: Row[];
  levels?: Row[];
  positions?: { fn: string; fnLabel: string; level: string; levelLabel: string; added: number }[];
  entryLevel?: { added: number; share: number };
  remoteShare?: number;
  highlights: string[];
}

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const HISTORY = join(ROOT, 'data/history');
const OUT = join(ROOT, 'content/reports');
const DAY = 864e5;

// ---------- reference data ----------
const companiesYaml = parse(readFileSync(join(ROOT, 'config/companies.yaml'), 'utf8')) as { companies: { slug: string; name: string }[] };
const NAMES: Record<string, string> = Object.fromEntries(companiesYaml.companies.map((c) => [c.slug, c.name]));
const ind = parse(readFileSync(join(ROOT, 'config/industries.yaml'), 'utf8')) as { industries: { id: string; label: string }[]; companies: Record<string, string[]> };
const INDUSTRY_OF: Record<string, string> = {};
for (const [k, list] of Object.entries(ind.companies)) for (const s of list) INDUSTRY_OF[s] = k;
const INDUSTRY_LABEL: Record<string, string> = { ...Object.fromEntries(ind.industries.map((i) => [i.id, i.label])), other: 'Other' };
const cls = parse(readFileSync(join(ROOT, 'config/classifier.yaml'), 'utf8')) as { functions: { id: string; label: string }[]; levels: { id: string; label: string }[] };
const FN_LABEL: Record<string, string> = Object.fromEntries(cls.functions.map((f) => [f.id, f.label]));
const LV_LABEL: Record<string, string> = Object.fromEntries(cls.levels.map((l) => [l.id, l.label]));
const LEVEL_ORDER = cls.levels.map((l) => l.id);

// ---------- dates (all Pacific calendar dates, YYYY-MM-DD) ----------
const toDate = (s: string) => new Date(`${s}T12:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => iso(new Date(toDate(s).getTime() + n * DAY));
const daysBetween = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / DAY) + 1;
const fmtDay = (s: string, year = false) => toDate(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function periodsBetween(first: string, today: string): Period[] {
  const out: Period[] = [];
  // Weeks end on Fridays.
  let fri = first;
  while (toDate(fri).getUTCDay() !== 5) fri = addDays(fri, 1);
  for (; fri < today; fri = addDays(fri, 7)) {
    const start = addDays(fri, -6);
    const sameMonth = start.slice(5, 7) === fri.slice(5, 7);
    out.push({ kind: 'weekly', id: fri, start, end: fri, title: `Week of ${fmtDay(start)}–${sameMonth ? Number(fri.slice(8)) : fmtDay(fri)}, ${fri.slice(0, 4)}` });
  }
  const [fy, fm] = first.split('-').map(Number);
  for (let y = fy, m = fm; ; m === 12 ? (y++, m = 1) : m++) {
    const start = `${y}-${String(m).padStart(2, '0')}-01`;
    const end = addDays(m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`, -1);
    if (end >= today) break;
    out.push({ kind: 'monthly', id: start.slice(0, 7), start, end, title: `${MONTHS[m - 1]} ${y}` });
    if (m % 3 === 0) {
      const q = m / 3;
      out.push({ kind: 'quarterly', id: `${y}-q${q}`, start: `${y}-${String(m - 2).padStart(2, '0')}-01`, end, title: `Q${q} ${y}` });
    }
    if (m === 12) out.push({ kind: 'yearly', id: `${y}`, start: `${y}-01-01`, end, title: `${y}` });
  }
  return out;
}

// ---------- history ----------
export function loadHistory(dir = HISTORY): Map<string, DayHistory & { backfilled?: boolean }> {
  const m = new Map<string, DayHistory & { backfilled?: boolean }>();
  if (!existsSync(dir)) return m;
  for (const f of readdirSync(dir).filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort()) {
    const d = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    m.set(d.date, d);
  }
  return m;
}

const pctChange = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);
const sumMap = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
const share = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const n = (x: number) => x.toLocaleString('en-US');
const signed = (x: number) => (x > 0 ? `+${n(x)}` : x < 0 ? `−${n(-x)}` : '0');

function aggregate(days: (DayHistory & { backfilled?: boolean })[]) {
  const added = emptyCounts(), removed = emptyCounts(), addedDetail = emptyCounts(), removedDetail = emptyCounts();
  let covA = 0, covR = 0;
  for (const d of days) {
    mergeCounts(added, d.added); mergeCounts(removed, d.removed);
    if (!d.backfilled) { mergeCounts(addedDetail, d.added); mergeCounts(removedDetail, d.removed); }
    covA += sumMap(d.coverage.added); covR += sumMap(d.coverage.removed);
  }
  return { added, removed, addedDetail, removedDetail, covA, covR };
}

function rows(keys: string[], label: (k: string) => string, a: Record<string, number>, r: Record<string, number>, live: Record<string, number>, prevA?: Record<string, number>): Row[] {
  return keys.map((k) => {
    const row: Row = { id: k, label: label(k), added: a[k] ?? 0, removed: r[k] ?? 0, net: (a[k] ?? 0) - (r[k] ?? 0), live: live[k] ?? 0 };
    if (prevA) { row.prevAdded = prevA[k] ?? 0; row.changePct = pctChange(row.added, row.prevAdded); }
    return row;
  });
}
const byIndustry = (o: Record<string, number>) => {
  const out: Record<string, number> = {};
  for (const [slug, v] of Object.entries(o)) { const k = INDUSTRY_OF[slug] ?? 'other'; out[k] = (out[k] ?? 0) + v; }
  return out;
};

export function buildReport(p: Period, hist: Map<string, DayHistory & { backfilled?: boolean }>, previous?: Report): Report | null {
  const trackingStarted = [...hist.keys()][0];
  const days = [...hist.values()].filter((d) => d.date >= p.start && d.date <= p.end);
  const daysInPeriod = daysBetween(p.start, p.end);
  if (!days.length) return null;
  // Enough data to say something: most of a week; at least two weeks of a longer period.
  if (p.kind === 'weekly' ? days.length < 5 : days.length < 14) return null;

  const { added, removed, addedDetail, removedDetail, covA, covR } = aggregate(days);
  const before = hist.get(addDays(p.start, -1)) ?? days[0];
  const last = days[days.length - 1];
  const liveStart = before.snapshot, liveEnd = last.snapshot;
  const detailDays = days.filter((d) => !d.backfilled).length;
  const weekend = days.filter((d) => [0, 6].includes(toDate(d.date).getUTCDay())).reduce((a, d) => a + d.added.total, 0);
  const busiest = [...days].sort((a, b) => b.added.total - a.added.total)[0];

  const r: Report = {
    kind: p.kind, id: p.id, title: p.title, start: p.start, end: p.end, generatedAt: new Date().toISOString(),
    coverage: { days: days.length, daysInPeriod, detailDays, first: days[0].date, last: last.date, trackingStarted },
    totals: {
      added: added.total, removed: removed.total, net: added.total - removed.total, liveStart: liveStart.total, liveEnd: liveEnd.total,
      coverageAdded: covA, coverageRemoved: covR, perDay: Math.round(added.total / days.length),
      busiest: busiest ? { date: busiest.date, added: busiest.added.total } : undefined, weekendShare: share(weekend, added.total),
    },
    industries: [], companies: { mostAdded: [], mostNet: [], mostRemoved: [] }, highlights: [],
  };
  if (previous) r.previous = { id: previous.id, title: previous.title, added: previous.totals.added, removed: previous.totals.removed, net: previous.totals.net, changePct: pctChange(added.total, previous.totals.added) };

  // Industries
  const indA = byIndustry(added.company), indR = byIndustry(removed.company), indLive = byIndustry(liveEnd.company);
  const prevIndA = previous ? Object.fromEntries(previous.industries.map((i) => [i.id, i.added])) : undefined;
  r.industries = rows([...new Set([...Object.keys(indLive), ...Object.keys(indA)])], (k) => INDUSTRY_LABEL[k] ?? k, indA, indR, indLive, prevIndA)
    .sort((a, b) => b.added - a.added);

  // Companies
  const coRows = rows([...new Set([...Object.keys(added.company), ...Object.keys(removed.company)])], (k) => NAMES[k] ?? k, added.company, removed.company, liveEnd.company);
  r.companies.mostAdded = [...coRows].sort((a, b) => b.added - a.added).slice(0, 15);
  r.companies.mostNet = [...coRows].filter((c) => c.net > 0).sort((a, b) => b.net - a.net).slice(0, 10);
  r.companies.mostRemoved = [...coRows].filter((c) => c.net < 0).sort((a, b) => a.net - b.net).slice(0, 10);

  // Job families, levels and positions: only from days recorded at full detail.
  if (detailDays >= Math.min(5, days.length)) {
    const prevFnA = previous?.functions ? Object.fromEntries(previous.functions.map((f) => [f.id, f.added])) : undefined;
    r.functions = rows(Object.keys({ ...liveEnd.function, ...addedDetail.function }).filter((k) => k !== 'other'), (k) => FN_LABEL[k] ?? k, addedDetail.function, removedDetail.function, liveEnd.function, prevFnA)
      .sort((a, b) => b.added - a.added);
    r.levels = rows(LEVEL_ORDER.filter((k) => (liveEnd.level[k] ?? 0) + (addedDetail.level[k] ?? 0) > 0), (k) => LV_LABEL[k] ?? k, addedDetail.level, removedDetail.level, liveEnd.level);
    r.positions = Object.entries(addedDetail.functionLevel).filter(([k]) => !k.startsWith('other|'))
      .sort((a, b) => b[1] - a[1]).slice(0, 10)
      .map(([k, v]) => { const [fn, level] = k.split('|'); return { fn, fnLabel: FN_LABEL[fn] ?? fn, level, levelLabel: LV_LABEL[level] ?? level, added: v }; });
    const entry = (addedDetail.level['internship'] ?? 0) + (addedDetail.level['new-grad'] ?? 0);
    r.entryLevel = { added: entry, share: share(entry, addedDetail.total) };
    r.remoteShare = share(addedDetail.workplace['remote'] ?? 0, addedDetail.total);
  }
  r.highlights = highlights(r);
  return r;
}

function highlights(r: Report): string[] {
  const h: string[] = [];
  const t = r.totals;
  const partial = r.coverage.days < r.coverage.daysInPeriod;
  const span = partial ? `between ${fmtDay(r.coverage.first)} and ${fmtDay(r.coverage.last)} (our tracking began ${fmtDay(r.coverage.trackingStarted, true)})`
    : r.kind === 'weekly' ? 'this week' : r.kind === 'monthly' ? 'this month' : r.kind === 'quarterly' ? 'this quarter' : 'this year';
  h.push(`The companies we follow posted ${n(t.added)} new roles and closed ${n(t.removed)} ${span}, a net change of ${signed(t.net)}.`);
  if (r.previous?.changePct != null) {
    const c = r.previous.changePct;
    h.push(c === 0 ? `New postings were level with ${r.previous.title}.` : `That's ${Math.abs(c)}% ${c > 0 ? 'more' : 'fewer'} new roles than ${r.previous.title} (${n(r.previous.added)}).`);
  }
  const topInd = r.industries[0];
  if (topInd?.added) h.push(`${topInd.label} posted the most new roles (${n(topInd.added)}, ${share(topInd.added, t.added)}% of the total).`);
  const growInd = [...r.industries].filter((i) => i.live >= 500).sort((a, b) => b.net / b.live - a.net / a.live)[0];
  const shrinkInd = [...r.industries].filter((i) => i.live >= 500).sort((a, b) => a.net / a.live - b.net / b.live)[0];
  if (growInd && growInd.net > 0) h.push(`${growInd.label} grew the most relative to its size: ${signed(growInd.net)} roles, net.`);
  if (shrinkInd && shrinkInd.net < 0 && shrinkInd.id !== growInd?.id) h.push(`${shrinkInd.label} closed more roles than it opened (${signed(shrinkInd.net)}).`);
  const topCo = r.companies.mostAdded[0];
  if (topCo?.added) h.push(`${topCo.label} posted the most new roles of any company: ${n(topCo.added)}.`);
  if (r.functions?.length) {
    const fnTop = r.functions[0];
    h.push(`By job family, ${fnTop.label} had the most new roles (${n(fnTop.added)}).`);
    const movers = r.functions.filter((f) => f.changePct != null && (f.prevAdded ?? 0) >= 50);
    const up = [...movers].sort((a, b) => (b.changePct ?? 0) - (a.changePct ?? 0))[0];
    if (up && (up.changePct ?? 0) >= 15) h.push(`${up.label} postings rose ${up.changePct}% on the previous period.`);
    const down = [...movers].sort((a, b) => (a.changePct ?? 0) - (b.changePct ?? 0))[0];
    if (down && (down.changePct ?? 0) <= -15) h.push(`${down.label} postings fell ${Math.abs(down.changePct ?? 0)}% on the previous period.`);
  }
  if (r.entryLevel) h.push(`${r.entryLevel.share}% of new roles were internships or new-grad roles (${n(r.entryLevel.added)}).`);
  if (r.remoteShare != null) h.push(`${r.remoteShare}% of new roles were fully remote.`);
  if (r.kind === 'weekly' && t.busiest?.added) h.push(`${toDate(t.busiest.date).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })} was the busiest day, with ${n(t.busiest.added)} new roles; ${t.weekendShare}% were posted on the weekend.`);
  return h;
}

// ---------- email ----------
const SITE = 'https://upstreamjobs.org';
export const reportUrl = (r: Pick<Report, 'kind' | 'id'>) => `${SITE}/insights/reports/${r.kind}/${r.id}/`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const KIND_LABEL: Record<Kind, string> = { weekly: 'Weekly recap', monthly: 'Monthly review', quarterly: 'Quarterly review', yearly: 'Year in review' };

export function renderEmail(r: Report) {
  const url = reportUrl(r);
  const subject = `${KIND_LABEL[r.kind]}: ${r.title} · ${n(r.totals.added)} new roles, net ${signed(r.totals.net)}`;
  const list = (title: string, items: string[]) => items.length ? { text: `${title}\n${items.map((x) => `- ${x}`).join('\n')}`, html: `<h2 style="font-size:16px;margin:24px 0 8px">${esc(title)}</h2><ul style="margin:0;padding-left:18px">${items.map((x) => `<li style="margin:4px 0">${esc(x)}</li>`).join('')}</ul>` } : { text: '', html: '' };
  const parts = [
    list('Highlights', r.highlights),
    list('By industry (new roles · net)', r.industries.filter((i) => i.added).slice(0, 6).map((i) => `${i.label}: ${n(i.added)} · ${signed(i.net)}`)),
    list('Most new roles', r.companies.mostAdded.slice(0, 5).map((c) => `${c.label}: ${n(c.added)}`)),
    r.functions ? list('By job family (new roles)', r.functions.slice(0, 6).map((f) => `${f.label}: ${n(f.added)}`)) : { text: '', html: '' },
  ];
  const text = `Upstream ${KIND_LABEL[r.kind].toLowerCase()}: ${r.title}\n\n${parts.map((p) => p.text).filter(Boolean).join('\n\n')}\n\nFull report: ${url}`;
  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1a;font-size:15px;line-height:1.5">
<p style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#777">Upstream insights · ${esc(KIND_LABEL[r.kind])}</p>
<h1 style="font-family:Georgia,serif;font-weight:normal;font-size:26px;margin:4px 0 16px">${esc(r.title)}</h1>
${parts.map((p) => p.html).join('\n')}
<p style="margin-top:24px"><a href="${url}" style="color:#1a1a1a">Read the full report →</a></p>
<p style="font-size:12px;color:#777">From ${n(r.totals.liveEnd)} live roles at the companies Upstream follows, read straight from their careers pages.</p>
</body></html>`;
  return { subject, text, html };
}

// ---------- main ----------
export function reportPath(r: Pick<Report, 'kind' | 'id'>) { return join(OUT, r.kind, `${r.id}.json`); }

function main() {
  const rebuild = process.argv.includes('--rebuild');
  const hist = loadHistory();
  if (!hist.size) { console.log('no history yet'); return; }
  const today = pacificDate(new Date());
  const lastDay = [...hist.keys()].at(-1)!;
  const made: string[] = [];
  const prevByKind = new Map<Kind, Report>();
  for (const p of periodsBetween([...hist.keys()][0], today)) {
    const file = reportPath(p);
    const exists = existsSync(file);
    if (exists && !rebuild) { prevByKind.set(p.kind, JSON.parse(readFileSync(file, 'utf8'))); continue; }
    if (p.end > lastDay) continue; // no data through the end of the period yet
    const r = buildReport(p, hist, prevByKind.get(p.kind));
    if (!r) continue;
    if (exists) r.sentAt = JSON.parse(readFileSync(file, 'utf8')).sentAt;
    // Reports for periods that ended long ago (first run, backfill) are never emailed.
    else if (daysBetween(p.end, today) > 4) r.sentAt = 'not-sent (backfill)';
    mkdirSync(join(OUT, p.kind), { recursive: true });
    writeFileSync(file, JSON.stringify(r, null, 2));
    prevByKind.set(p.kind, r);
    made.push(`${p.kind}/${p.id}`);
  }
  console.log(made.length ? `reports written: ${made.join(', ')}` : 'no new reports');
}

if (process.argv[1]?.endsWith('reports.ts')) main();
