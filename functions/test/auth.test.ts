import { describe, expect, it } from 'vitest';
import { cleanPrefs, googleClaims, readCookie, safeNext, sameOrigin, sha256 } from '../api/_auth';

const enc = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const idToken = (claims: object) => `${enc({ alg: 'RS256' })}.${enc(claims)}.sig`;
const now = Date.UTC(2026, 11, 8);
const good = { iss: 'https://accounts.google.com', aud: 'client-1', exp: now / 1000 + 600, email: 'Jane@Example.com', email_verified: true, sub: '123', name: 'Jane' };

describe('safeNext', () => {
  it('keeps same-site paths only', () => {
    expect(safeNext('/jobs/abc/?x=1')).toBe('/jobs/abc/?x=1');
    expect(safeNext('//evil.com')).toBe('/saved');
    expect(safeNext('/\\evil.com')).toBe('/saved');
    expect(safeNext('https://evil.com')).toBe('/saved');
    expect(safeNext('javascript:alert(1)')).toBe('/saved');
    expect(safeNext(null)).toBe('/saved');
  });
});

describe('googleClaims', () => {
  it('accepts a valid token and lowercases the email', () => {
    expect(googleClaims(idToken(good), 'client-1', now)).toEqual({ sub: '123', email: 'jane@example.com', name: 'Jane' });
  });
  it('rejects wrong audience, issuer, expired or unverified emails', () => {
    expect(googleClaims(idToken({ ...good, aud: 'other' }), 'client-1', now)).toBeNull();
    expect(googleClaims(idToken({ ...good, iss: 'https://evil.com' }), 'client-1', now)).toBeNull();
    expect(googleClaims(idToken({ ...good, exp: now / 1000 - 1 }), 'client-1', now)).toBeNull();
    expect(googleClaims(idToken({ ...good, email_verified: false }), 'client-1', now)).toBeNull();
    expect(googleClaims('garbage', 'client-1', now)).toBeNull();
  });
});

describe('request helpers', () => {
  it('reads cookies by exact name', () => {
    const r = new Request('https://upstreamjobs.org/', { headers: { cookie: 'a=1; __Host-up_s=abc%3D; up_in=1' } });
    expect(readCookie(r, '__Host-up_s')).toBe('abc=');
    expect(readCookie(r, 'up_s')).toBeUndefined();
  });
  it('requires a same-origin Origin header', () => {
    const mk = (origin?: string) => new Request('https://upstreamjobs.org/api/saved', { method: 'POST', headers: origin ? { origin } : {} });
    expect(sameOrigin(mk('https://upstreamjobs.org'))).toBe(true);
    expect(sameOrigin(mk('https://evil.com'))).toBe(false);
    expect(sameOrigin(mk())).toBe(false);
  });
  it('hashes tokens', async () => {
    expect(await sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('cleanPrefs', () => {
  it('keeps only known keys with short string lists', () => {
    expect(cleanPrefs({ levels: ['senior', 'senior', 5, ''], locations: ['<b>Seattle</b>'], evil: ['x'] })).toEqual({ levels: ['senior'], locations: ['bSeattle/b'] });
    expect(cleanPrefs('nope')).toEqual({});
    expect(cleanPrefs({ functions: Array.from({ length: 50 }, (_, i) => `f${i}`) }).functions).toHaveLength(30);
  });
});
