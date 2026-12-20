/**
 * Browser side of accounts. Everything here degrades gracefully: if sign-in isn't switched on yet
 * (no email or Google keys on the server), saves keep working on this device as before.
 */
import { readSaved, writeSaved, type SavedEntry } from './jobs';

export interface Prefs { functions?: string[]; levels?: string[]; locations?: string[]; workplace?: string[]; companies?: string[] }
export interface Me {
  configured: { email: boolean; google: boolean };
  user: null | { email: string; name: string | null; newsletter: boolean; insights: boolean; prefs: Prefs };
}

const OFF: Me = { configured: { email: false, google: false }, user: null };
let me: Promise<Me> | null = null;

export function getMe(force = false): Promise<Me> {
  if (!me || force) {
    me = fetch('/api/me', { headers: { accept: 'application/json' }, credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : OFF))
      .then((d: Me) => ({ configured: d.configured ?? OFF.configured, user: d.user ?? null }))
      .catch(() => OFF);
  }
  return me;
}
export const accountsOn = (m: Me) => m.configured.email || m.configured.google;

const send = (method: string, url: string, body?: unknown) =>
  fetch(url, { method, credentials: 'same-origin', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    .then(async (r) => ({ ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) }));

let savedCache: Promise<SavedEntry[]> | null = null;
export function listSaved(force = false): Promise<SavedEntry[]> {
  if (!savedCache || force) savedCache = send('GET', '/api/saved').then((r) => (r.ok ? (r.data.items as SavedEntry[]) : []));
  return savedCache;
}
export async function addSaved(e: SavedEntry) {
  const r = await send('POST', '/api/saved', e);
  savedCache = null;
  return r.ok;
}
export async function removeSaved(id: string) {
  const r = await send('DELETE', `/api/saved?id=${encodeURIComponent(id)}`);
  savedCache = null;
  return r.ok;
}

/** After signing in: move roles saved on this device into the account, then clear them here. */
export async function mergeLocalSaves(): Promise<number> {
  const local = Object.values(readSaved());
  if (!local.length) return 0;
  const r = await send('POST', '/api/saved', { items: local });
  if (r.ok) writeSaved({});
  savedCache = null;
  return r.ok ? local.length : 0;
}

export const updateMe = (patch: { prefs?: Prefs; newsletter?: boolean; insights?: boolean }) => send('PATCH', '/api/me', patch);
export const deleteAccount = () => send('DELETE', '/api/me');
export const signOut = () => send('POST', '/api/auth/logout');
export const requestLink = (body: Record<string, string>) => send('POST', '/api/auth/email', body);
export const verifyLink = (t: string) => send('POST', '/api/auth/verify', { t });

export const signinHref = (next = location.pathname + location.search) => `/signin/?next=${encodeURIComponent(next)}`;
