/**
 * POST /api/digest: sends one weekly job-alert email. Called only by the weekly GitHub workflow
 * (scripts/digest.ts), which picks the roles; this endpoint holds the email keys and the addresses.
 *
 * The caller never sees an email address: it names the subscriber by their unsubscribe token, and
 * this endpoint sends only if that person still has the weekly email switched on.
 * Auth: `authorization: Bearer <DIGEST_TOKEN>` (a Pages secret, also a GitHub Actions secret).
 */
import { json } from './_shared';
import { sendEmail, type Env as AuthEnv } from './_auth';

interface Env extends AuthEnv { DIGEST_TOKEN?: string }

function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = request.headers.get('authorization') ?? '';
  if (!env.DIGEST_TOKEN || !sameSecret(auth, `Bearer ${env.DIGEST_TOKEN}`)) return json({ ok: false, error: 'forbidden' }, 403);
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return json({ ok: false, error: 'email-off' }, 503);

  let b: { t?: string; subject?: string; html?: string; text?: string; dryRun?: boolean; list?: string };
  try { b = await request.json(); } catch { return json({ ok: false, error: 'bad-json' }, 400); }
  if (!b.t || b.t.length > 64 || !b.subject || !b.html || !b.text || b.html.length > 200_000) return json({ ok: false, error: 'invalid' }, 400);

  const insights = b.list === 'insights';
  const u = await env.DB.prepare(`SELECT email, unsub_token FROM users WHERE unsub_token = ?1 AND ${insights ? 'insights' : 'newsletter'} = 1`).bind(b.t).first<{ email: string; unsub_token: string }>();
  if (!u) return json({ ok: false, error: 'not-subscribed' }, 404);
  if (b.dryRun) return json({ ok: true, dryRun: true });

  const origin = new URL(request.url).origin;
  const l = insights ? '&l=insights' : '';
  const unsub = `${origin}/api/unsubscribe?t=${encodeURIComponent(u.unsub_token)}${l}`;
  const page = `${origin}/account/unsubscribe/?t=${encodeURIComponent(u.unsub_token)}${l}`;
  const why = insights ? 'You get this because you switched on the Upstream insights newsletter.' : 'You get this because you switched on the weekly email.';
  const footer = `\n\n${why} Manage your emails: ${origin}/account/\nUnsubscribe in one click: ${page}`;
  const footerHtml = `<p style="margin-top:32px;font-size:12px;color:#777">${why} <a href="${origin}/account/">Manage your emails</a> · <a href="${page}">Unsubscribe</a></p>`;
  const ok = await sendEmail(env, {
    to: u.email, subject: b.subject.slice(0, 160), text: b.text + footer, html: b.html.replace('</body>', `${footerHtml}</body>`),
    headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  });
  if (!ok) return json({ ok: false, error: 'send-failed' }, 502);
  if (!insights) await env.DB.prepare('UPDATE users SET digest_at = ?2 WHERE unsub_token = ?1').bind(b.t, new Date().toISOString()).run();
  return json({ ok: true });
};
