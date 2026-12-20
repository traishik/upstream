/** /api/me — who is signed in (GET), update preferences or newsletter choice (PATCH), delete the account (DELETE). */
import { json } from './_shared';
import { cleanPrefs, configured, currentUser, forbidden, sameOrigin, signOutCookies, unauthorized, type Env } from './_auth';

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const u = await currentUser(env, request);
  return json({
    ok: true,
    configured: configured(env),
    user: u && { email: u.email, name: u.name, newsletter: u.newsletter === 1, insights: u.insights === 1, prefs: JSON.parse(u.prefs || '{}') },
  });
};

export const onRequestPatch: PagesFunction<Env> = async ({ request, env }) => {
  if (!sameOrigin(request)) return forbidden();
  const u = await currentUser(env, request);
  if (!u) return unauthorized();
  let raw: unknown;
  try { raw = JSON.parse((await request.text()).slice(0, 16_384)); } catch { return json({ ok: false, error: 'invalid' }, 400); }
  const b = (raw ?? {}) as { prefs?: unknown; newsletter?: unknown; insights?: unknown };
  const now = new Date().toISOString();
  if (b.prefs !== undefined) await env.DB.prepare('UPDATE users SET prefs = ?2 WHERE id = ?1').bind(u.id, JSON.stringify(cleanPrefs(b.prefs))).run();
  if (typeof b.newsletter === 'boolean' && (b.newsletter ? 1 : 0) !== u.newsletter) {
    await env.DB.prepare("UPDATE users SET newsletter = ?2, newsletter_at = ?3, newsletter_src = 'account' WHERE id = ?1").bind(u.id, b.newsletter ? 1 : 0, now).run();
  }
  if (typeof b.insights === 'boolean' && (b.insights ? 1 : 0) !== u.insights) {
    await env.DB.prepare('UPDATE users SET insights = ?2, insights_at = ?3 WHERE id = ?1').bind(u.id, b.insights ? 1 : 0, now).run();
  }
  return json({ ok: true });
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  if (!sameOrigin(request)) return forbidden();
  const u = await currentUser(env, request);
  if (!u) return unauthorized();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM saved_jobs WHERE user_id = ?1').bind(u.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(u.id),
    env.DB.prepare('DELETE FROM login_tokens WHERE email = ?1').bind(u.email),
    env.DB.prepare('DELETE FROM users WHERE id = ?1').bind(u.id),
  ]);
  const res = json({ ok: true });
  for (const c of signOutCookies()) res.headers.append('set-cookie', c);
  return res;
};

