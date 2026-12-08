import { describe, expect, it } from 'vitest';
import { listedAt, listedLabel, sortFreshest, timeAgo } from '../../src/lib/jobs.ts';

const now = Date.UTC(2026, 11, 8, 12);
const h = 36e5;
const row = (c: string, hoursAgo: number) => ({ c, t: now - hoursAgo * h });
const sort = (rows: ReturnType<typeof row>[]) => sortFreshest(rows, (r) => r.c, (r) => r.t, now);

describe('sortFreshest', () => {
  it('takes companies in turns when their roles show the same age', () => {
    const rows = [row('a', 6), row('a', 6.1), row('a', 6.2), row('b', 6.3), row('b', 5.9), row('c', 6)];
    expect(sort(rows).map((r) => r.c).join('')).toBe('bacbaa');
  });
  it('never puts an older shown age above a newer one', () => {
    const rows = Array.from({ length: 2000 }, (_, i) => row(`c${i % 9}`, (i * 7.3) % 200));
    const shown = sort(rows).map((r) => r.t);
    const ages = shown.map((t) => { const x = timeAgo(t, now); const n = parseFloat(x) || 0; return x.endsWith('m ago') ? n / 60 : x.endsWith('h ago') ? n : x.endsWith('d ago') ? n * 24 : 0; });
    for (let i = 1; i < ages.length; i++) expect(ages[i]).toBeGreaterThanOrEqual(ages[i - 1]);
    expect(shown).toHaveLength(2000);
  });
  it('puts a 6-hour-old role above a 12-hour-old one from another company', () => {
    expect(sort([row('a', 12), row('b', 6)]).map((r) => r.c)).toEqual(['b', 'a']);
  });
});

describe('listedAt', () => {
  const min = (hoursAgo: number) => Math.round((now - hoursAgo * h) / 60000);
  it('uses first-seen when a re-crawl stamped "Posted today" later', () => {
    expect(listedAt(min(1), min(5))).toBe(min(5) * 60000);
  });
  it('uses first-seen for a date-only posting seen that same day', () => {
    const midnight = Date.UTC(2026, 11, 8) / 60000;
    expect(listedAt(midnight, min(2))).toBe(min(2) * 60000);
    expect(listedLabel({ p: midnight, fs: min(2) }, now)).toBe('Posted 2h ago');
  });
  it('shows a date-only posting first seen days later as a day, not hours', () => {
    const midnight = Date.UTC(2026, 11, 6) / 60000;
    expect(listedLabel({ p: midnight, fs: min(1) }, now)).toBe('Posted 2d ago');
  });
});
