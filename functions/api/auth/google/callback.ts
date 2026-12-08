/** GET /api/auth/google/callback — Google sends the person back here; we check state, swap the code, and sign them in. */
import { OAUTH_COOKIE, cookie, googleClaims, readCookie, safeNext, startSession, upsertUser, type Env } from '../../_auth';

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const url = new URL(request.url);
  const fail = (why: string) => new Response(null, { status: 303, headers: { location: `/signin/?error=${why}`, 'set-cookie': cookie(OAUTH_COOKIE, '', 0) } });
  let saved: { state?: string; verifier?: string; next?: string; nl?: string } = {};
  try { saved = JSON.parse(readCookie(request, OAUTH_COOKIE) ?? '{}'); } catch { /* missing */ }
  const code = url.searchParams.get('code');
  if (!code || !saved.state || url.searchParams.get('state') !== saved.state || !saved.verifier) return fail('google');

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: `${url.origin}/api/auth/google/callback`, grant_type: 'authorization_code', code_verifier: saved.verifier,
    }),
  });
  if (!res.ok) return fail('google');
  const tok = (await res.json()) as { id_token?: string };
  const claims = tok.id_token ? googleClaims(tok.id_token, env.GOOGLE_CLIENT_ID!) : null;
  if (!claims) return fail('google');

  const userId = await upsertUser(env, claims.email, { googleSub: claims.sub, name: claims.name, newsletter: saved.nl === '1' });
  const headers = new Headers({ location: `/signin/?done=1&next=${encodeURIComponent(safeNext(saved.next))}`, 'cache-control': 'no-store' });
  for (const c of await startSession(env, userId)) headers.append('set-cookie', c);
  headers.append('set-cookie', cookie(OAUTH_COOKIE, '', 0));
  return new Response(null, { status: 303, headers });
};
