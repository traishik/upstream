import { describe, expect, it } from 'vitest';
import { diffRuns, pacificDate } from '../history.ts';
import { periodsBetween } from '../../scripts/reports.ts';

describe('history', () => {
  it('counts hiring changes and keeps coverage changes apart', () => {
    const prev = { a: ['acme', 'swe', 'senior', 'remote'], b: ['acme', 'pm', 'mid', 'onsite'], z: ['gone', 'swe', 'mid', 'onsite'] } as any;
    const cur = { a: ['acme', 'swe', 'senior', 'remote'], c: ['acme', 'swe', 'mid', 'hybrid'], n: ['newco', 'data', 'mid', 'onsite'] } as any;
    const d = diffRuns(prev, cur);
    expect(d.added.total).toBe(1);
    expect(d.added.functionLevel['swe|mid']).toBe(1);
    expect(d.removed.company.acme).toBe(1);
    expect(d.coverage).toEqual({ added: { newco: 1 }, removed: { gone: 1 } });
  });
  it('first run has no changes', () => expect(diffRuns(null, { a: ['x', 'y', 'z', 'remote'] } as any).added.total).toBe(0));
  it('uses the Pacific date', () => expect(pacificDate(new Date('2026-12-20T05:00:00Z'))).toBe('2026-12-19'));
});

describe('periods', () => {
  const p = periodsBetween('2026-11-15', '2027-01-03');
  it('weeks run Saturday to Friday and only finished ones count', () => {
    const w = p.filter((x) => x.kind === 'weekly');
    expect(w[0]).toMatchObject({ start: '2026-11-14', end: '2026-11-20' });
    expect(w.at(-1)!.end).toBe('2027-01-01');
  });
  it('months, quarters and years close at their ends', () => {
    expect(p.filter((x) => x.kind === 'monthly').map((x) => x.id)).toEqual(['2026-11', '2026-12']);
    expect(p.find((x) => x.kind === 'quarterly')).toMatchObject({ id: '2026-q4', start: '2026-10-01', end: '2026-12-31' });
    expect(p.find((x) => x.kind === 'yearly')).toMatchObject({ id: '2026', end: '2026-12-31' });
    expect(periodsBetween('2026-11-15', '2026-12-31').some((x) => x.kind === 'monthly' && x.id === '2026-12')).toBe(false);
  });
});
