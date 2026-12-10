import { describe, it, expect } from 'vitest';
import { parseLocation, jobPostingLd } from '../../src/lib/jobPostingLd';

const a = (s: string) => parseLocation(s).address;
describe('parseLocation', () => {
  it.each([
    ['San Francisco, CA', 'San Francisco', 'CA', 'US'],
    ['Seattle, Washington', 'Seattle', 'WA', 'US'],
    ['New York City, NY', 'New York', 'NY', 'US'],
    ['US - GA - Atlanta', 'Atlanta', 'GA', 'US'],
    ['Austin Texas United States of America', 'Austin', 'TX', 'US'],
    ['California San Francisco', 'San Francisco', 'CA', 'US'],
    ['CHARLOTTE, NC', 'Charlotte', 'NC', 'US'],
    ['San Jose, California, US', 'San Jose', 'CA', 'US'],
    ['USA, CA, Pleasanton', 'Pleasanton', 'CA', 'US'],
  ])('%s', (raw, city, region, country) => {
    expect(a(raw)).toMatchObject({ addressLocality: city, addressRegion: region, addressCountry: country });
  });
  it('country-only remote strings have no city', () => {
    expect(parseLocation('Remote - United States').remoteOnly).toBe(true);
    expect(parseLocation('Remote - Canada: Select locations')).toMatchObject({ remoteOnly: true, address: { addressCountry: 'CA' } });
  });
});

describe('jobPostingLd', () => {
  const base = { id: 'abc123abc123', title: 'Engineer', company: 'x', function: 'eng', level: 'mid', employmentType: 'full-time', locations: ['Remote - United States'], workplace: 'remote', firstSeenAt: '2026-12-01T00:00:00Z', applyUrl: 'https://x', descriptionHtml: '<p>hi</p>' } as never;
  it('remote with no office: TELECOMMUTE + applicant country, no empty jobLocation', () => {
    const ld = jobPostingLd(base, { companyName: 'X', pageUrl: 'https://upstreamjobs.org/jobs/abc123abc123/' }) as Record<string, unknown>;
    expect(ld.jobLocationType).toBe('TELECOMMUTE');
    expect(ld.jobLocation).toBeUndefined();
    expect(ld.applicantLocationRequirements).toEqual([{ '@type': 'Country', name: 'US' }]);
  });
  it('adds baseSalary', () => {
    const ld = jobPostingLd({ ...(base as object), workplace: 'onsite', locations: ['Austin, TX'], salaryRange: { min: 1, max: 2, currency: 'USD', period: '1 YEAR' } } as never, { companyName: 'X', pageUrl: 'u' }) as Record<string, any>;
    expect(ld.baseSalary.value).toMatchObject({ minValue: 1, maxValue: 2, unitText: 'YEAR' });
    expect(ld.jobLocation[0].address).toMatchObject({ addressLocality: 'Austin', addressRegion: 'TX' });
  });
});
