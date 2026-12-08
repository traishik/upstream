import { describe, expect, it } from 'vitest';
import { sortFreshest } from '../../src/lib/jobs.ts';

const now = Date.UTC(2026, 11, 8, 12);
const h = 36e5;
const row = (c: string, hoursAgo: number) => ({ c, t: now - hoursAgo * h });

describe('sortFreshest', () => {
  it('takes companies in turns within a day instead of listing them in crawl order', () => {
    const rows = [row('a', 1), row('a', 1.1), row('a', 1.2), row('b', 2), row('b', 2.1), row('c', 3)];
    expect(sortFreshest(rows, (r) => r.c, (r) => r.t, now).map((r) => r.c).join('')).toBe('abcaba');
  });
  it('always puts a newer day ahead of an older one', () => {
    const rows = [row('a', 30), row('a', 1), row('b', 50), row('b', 2)];
    expect(sortFreshest(rows, (r) => r.c, (r) => r.t, now).map((r) => r.t)).toEqual([now - h, now - 2 * h, now - 30 * h, now - 50 * h]);
  });
  it('keeps every row', () => {
    const rows = Array.from({ length: 500 }, (_, i) => row(`c${i % 7}`, i % 90));
    expect(sortFreshest(rows, (r) => r.c, (r) => r.t, now)).toHaveLength(500);
  });
});
