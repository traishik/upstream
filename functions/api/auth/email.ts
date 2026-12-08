/** POST /api/auth/email {email, next, newsletter, cf-turnstile-response} — emails a one-time sign-in link. */
import { EMAIL_RE, clean, json, rateLimited, readBody, verifyTurnstile } from '../_shared';
import { configured, createLoginToken, forbidden, normEmail, recentLinks, safeNext, sameOrigin, sendEmail, type Env } from '../_auth';

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!sameOrigin(request)) return forbidden();
  if (!configured(env).email) return json({ ok: false, error: 'not-configured' }, 503);
  let b: Record<string, string>;
  try { b = await readBody(request); } catch { return json({ ok: false, error: 'too-large' }, 413); }
  if (b.website) return json({ ok: true }); // honeypot
  if (await rateLimited(env, request, 'signin')) return json({ ok: false, error: 'slow-down' }, 429);

  const email = normEmail(clean(b.email, 254));
  if (!EMAIL_RE.test(email)) return json({ ok: false, error: 'email' }, 400);
  if (!(await verifyTurnstile(b['cf-turnstile-response'] ?? '', env.TURNSTILE_SECRET))) return json({ ok: false, error: 'verification' }, 403);
  if ((await recentLinks(env, email)) >= 5) return json({ ok: false, error: 'slow-down' }, 429);

  const t = await createLoginToken(env, email, b.newsletter === 'true' || b.newsletter === 'on');
  const origin = new URL(request.url).origin;
  const link = `${origin}/signin/?t=${encodeURIComponent(t)}&next=${encodeURIComponent(safeNext(b.next))}`;
  const ok = await sendEmail(env, {
    to: email,
    subject: 'Your Upstream sign-in link',
    text: `Here is your link to sign in to Upstream:\n\n${link}\n\nIt works once and expires in 20 minutes. If you didn't ask for it, you can ignore this email.\n\nUpstream · upstreamjobs.org`,
    html: `<div style="font-family:Georgia,serif;max-width:480px;margin:0 auto;padding:32px 24px;color:#1c1a17;background:#faf7f0">
<p style="font-size:22px;margin:0 0 16px">Upstream.</p>
<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6">Tap the button to sign in. It works once and expires in 20 minutes.</p>
<p style="margin:24px 0"><a href="${link}" style="font-family:Arial,sans-serif;background:#1c1a17;color:#faf7f0;padding:12px 24px;border-radius:999px;text-decoration:none;font-size:15px">Sign in to Upstream</a></p>
<p style="font-family:Arial,sans-serif;font-size:13px;color:#6b665d;line-height:1.6">If you didn't ask for this, ignore it; nothing happens without the link.</p></div>`,
  });
  return ok ? json({ ok: true }) : json({ ok: false, error: 'send' }, 502);
};
