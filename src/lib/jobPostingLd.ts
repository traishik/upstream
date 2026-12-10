/**
 * Google "JobPosting" structured data for /jobs/<id>/ pages.
 * Careers sites write locations every which way ("Seattle, Washington", "US - GA - Atlanta",
 * "Remote - Canada: Select locations"), so this turns each into a proper PostalAddress
 * (city, state/province, country) and handles remote roles the way Google's job search expects.
 */
import type { JobRecord } from './jobs';

const US: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE',
  'district of columbia': 'DC', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA',
  kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN',
  mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ',
  'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR',
  pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT',
  vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY', 'puerto rico': 'PR',
};
const US_CODES = new Set(Object.values(US));
const CA: Record<string, string> = {
  alberta: 'AB', 'british columbia': 'BC', manitoba: 'MB', 'new brunswick': 'NB', 'newfoundland and labrador': 'NL', 'nova scotia': 'NS',
  ontario: 'ON', 'prince edward island': 'PE', quebec: 'QC', saskatchewan: 'SK',
};
const CA_CODES = new Set(Object.values(CA));
const COUNTRIES: [RegExp, string][] = [
  [/\b(united states( of america)?|usa|u\.s\.a?\.?|us)\b/i, 'US'], [/\bcanada\b/i, 'CA'], [/\b(united kingdom|uk|england|london)\b/i, 'GB'],
  [/\bindia\b/i, 'IN'], [/\bireland\b/i, 'IE'], [/\bgermany\b/i, 'DE'], [/\bmexico\b(?!.*new)/i, 'MX'], [/\bsingapore\b/i, 'SG'],
  [/\baustralia\b/i, 'AU'], [/\bjapan\b/i, 'JP'], [/\bisrael\b/i, 'IL'], [/\bnetherlands\b/i, 'NL'], [/\bfrance\b/i, 'FR'],
];
/** Words that are never part of a city name. */
const NOISE = /^(remote|hybrid|onsite|office|headquarters|hq|select locations?|only|or|and|multiple locations|various|anywhere|nationwide|virtual|campus|general offices)$/i;

export interface Address { '@type': 'PostalAddress'; addressLocality?: string; addressRegion?: string; addressCountry: string }

const title = (s: string) => (s === s.toUpperCase() && s.length > 3 ? s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : s);

/** One raw location string → address parts. `remoteOnly` when it names no place smaller than a country. */
export function parseLocation(raw: string): { address: Address; remoteOnly: boolean } {
  let s = raw.replace(/\bnew york city\b/gi, 'New York').replace(/\(.*?\)/g, ' ').replace(/[–—]/g, '-').trim();
  let country = '';
  for (const [re, code] of COUNTRIES) if (re.test(s)) { country = code; s = s.replace(re, ' '); break; }
  // Split on separators; also try two-word names ("New York", "British Columbia") before single words.
  const parts = s.split(/\s*[,;:/|]\s*|\s+-\s+|\s*-\s*(?=[A-Z]{2}\b)/).map((p) => p.trim()).filter(Boolean);
  let region = '';
  // A two-letter code wins over a full state name, so "New York, NY" keeps New York as the city.
  const codeAt = parts.findIndex((p) => p.length === 2 && (country === 'CA' ? CA_CODES : US_CODES).has(p.toUpperCase()));
  if (codeAt >= 0) { region = parts[codeAt].toUpperCase(); country ||= 'US'; parts.splice(codeAt, 1); }
  const rest: string[] = [];
  for (const p of parts) {
    const low = p.toLowerCase();
    const up = p.toUpperCase();
    if (!region && US[low]) { region = US[low]; country ||= 'US'; continue; }
    if (!region && CA[low]) { region = CA[low]; country ||= 'CA'; continue; }
    if (!region && p.length === 2 && US_CODES.has(up) && country !== 'CA') { region = up; country ||= 'US'; continue; }
    if (!region && p.length === 2 && CA_CODES.has(up) && country === 'CA') { region = up; continue; }
    // "Austin Texas", "Chicago Illinois", "California San Francisco": a state name inside a longer part.
    const m = !region && Object.keys(US).sort((a, b) => b.length - a.length).find((n) => new RegExp(`(^|\\s)${n}(\\s|$)`, 'i').test(low) && low !== n);
    if (m) { region = US[m]; country ||= 'US'; const left = p.replace(new RegExp(`(^|\\s)${m}(\\s|$)`, 'i'), ' ').trim(); if (left) rest.push(left); continue; }
    rest.push(p);
  }
  const city = rest.map((p) => p.replace(/\b(office|campus|headquarters|hq)\b/gi, '').replace(/\s+/g, ' ').trim()).find((p) => p && !NOISE.test(p) && !/\d/.test(p) && p.length <= 40);
  const locality = city ? title(city.replace(/^new york city$/i, 'New York')) : undefined;
  const address: Address = { '@type': 'PostalAddress', ...(locality ? { addressLocality: locality } : {}), ...(region ? { addressRegion: region } : {}), addressCountry: country || 'US' };
  return { address, remoteOnly: !locality && !region };
}

const EMPLOYMENT: Record<string, string> = { 'full-time': 'FULL_TIME', 'part-time': 'PART_TIME', internship: 'INTERN', contract: 'CONTRACTOR' };
const UNIT: [RegExp, string][] = [[/hour/i, 'HOUR'], [/day/i, 'DAY'], [/week/i, 'WEEK'], [/month/i, 'MONTH'], [/year|annual|yr/i, 'YEAR']];

export function jobPostingLd(job: JobRecord & { workplace?: string; employmentType?: string; firstSeenAt?: string; postedAt?: string; applyUrl?: string; descriptionHtml?: string },
  opts: { companyName: string; companySite?: string; pageUrl: string }) {
  const parsed = (job.locations ?? []).slice(0, 10).map(parseLocation);
  const places = parsed.filter((p) => !p.remoteOnly);
  const seen = new Set<string>();
  const jobLocation = places
    .filter((p) => { const k = JSON.stringify(p.address); return !seen.has(k) && seen.add(k); })
    .slice(0, 5)
    .map((p) => ({ '@type': 'Place', address: p.address }));
  const remote = job.workplace === 'remote';
  const remoteCountries = [...new Set((remote ? parsed : []).map((p) => p.address.addressCountry))];
  const s = job.salaryRange;
  const unit = UNIT.find(([re]) => re.test(s?.period ?? ''))?.[1] ?? 'YEAR';
  const baseSalary = s && (s.min || s.max) ? {
    '@type': 'MonetaryAmount', currency: s.currency || 'USD',
    value: { '@type': 'QuantitativeValue', ...(s.min ? { minValue: s.min } : {}), ...(s.max ? { maxValue: s.max } : {}), unitText: unit },
  } : undefined;

  return {
    '@context': 'https://schema.org/',
    '@type': 'JobPosting',
    title: job.title,
    description: job.descriptionHtml || job.title,
    datePosted: job.postedAt ?? job.firstSeenAt,
    hiringOrganization: { '@type': 'Organization', name: opts.companyName, ...(opts.companySite ? { sameAs: opts.companySite } : {}) },
    ...(EMPLOYMENT[job.employmentType ?? ''] ? { employmentType: EMPLOYMENT[job.employmentType!] } : {}),
    // Google needs a jobLocation unless the role is remote; a remote role with no office lists only where applicants may live.
    ...(jobLocation.length ? { jobLocation } : remote ? {} : { jobLocation: [{ '@type': 'Place', address: { '@type': 'PostalAddress', addressCountry: parsed[0]?.address.addressCountry ?? 'US' } }] }),
    ...(remote ? { jobLocationType: 'TELECOMMUTE', applicantLocationRequirements: (remoteCountries.length ? remoteCountries : ['US']).map((c) => ({ '@type': 'Country', name: c })) } : {}),
    ...(baseSalary ? { baseSalary } : {}),
    identifier: { '@type': 'PropertyValue', name: opts.companyName, value: job.id },
    directApply: false,
    url: opts.pageUrl,
  };
}
