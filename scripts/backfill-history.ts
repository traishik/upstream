/**
 * One-off: rebuild company-level market history from the run reports committed since November 2026
 * (data/run-report.json in git history), for days before pipeline/history.ts started recording.
 * Those days only have per-company counts (no job family or level), and are marked `backfilled: true`.
 * Days that already have a history file are left alone.
 *
 *   npx tsx scripts/backfill-history.ts
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { emptyCounts, pacificDate, type DayHistory } from '../pipeline/history.ts';

const dir = 'data/history';
mkdirSync(dir, { recursive: true });
const commits = execFileSync('git', ['log', '--reverse', '--format=%H', '--', 'data/run-report.json'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
const days = new Map<string, DayHistory & { backfilled: true }>();
const seenRuns = new Set<string>();

for (const sha of commits) {
  let r: any;
  try { r = JSON.parse(execFileSync('git', ['show', `${sha}:data/run-report.json`], { encoding: 'utf8', maxBuffer: 64 << 20 })); } catch { continue; }
  if (!r?.finishedAt || seenRuns.has(r.finishedAt) || r.skipDeploy) continue;
  seenRuns.add(r.finishedAt);
  const date = pacificDate(new Date(r.finishedAt));
  if (existsSync(`${dir}/${date}.json`)) continue;
  const d = days.get(date) ?? { date, runs: 0, firstRunAt: r.finishedAt, lastRunAt: r.finishedAt, added: emptyCounts(), removed: emptyCounts(), coverage: { added: {} as Record<string, number>, removed: {} as Record<string, number> }, snapshot: emptyCounts(), backfilled: true as const };
  d.runs++;
  d.lastRunAt = r.finishedAt;
  const snap = emptyCounts();
  for (const c of r.companies ?? []) {
    if (c.mode !== 'fetch') continue;
    const pub = c.published ?? 0;
    snap.total += pub; if (pub) snap.company[c.slug] = pub;
    // A company that published nothing this run, or re-added most of its roles at once (a new company, a broken
    // feed coming back), counts as coverage, not hiring.
    if (c.status === 'ok' && pub > 0 && (c.added ?? 0) <= pub * 0.5 && (c.removed ?? 0) <= pub * 0.5) {
      if (c.added) { d.added.total += c.added; d.added.company[c.slug] = (d.added.company[c.slug] ?? 0) + c.added; }
      if (c.removed) { d.removed.total += c.removed; d.removed.company[c.slug] = (d.removed.company[c.slug] ?? 0) + c.removed; }
    } else {
      if (c.added) d.coverage.added[c.slug] = (d.coverage.added[c.slug] ?? 0) + c.added;
      if (c.removed) d.coverage.removed[c.slug] = (d.coverage.removed[c.slug] ?? 0) + c.removed;
    }
  }
  d.snapshot = snap;
  days.set(date, d);
}
for (const d of days.values()) writeFileSync(`${dir}/${d.date}.json`, JSON.stringify(d));
console.log(`backfilled ${days.size} days from ${seenRuns.size} runs: ${[...days.keys()][0]} … ${[...days.keys()].at(-1)}`);
