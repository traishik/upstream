/** /api/saved — the signed-in person's saved roles. GET lists, POST adds (one or many), DELETE ?id= removes. */
import { clean, json } from './_shared';
import { currentUser, forbidden, sameOrigin, unauthorized, type Env } from './_auth';

const MAX = 500;
const ID_RE = /^[a-f0-9]{6,40}$/;

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const u = await currentUser(env, request);
  if (!u) return unauthorized();
  const { results } = await env.DB.prepare('SELECT job_id AS id, title AS t, company AS c, saved_at FROM saved_jobs WHERE user_id = ?1 ORDER BY saved_at DESC')
    .bind(u.id).all<{ id: string; t: string; c: string; saved_at: string }>();
  return json({ ok: true, items: results.map((r) => ({ id: r.id, t: r.t, c: r.c, savedAt: Date.parse(r.saved_at) })) });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!sameOrigin(request)) return forbidden();
  const u = await currentUser(env, request);
  if (!u) return unauthorized();
  let raw: unknown;
  try { raw = JSON.parse((await request.text()).slice(0, 200_000)); } catch { return json({ ok: false, error: 'invalid' }, 400); }
  const b = raw as { items?: unknown[] } & Record<string, unknown>;
  const list = (Array.isArray(b.items) ? b.items : [b]).slice(0, MAX) as Record<string, unknown>[];
  const rows = list
    .map((x) => ({ id: clean(String(x.id ?? ''), 40), t: clean(String(x.t ?? ''), 200), c: clean(String(x.c ?? ''), 60), at: typeof x.savedAt === 'number' ? x.savedAt : Date.now() }))
    .filter((x) => ID_RE.test(x.id) && x.t && x.c);
  if (!rows.length) return json({ ok: false, error: 'invalid' }, 400);
  const have = (await env.DB.prepare('SELECT COUNT(*) AS n FROM saved_jobs WHERE user_id = ?1').bind(u.id).first<{ n: number }>())?.n ?? 0;
  if (have >= MAX) return json({ ok: false, error: 'full' }, 400);
  await env.DB.batch(rows.slice(0, MAX - have).map((r) =>
    env.DB.prepare('INSERT OR IGNORE INTO saved_jobs (user_id, job_id, title, company, saved_at) VALUES (?1, ?2, ?3, ?4, ?5)')
      .bind(u.id, r.id, r.t, r.c, new Date(Math.min(r.at, Date.now())).toISOString())));
  return json({ ok: true, saved: rows.length });
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env }) => {
  if (!sameOrigin(request)) return forbidden();
  const u = await currentUser(env, request);
  if (!u) return unauthorized();
  const id = new URL(request.url).searchParams.get('id') ?? '';
  if (!ID_RE.test(id)) return json({ ok: false, error: 'invalid' }, 400);
  await env.DB.prepare('DELETE FROM saved_jobs WHERE user_id = ?1 AND job_id = ?2').bind(u.id, id).run();
  return json({ ok: true });
};
