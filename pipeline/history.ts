/**
 * Market history for the weekly / monthly / quarterly / yearly reports (scripts/reports.ts).
 *
 * After each run, compares the roles just published with the roles published last time and adds the
 * difference to that day's file, data/history/<YYYY-MM-DD>.json (Pacific date, committed to the repo):
 *   added / removed: roles that appeared on / left the board, counted by company, job family, level, workplace,
 *                    company × family and family × level;
 *   coverage:        roles that appeared or left only because a whole company joined or dropped out of our
 *                    coverage (a new company, a broken feed). Kept apart so they never read as hiring news;
 *   snapshot:        what was live at the end of the day's last run, by the same breakdowns.
 * The previous run's published set is kept in data/state/published.json.gz (restored from cache each run).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { Job } from './types.ts';

type Slim = [company: string, fn: string, level: string, workplace: string];
export type Counts = {
  total: number;
  company: Record<string, number>; function: Record<string, number>; level: Record<string, number>; workplace: Record<string, number>;
  companyFunction: Record<string, number>; functionLevel: Record<string, number>;
};
export interface DayHistory {
  date: string; runs: number; firstRunAt: string; lastRunAt: string;
  added: Counts; removed: Counts;
  coverage: { added: Record<string, number>; removed: Record<string, number> };
  snapshot: Counts;
}

export const emptyCounts = (): Counts => ({ total: 0, company: {}, function: {}, level: {}, workplace: {}, companyFunction: {}, functionLevel: {} });
const bump = (o: Record<string, number>, k: string, n = 1) => { o[k] = (o[k] ?? 0) + n; };
export function addTo(c: Counts, [co, fn, lv, wp]: Slim, n = 1) {
  c.total += n;
  bump(c.company, co, n); bump(c.function, fn, n); bump(c.level, lv, n); bump(c.workplace, wp, n);
  bump(c.companyFunction, `${co}|${fn}`, n); bump(c.functionLevel, `${fn}|${lv}`, n);
}
export function mergeCounts(into: Counts, from: Counts) {
  into.total += from.total;
  for (const k of ['company', 'function', 'level', 'workplace', 'companyFunction', 'functionLevel'] as const)
    for (const [key, n] of Object.entries(from[k])) bump(into[k], key, n);
}

/** The calendar date in Pacific time, YYYY-MM-DD. */
export const pacificDate = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });

export function diffRuns(prev: Record<string, Slim> | null, cur: Record<string, Slim>) {
  const added = emptyCounts(), removed = emptyCounts();
  const coverage = { added: {} as Record<string, number>, removed: {} as Record<string, number> };
  if (!prev) return { added, removed, coverage }; // first run with history: nothing to compare against
  const prevCos = new Set(Object.values(prev).map((s) => s[0]));
  const curCos = new Set(Object.values(cur).map((s) => s[0]));
  for (const [id, s] of Object.entries(cur)) {
    if (prev[id]) continue;
    if (!prevCos.has(s[0])) bump(coverage.added, s[0]); else addTo(added, s);
  }
  for (const [id, s] of Object.entries(prev)) {
    if (cur[id]) continue;
    if (!curCos.has(s[0])) bump(coverage.removed, s[0]); else addTo(removed, s);
  }
  return { added, removed, coverage };
}

export function recordHistory(published: Job[], opts: { stateDir: string; historyDir: string; now?: Date }) {
  const now = opts.now ?? new Date();
  const cur: Record<string, Slim> = {};
  for (const j of published) cur[j.id] = [j.company, j.function, j.level, j.workplace];
  const prevPath = join(opts.stateDir, 'published.json.gz');
  let prev: Record<string, Slim> | null = null;
  try { if (existsSync(prevPath)) prev = JSON.parse(gunzipSync(readFileSync(prevPath)).toString('utf8')); } catch { prev = null; }

  const { added, removed, coverage } = diffRuns(prev, cur);
  const snapshot = emptyCounts();
  for (const s of Object.values(cur)) addTo(snapshot, s);

  const date = pacificDate(now);
  mkdirSync(opts.historyDir, { recursive: true });
  const file = join(opts.historyDir, `${date}.json`);
  const day: DayHistory = existsSync(file)
    ? JSON.parse(readFileSync(file, 'utf8'))
    : { date, runs: 0, firstRunAt: now.toISOString(), lastRunAt: now.toISOString(), added: emptyCounts(), removed: emptyCounts(), coverage: { added: {}, removed: {} }, snapshot };
  day.runs++;
  day.lastRunAt = now.toISOString();
  mergeCounts(day.added, added);
  mergeCounts(day.removed, removed);
  for (const [k, n] of Object.entries(coverage.added)) bump(day.coverage.added, k, n);
  for (const [k, n] of Object.entries(coverage.removed)) bump(day.coverage.removed, k, n);
  day.snapshot = snapshot;
  writeFileSync(file, JSON.stringify(day));

  mkdirSync(opts.stateDir, { recursive: true });
  writeFileSync(prevPath, gzipSync(JSON.stringify(cur)));
  return { date, added: added.total, removed: removed.total, firstRun: !prev };
}
