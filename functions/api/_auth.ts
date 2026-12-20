/**
 * Accounts: sessions, sign-in links, Google sign-in and the email sender.
 * Cookies hold random values; the database only ever stores their SHA-256 hashes.
 */
import { json, type Env as BaseEnv } from './_shared';

export interface Env extends BaseEnv {
  /** Resend API key (secret). Without it, email sign-in is switched off. */
  RESEND_API_KEY?: string;
  /** e.g. "Upstream <hello@upstreamjobs.org>" — must be on a domain verified in Resend. */
  EMAIL_FROM?: string;
  /** Google OAuth client (the id is public; the secret is a Pages secret). */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

export interface User {
  id: string; email: string; name: string | null; prefs: string; newsletter: number; insights: number; unsub_token: string;
}

export const SESSION_COOKIE = '__Host-up_s';
export const OAUTH_COOKIE = '__Host-up_o';
const SESSION_DAYS = 90;
const LINK_MINUTES = 20;

export const configured = (env: Env) => ({
  email: Boolean(env.RESEND_API_KEY && env.EMAIL_FROM && env.TURNSTILE_SECRET),
  google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
});

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const randomToken = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
export async function sha256(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function pkceChallenge(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

export function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.get('cookie') ?? '').split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return undefined;
}
export const cookie = (name: string, value: string, maxAge: number) =>
  `${name}=${encodeURIComponent(value)}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;

/** Only same-site paths, so a sign-in link can never bounce someone to another site. */
export function safeNext(next: string | null | undefined): string {
  const n = (next ?? '').trim();
  return /^\/(?![/\\])[^\s]*$/.test(n) && n.length <= 300 ? n : '/saved';
}

/** State-changing requests must come from our own pages (blocks cross-site form posts). */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  return origin !== null && origin === new URL(req.url).origin;
}

export const normEmail = (e: string) => e.trim().toLowerCase();

export async function currentUser(env: Env, req: Request): Promise<User | null> {
  const sid = readCookie(req, SESSION_COOKIE);
  if (!sid || sid.length > 100) return null;
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.prefs, u.newsletter, u.insights, u.unsub_token FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id_hash = ?1 AND s.expires_at > ?2`,
  ).bind(await sha256(sid), new Date().toISOString()).first<User>();
  return row ?? null;
}

/** Returns the Set-Cookie values: the HttpOnly session, plus a harmless `up_in=1` hint the page script can read to show "Account". */
export async function startSession(env: Env, userId: string): Promise<string[]> {
  const sid = randomToken();
  const now = new Date();
  const exp = new Date(now.getTime() + SESSION_DAYS * 864e5);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO sessions (id_hash, user_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)').bind(await sha256(sid), userId, now.toISOString(), exp.toISOString()),
    env.DB.prepare('UPDATE users SET last_login_at = ?2 WHERE id = ?1').bind(userId, now.toISOString()),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?1').bind(now.toISOString()),
  ]);
  return [cookie(SESSION_COOKIE, sid, SESSION_DAYS * 86400), hintCookie(SESSION_DAYS * 86400)];
}
export const hintCookie = (maxAge: number) => `up_in=${maxAge ? 1 : ''}; Path=/; Secure; SameSite=Lax; Max-Age=${maxAge}`;
export const signOutCookies = () => [cookie(SESSION_COOKIE, '', 0), hintCookie(0)];

/** Find or create the account for a verified email (and Google id, if any). Opting in is never undone here. */
export async function upsertUser(env: Env, email: string, opts: { googleSub?: string; name?: string; newsletter?: boolean }): Promise<string> {
  const now = new Date().toISOString();
  const byGoogle = opts.googleSub ? await env.DB.prepare('SELECT id FROM users WHERE google_sub = ?1').bind(opts.googleSub).first<{ id: string }>() : null;
  const existing = byGoogle ?? (await env.DB.prepare('SELECT id FROM users WHERE email = ?1').bind(email).first<{ id: string }>());
  if (existing) {
    await env.DB.prepare(
      `UPDATE users SET google_sub = COALESCE(google_sub, ?2), name = COALESCE(?3, name),
         newsletter = CASE WHEN ?4 = 1 THEN 1 ELSE newsletter END,
         newsletter_at = CASE WHEN ?4 = 1 AND newsletter = 0 THEN ?5 ELSE newsletter_at END,
         newsletter_src = CASE WHEN ?4 = 1 AND newsletter = 0 THEN 'signin' ELSE newsletter_src END
       WHERE id = ?1`,
    ).bind(existing.id, opts.googleSub ?? null, opts.name ?? null, opts.newsletter ? 1 : 0, now).run();
    return existing.id;
  }
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO users (id, email, name, google_sub, created_at, newsletter, newsletter_at, newsletter_src, unsub_token)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
  ).bind(id, email, opts.name ?? null, opts.googleSub ?? null, now, opts.newsletter ? 1 : 0, opts.newsletter ? now : null, opts.newsletter ? 'signin' : null, randomToken(24)).run();
  return id;
}

export async function createLoginToken(env: Env, email: string, newsletter: boolean): Promise<string> {
  const t = randomToken();
  const now = new Date();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO login_tokens (token_hash, email, newsletter, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)')
      .bind(await sha256(t), email, newsletter ? 1 : 0, now.toISOString(), new Date(now.getTime() + LINK_MINUTES * 60_000).toISOString()),
    env.DB.prepare('DELETE FROM login_tokens WHERE expires_at < ?1').bind(new Date(now.getTime() - 864e5).toISOString()),
  ]);
  return t;
}

/** Use a sign-in token once. Returns the email and opt-in it was issued for. */
export async function consumeLoginToken(env: Env, t: string): Promise<{ email: string; newsletter: boolean } | null> {
  if (!t || t.length > 100) return null;
  const now = new Date().toISOString();
  const row = await env.DB.prepare(
    'UPDATE login_tokens SET used_at = ?2 WHERE token_hash = ?1 AND used_at IS NULL AND expires_at > ?2 RETURNING email, newsletter',
  ).bind(await sha256(t), now).first<{ email: string; newsletter: number }>();
  return row ? { email: row.email, newsletter: row.newsletter === 1 } : null;
}

/** How many links went to this address in the last hour (simple abuse guard). */
export async function recentLinks(env: Env, email: string): Promise<number> {
  const since = new Date(Date.now() - 36e5).toISOString();
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_tokens WHERE email = ?1 AND created_at > ?2').bind(email, since).first<{ n: number }>();
  return r?.n ?? 0;
}

export async function sendEmail(env: Env, msg: { to: string; subject: string; text: string; html: string; headers?: Record<string, string> }): Promise<boolean> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [msg.to], subject: msg.subject, text: msg.text, html: msg.html, headers: msg.headers }),
  });
  return res.ok;
}

/**
 * Read the claims of an ID token received straight from Google's token endpoint over TLS
 * (OpenID Connect allows skipping the signature check in exactly this case) and check them.
 */
export function googleClaims(idToken: string, clientId: string, now = Date.now()): { sub: string; email: string; name?: string } | null {
  try {
    const part = idToken.split('.')[1];
    const c = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as Record<string, unknown>;
    if (c.iss !== 'https://accounts.google.com' && c.iss !== 'accounts.google.com') return null;
    if (c.aud !== clientId) return null;
    if (typeof c.exp !== 'number' || c.exp * 1000 < now) return null;
    if (c.email_verified !== true || typeof c.email !== 'string' || typeof c.sub !== 'string') return null;
    return { sub: c.sub, email: normEmail(c.email), name: typeof c.name === 'string' ? c.name.slice(0, 120) : undefined };
  } catch {
    return null;
  }
}

export const unauthorized = () => json({ ok: false, error: 'signin' }, 401);
export const forbidden = () => json({ ok: false, error: 'origin' }, 403);

/** Preferences: short lists of short strings only. */
const PREF_KEYS = ['functions', 'levels', 'locations', 'workplace', 'companies'] as const;
export function cleanPrefs(input: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!input || typeof input !== 'object') return out;
  for (const k of PREF_KEYS) {
    const v = (input as Record<string, unknown>)[k];
    if (!Array.isArray(v)) continue;
    const list = [...new Set(v.filter((x): x is string => typeof x === 'string').map((x) => x.replace(/[\u0000-\u001F<>]/g, '').trim().slice(0, 60)).filter(Boolean))].slice(0, 30);
    if (list.length) out[k] = list;
  }
  return out;
}
