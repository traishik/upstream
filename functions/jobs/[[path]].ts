/**
 * Only the newest roles get a pre-built page at /jobs/<id>/. When a role ages out of that set,
 * its old URL (already known to Google and to anyone who bookmarked it) used to return 404, which
 * Search Console reports as an indexing error. Now:
 *   - a pre-built page or any other file is served as before;
 *   - a role that is still listed redirects to /jobs/view/?id=<id>, which renders it;
 *   - a role that has closed returns 410 Gone (the 404 page body), so Google drops it quickly.
 */
interface Env { ASSETS: Fetcher }

const ID = /^[a-f0-9]{12}$/;

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  const res = await env.ASSETS.fetch(request);
  if (res.status !== 404) return res;

  const url = new URL(request.url);
  const id = url.pathname.replace(/^\/jobs\//, '').replace(/\/$/, '');
  if (!ID.test(id)) return res;

  const shard = await env.ASSETS.fetch(new URL(`/data/desc/${id.slice(0, 2)}.json`, url));
  const jobs = shard.ok ? ((await shard.json()) as Record<string, unknown>) : {};
  if (jobs[id]) {
    return new Response(null, { status: 301, headers: { location: `/jobs/view/?id=${id}`, 'cache-control': 'public, max-age=3600' } });
  }
  return new Response(res.body, { status: 410, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=3600', 'x-robots-tag': 'noindex' } });
};
