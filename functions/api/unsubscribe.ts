/**
 * /api/unsubscribe?t=… — one-click unsubscribe (RFC 8058). POST unsubscribes; GET only shows the
 * confirmation page, so link scanners in mail apps can't unsubscribe anyone by prefetching.
 */
import { json } from './_shared';
import type { Env } from './_auth';

export const onRequestGet: PagesFunction<Env> = async ({ request }) => {
  const q = new URL(request.url).searchParams;
  const t = q.get('t') ?? '';
  const l = q.get('l') === 'insights' ? '&l=insights' : '';
  return Response.redirect(new URL(`/account/unsubscribe/?t=${encodeURIComponent(t)}${l}`, request.url).toString(), 303);
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const q = new URL(request.url).searchParams;
  const t = q.get('t') ?? '';
  if (!t || t.length > 64) return json({ ok: false, error: 'invalid' }, 400);
  if (q.get('l') === 'insights') {
    const r = await env.DB.prepare('UPDATE users SET insights = 0, insights_at = ?2 WHERE unsub_token = ?1').bind(t, new Date().toISOString()).run();
    return json({ ok: (r.meta.changes ?? 0) > 0 });
  }
  const r = await env.DB.prepare("UPDATE users SET newsletter = 0, newsletter_at = ?2, newsletter_src = 'unsubscribe' WHERE unsub_token = ?1")
    .bind(t, new Date().toISOString()).run();
  return json({ ok: (r.meta.changes ?? 0) > 0 });
};
