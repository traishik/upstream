/** Build-time access to the market recaps in content/reports/<kind>/<id>.json (written by scripts/reports.ts). */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { projectRoot } from './root';
import type { Kind, Report } from '../../scripts/reports';

export type { Kind, Report };
export const KINDS: { id: Kind; label: string; plural: string }[] = [
  { id: 'weekly', label: 'Weekly recap', plural: 'Weekly recaps' },
  { id: 'monthly', label: 'Monthly review', plural: 'Monthly reviews' },
  { id: 'quarterly', label: 'Quarterly review', plural: 'Quarterly reviews' },
  { id: 'yearly', label: 'Year in review', plural: 'Years in review' },
];
export const kindLabel = (k: Kind) => KINDS.find((x) => x.id === k)!.label;

let cache: Report[] | undefined;
/** All reports, newest period first. */
export function allReports(): Report[] {
  if (cache) return cache;
  const dir = join(projectRoot(), 'content', 'reports');
  const out: Report[] = [];
  for (const k of KINDS) {
    const d = join(dir, k.id);
    if (!existsSync(d)) continue;
    for (const f of readdirSync(d).filter((x) => x.endsWith('.json'))) out.push(JSON.parse(readFileSync(join(d, f), 'utf8')));
  }
  return (cache = out.sort((a, b) => b.end.localeCompare(a.end) || KINDS.findIndex((k) => k.id === b.kind) - KINDS.findIndex((k) => k.id === a.kind)));
}
export const fmtSigned = (x: number) => (x > 0 ? `+${x.toLocaleString('en-US')}` : x < 0 ? `−${(-x).toLocaleString('en-US')}` : '0');
