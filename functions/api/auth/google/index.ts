/** GET /api/auth/google?next=&newsletter=1 — starts "Sign in with Google" (authorization code + PKCE). */
import { OAUTH_COOKIE, configured, cookie, pkceChallenge, randomToken, safeNext, type Env } from '../../_auth';

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const url = new URL(request.url);
  if (!configured(env).google) return Response.redirect(new URL('/signin/?error=google-off', url).toString(), 303);
  const state = randomToken(16);
  const verifier = randomToken(48);
  const next = safeNext(url.searchParams.get('next'));
  const nl = url.searchParams.get('newsletter') === '1' ? '1' : '0';
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!, redirect_uri: `${url.origin}/api/auth/google/callback`, response_type: 'code',
    scope: 'openid email profile', state, code_challenge: await pkceChallenge(verifier), code_challenge_method: 'S256', prompt: 'select_account',
  }).toString();
  return new Response(null, { status: 302, headers: { location: auth.toString(), 'set-cookie': cookie(OAUTH_COOKIE, JSON.stringify({ state, verifier, next, nl }), 600), 'cache-control': 'no-store' } });
};
