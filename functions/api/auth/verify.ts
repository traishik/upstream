/** POST /api/auth/verify {t} — finishes an email sign-in link (the /signin page posts it, so mail scanners can't use it up). */
import { json } from '../_shared';
import { consumeLoginToken, forbidden, sameOrigin, startSession, upsertUser, type Env } from '../_auth';

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!sameOrigin(request)) return forbidden();
  let t = '';
  try { t = String((JSON.parse((await request.text()).slice(0, 2000)) as { t?: unknown }).t ?? ''); } catch { /* invalid */ }
  const tok = await consumeLoginToken(env, t);
  if (!tok) return json({ ok: false, error: 'expired' }, 400);
  const userId = await upsertUser(env, tok.email, { newsletter: tok.newsletter });
  const res = json({ ok: true });
  for (const c of await startSession(env, userId)) res.headers.append('set-cookie', c);
  return res;
};
