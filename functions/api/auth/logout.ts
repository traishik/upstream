/** POST /api/auth/logout — ends this browser's session. */
import { json } from '../_shared';
import { SESSION_COOKIE, forbidden, readCookie, sameOrigin, sha256, signOutCookies, type Env } from '../_auth';

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!sameOrigin(request)) return forbidden();
  const sid = readCookie(request, SESSION_COOKIE);
  if (sid) await env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?1').bind(await sha256(sid)).run();
  const res = json({ ok: true });
  for (const c of signOutCookies()) res.headers.append('set-cookie', c);
  return res;
};
