/** Build-time access to pipeline output (public/data). Pages render with whatever the last run produced. */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { projectRoot } from './root';
import { rowListedAt, type JobRecord, type Manifest, type Row } from './jobs';

const DATA = join(projectRoot(), 'public', 'data');

const emptyManifest: Manifest = {
  generatedAt: new Date(0).toISOString(), total: 0, newToday: 0, includeFrontline: false, staleCompanies: [],
  functions: [], levels: [], employment: {}, workplace: {}, companies: [], newest: [],
};

/** H-1B filings per company from config/h1b.yaml (refresh with scripts/h1b-sponsors.py). */
export function loadH1b(): { year: number; asOf: string; filings: Record<string, number> } {
  const p = join(projectRoot(), 'config', 'h1b.yaml');
  if (!existsSync(p)) return { year: 0, asOf: '', filings: {} };
  const d = parse(readFileSync(p, 'utf8')) as { year: number; asOf: string; companies: Record<string, { filings: number }> };
  return { year: d.year, asOf: d.asOf, filings: Object.fromEntries(Object.entries(d.companies ?? {}).map(([k, v]) => [k, v.filings])) };
}

let manifestCache: Manifest | undefined;
export function loadManifest(): Manifest {
  if (manifestCache) return manifestCache;
  const p = join(DATA, 'manifest.json');
  const m = existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as Manifest) : emptyManifest;
  const { filings } = loadH1b();
  for (const c of m.companies) if (filings[c.slug] > 0) c.h1b = filings[c.slug];
  return (manifestCache = m);
}

let rowsCache: Row[] | null = null;
export function loadAllRows(): Row[] {
  const dir = join(DATA, 'idx');
  if (!existsSync(dir)) return [];
  return (rowsCache ??= readdirSync(dir).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Row[]));
}

/**
 * How many roles get their own pre-built, indexable page at /jobs/<id>/ (newest first).
 * Cloudflare Pages allows 20,000 files per deploy on the free plan; the rest of the site uses ~500,
 * so this leaves room to grow. Older roles still open via /jobs/<id>/ → /jobs/view/?id= (functions/jobs).
 */
export const PREBUILT_JOBS = 15_000;

let prebuiltCache: string[] | null = null;
/** Ids that get a pre-built page: the home page's newest roles first, then the freshest of the rest. */
export function prebuiltIds(m: Manifest = loadManifest()): string[] {
  if (prebuiltCache) return prebuiltCache;
  const ids = new Set(m.newest.map((r) => r.i));
  for (const r of [...loadAllRows()].sort((a, b) => rowListedAt(b) - rowListedAt(a))) {
    if (ids.size >= PREBUILT_JOBS) break;
    ids.add(r.i);
  }
  return (prebuiltCache = [...ids]);
}

/** Loads many job records one description shard at a time, so the ~500 MB of shards never sit in memory together. */
export function loadJobs(ids: string[]): JobRecord[] {
  const byShard = new Map<string, string[]>();
  for (const id of ids) (byShard.get(id.slice(0, 2)) ?? byShard.set(id.slice(0, 2), []).get(id.slice(0, 2))!).push(id);
  const found = new Map<string, JobRecord>();
  for (const [k, list] of byShard) {
    const p = join(DATA, 'desc', `${k}.json`);
    if (!existsSync(p)) continue;
    const shard = JSON.parse(readFileSync(p, 'utf8')) as Record<string, JobRecord>;
    for (const id of list) if (shard[id]) found.set(id, shard[id]);
  }
  return ids.flatMap((id) => found.get(id) ?? []);
}

const shardCache = new Map<string, Record<string, JobRecord>>();
export function loadJob(id: string): JobRecord | undefined {
  const k = id.slice(0, 2);
  if (!shardCache.has(k)) {
    const p = join(DATA, 'desc', `${k}.json`);
    shardCache.set(k, existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {});
  }
  return shardCache.get(k)![id];
}

export function loadRunReport(): any | null {
  const p = join(DATA, 'run-report.json');
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
}

/** Ids that get a pre-rendered /jobs/<id>/ page (see PREBUILT_JOBS). */
export const prerenderedIds = prebuiltIds;
