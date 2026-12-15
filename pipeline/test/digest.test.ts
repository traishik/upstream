import { describe, expect, it } from 'vitest';
import { matches, pick, render } from '../../scripts/digest';

const row = (o: Partial<Parameters<typeof matches>[0]> = {}) => ({ i: 'abc123abc123', c: 'nvidia', t: 'Senior PM', f: 'product-management', l: 'senior', e: 'full-time', w: 'onsite', loc: ['Seattle, Washington'], fs: 1000, ...o });

describe('weekly digest', () => {
  it('empty preferences match everything', () => expect(matches(row(), {})).toBe(true));
  it('filters by function, level, company and location', () => {
    expect(matches(row(), { functions: ['software-engineering'] })).toBe(false);
    expect(matches(row(), { levels: ['senior', 'staff'], locations: ['seattle'] })).toBe(true);
    expect(matches(row(), { locations: ['remote'] })).toBe(false);
    expect(matches(row({ w: 'remote' }), { locations: ['remote'] })).toBe(true);
    expect(matches(row(), { companies: ['amd'] })).toBe(false);
  });
  it('picks only roles new since the last email, newest first', () => {
    const rows = [row({ i: 'a', fs: 10 }), row({ i: 'b', fs: 30 }), row({ i: 'c', fs: 20 })];
    expect(pick(rows, {}, 15 * 60_000).map((r) => r.i)).toEqual(['b', 'c']);
  });
  it('escapes titles in the HTML and marks sponsors', () => {
    const e = render([row({ t: 'R&D <Lead>' })], 3, { nvidia: 'NVIDIA' }, new Set(['nvidia']));
    expect(e.html).toContain('R&amp;D &lt;Lead&gt;');
    expect(e.html).toContain('Sponsors H-1B');
    expect(e.subject).toBe('3 new roles for you this week: R&D <Lead> at NVIDIA');
    expect(e.text).toContain('2 more match');
  });
});
