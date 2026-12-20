/**
 * Build-time statistics for the /insights/ reports. Everything is computed from the same data the job board shows
 * (public/data), so the reports refresh with every pipeline run. No sampling: all live US roles.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { projectRoot } from './root';
import { loadAllRows, loadManifest } from './manifest';
import { RADAR, cityOf, freshness, isSponsor, minToMs, type JobRecord, type Row } from './jobs';

const DAY = 864e5;
/** "Now" for every report is the data's refresh time, so numbers agree with each other and with the job board. */
export const dataNow = () => Date.parse(loadManifest().generatedAt) || Date.now();
export const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const groupBy = <T, K>(xs: T[], key: (x: T) => K) => {
  const g = new Map<K, T[]>();
  for (const x of xs) {
    const k = key(x);
    const list = g.get(k);
    if (list) list.push(x); else g.set(k, [x]);
  }
  return g;
};

export interface CompanyStat {
  slug: string; name: string; live: number; new7: number; newShare: number;
  dated: number; long: number; longShare: number; medianDaysOpen: number; sponsor: boolean;
}

/** Hiring pace and how long roles stay open, per company (companies with at least `min` live roles). */
export function companyStats(min = 25, now = dataNow()): CompanyStat[] {
  const m = loadManifest();
  const by = groupBy(loadAllRows(), (r: Row) => r.c);
  const out: CompanyStat[] = [];
  for (const c of m.companies) {
    const rows = by.get(c.slug) ?? [];
    if (rows.length < min) continue;
    const new7 = rows.filter((r) => now - minToMs(r.fs) < 7 * DAY).length;
    const dated = rows.filter((r) => r.p);
    const days = dated.map((r) => freshness(r, now).days);
    const long = days.filter((d) => d >= RADAR.longDays).length;
    out.push({
      slug: c.slug, name: c.name, live: rows.length, new7, newShare: pct(new7, rows.length),
      dated: dated.length, long, longShare: pct(long, dated.length), medianDaysOpen: Math.round(median(days)), sponsor: isSponsor(c),
    });
  }
  return out;
}

export interface Overview {
  live: number; companies: number; new7: number; remoteShare: number; hybridShare: number; onsiteShare: number;
  datedShare: number; longShare: number; medianDaysOpen: number;
  cities: { city: string; n: number }[];
  functions: { id: string; label: string; n: number; new7: number }[];
  levels: { id: string; label: string; n: number }[];
}

export function overview(now = dataNow()): Overview {
  const m = loadManifest();
  const rows = loadAllRows();
  const w = (k: string) => pct(rows.filter((r) => r.w === k).length, rows.length);
  const dated = rows.filter((r) => r.p);
  const days = dated.map((r) => freshness(r, now).days);
  const cityN = new Map<string, number>();
  for (const r of rows) for (const l of new Set(r.loc.map(cityOf).filter((x) => x && x !== 'Remote'))) cityN.set(l, (cityN.get(l) ?? 0) + 1);
  const fnNew = new Map<string, number>();
  for (const r of rows) if (now - minToMs(r.fs) < 7 * DAY) fnNew.set(r.f, (fnNew.get(r.f) ?? 0) + 1);
  return {
    live: rows.length, companies: m.companies.filter((c) => c.count > 0).length,
    new7: rows.filter((r) => now - minToMs(r.fs) < 7 * DAY).length,
    remoteShare: w('remote'), hybridShare: w('hybrid'), onsiteShare: w('onsite'),
    datedShare: pct(dated.length, rows.length), longShare: pct(days.filter((d) => d >= RADAR.longDays).length, dated.length), medianDaysOpen: Math.round(median(days)),
    cities: [...cityN].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([city, n]) => ({ city, n })),
    functions: m.functions.filter((f) => f.id !== 'other').map((f) => ({ id: f.id, label: f.label, n: f.count, new7: fnNew.get(f.id) ?? 0 })).sort((a, b) => b.n - a.n),
    levels: m.levels.map((l) => ({ id: l.id, label: l.label, n: l.count })),
  };
}

export interface PayStats {
  withPay: number; total: number;
  byFunction: { id: string; label: string; n: number; p25: number; median: number; p75: number }[];
  byLevel: { id: string; label: string; n: number; median: number }[];
  byCompany: { slug: string; name: string; live: number; withPay: number; share: number; median: number }[];
  seniorSwe: { slug: string; name: string; n: number; median: number }[];
}

let payCache: PayStats | undefined;
/**
 * Pay statistics from the ranges companies publish in their postings (USD, yearly, min and max present).
 * Each role counts once, at the midpoint of its range. Hourly and non-USD ranges are left out.
 */
export function payStats(): PayStats {
  if (payCache) return payCache;
  const m = loadManifest();
  const rows = loadAllRows();
  const live = new Set(rows.map((r) => r.i));
  const dir = join(projectRoot(), 'public', 'data', 'desc');
  const pays: { c: string; f: string; l: string; mid: number }[] = [];
  let total = 0;
  if (existsSync(dir)) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
      const shard = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Record<string, JobRecord>;
      for (const j of Object.values(shard)) {
        if (!live.has(j.id)) continue;
        total++;
        const s = j.salaryRange;
        if (!s || (s.currency && s.currency !== 'USD') || /hour|month|week|day/i.test(s.period ?? '')) continue;
        const lo = s.min ?? s.max, hi = s.max ?? s.min;
        if (!lo || !hi || lo < 20_000 || hi > 2_000_000) continue; // skip hourly-as-yearly and typos
        pays.push({ c: j.company, f: j.function, l: j.level, mid: (lo + hi) / 2 });
      }
    }
  }
  const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };
  const mids = (xs: { mid: number }[]) => xs.map((x) => x.mid);
  const fnG = groupBy(pays, (x) => x.f), lvG = groupBy(pays, (x) => x.l), coG = groupBy(pays, (x) => x.c);
  const liveBy = new Map<string, number>();
  for (const r of rows) liveBy.set(r.c, (liveBy.get(r.c) ?? 0) + 1);
  const swe = groupBy(pays.filter((x) => x.f === 'software-engineering' && x.l === 'senior'), (x) => x.c);
  const names = Object.fromEntries(m.companies.map((c) => [c.slug, c.name]));
  payCache = {
    withPay: pays.length, total,
    byFunction: m.functions.filter((f) => f.id !== 'other' && (fnG.get(f.id)?.length ?? 0) >= 30)
      .map((f) => { const xs = mids(fnG.get(f.id)!); return { id: f.id, label: f.label, n: xs.length, p25: q(xs, 0.25), median: median(xs), p75: q(xs, 0.75) }; })
      .sort((a, b) => b.median - a.median),
    byLevel: m.levels.filter((l) => (lvG.get(l.id)?.length ?? 0) >= 30).map((l) => ({ id: l.id, label: l.label, n: lvG.get(l.id)!.length, median: median(mids(lvG.get(l.id)!)) })),
    byCompany: [...coG].filter(([, xs]) => xs.length >= 20)
      .map(([slug, xs]) => ({ slug, name: names[slug] ?? slug, live: liveBy.get(slug) ?? 0, withPay: xs.length, share: pct(xs.length, liveBy.get(slug) ?? 0), median: median(mids(xs)) }))
      .sort((a, b) => b.share - a.share),
    seniorSwe: [...swe].filter(([, xs]) => xs.length >= 5).map(([slug, xs]) => ({ slug, name: names[slug] ?? slug, n: xs.length, median: median(mids(xs)) }))
      .sort((a, b) => b.median - a.median).slice(0, 15),
  };
  return payCache;
}

export const usd = (n: number) => `$${Math.round(n / 1000).toLocaleString('en-US')}k`;
