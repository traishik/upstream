/**
 * Weekly job-alert email. Run by .github/workflows/digest.yml (Mondays) or by hand:
 *
 *   npx tsx scripts/digest.ts            # send
 *   npx tsx scripts/digest.ts --dry-run  # pick roles and check each subscriber, send nothing
 *
 * Reads subscribers' preferences from D1 (never their email addresses), picks up to 15 roles that are
 * new since their last email and match their preferences, and asks /api/digest to send each email.
 * Needs: CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID (for wrangler d1) and DIGEST_TOKEN.
 */
import { execFileSync } from 'node:child_process';
import { parse } from 'yaml';
import { readFileSync } from 'node:fs';

const SITE = process.env.SITE_URL ?? 'https://upstreamjobs.org';
const DRY = process.argv.includes('--dry-run');
const MAX = 15;
const WEEK = 7 * 864e5;

interface Row { i: string; c: string; t: string; f: string; l: string; e: string; w: string; loc: string[]; p?: number; fs: number }
interface Sub { unsub_token: string; prefs: string; digest_at: string | null; newsletter_at: string | null }
type Prefs = Partial<Record<'functions' | 'levels' | 'locations' | 'workplace' | 'companies', string[]>>;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function matches(r: Row, p: Prefs): boolean {
  if (p.functions?.length && !p.functions.includes(r.f)) return false;
  if (p.levels?.length && !p.levels.includes(r.l)) return false;
  if (p.workplace?.length && !p.workplace.includes(r.w)) return false;
  if (p.companies?.length && !p.companies.includes(r.c)) return false;
  if (p.locations?.length) {
    const want = p.locations.map((x) => x.toLowerCase());
    if (!want.some((q) => (q === 'remote' ? r.w === 'remote' : r.loc.some((l) => l.toLowerCase().includes(q))))) return false;
  }
  return true;
}

export function pick(rows: Row[], p: Prefs, sinceMs: number): Row[] {
  return rows
    .filter((r) => r.fs * 60_000 > sinceMs && matches(r, p))
    .sort((a, b) => b.fs - a.fs)
    .slice(0, MAX);
}

export function render(rows: Row[], total: number, names: Record<string, string>, sponsors: Set<string>) {
  const subject = `${total} new role${total === 1 ? '' : 's'} for you this week${rows[0] ? `: ${rows[0].t} at ${names[rows[0].c] ?? rows[0].c}` : ''}`;
  const line = (r: Row) => `${r.t} · ${names[r.c] ?? r.c} · ${r.loc[0] ?? 'United States'}${sponsors.has(r.c) ? ' · Sponsors H-1B' : ''}`;
  const more = total > rows.length ? `\n\n${total - rows.length} more match your preferences: ${SITE}/jobs/` : '';
  const text = `New roles that match your preferences, straight from company careers pages:\n\n${rows.map((r) => `${line(r)}\n${SITE}/jobs/${r.i}/`).join('\n\n')}${more}`;
  const html = `<!doctype html><html><body style="font-family:Georgia,serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1a">
<p style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#777">Upstream · your weekly pick</p>
<h1 style="font-weight:normal;font-size:26px;margin:8px 0 24px">${total} new role${total === 1 ? '' : 's'} that match what you're looking for</h1>
${rows.map((r) => `<p style="margin:0 0 20px;font-family:system-ui,sans-serif"><a href="${SITE}/jobs/${r.i}/" style="color:#1a1a1a;font-size:16px;font-weight:600;text-decoration:none">${esc(r.t)}</a><br><span style="color:#666;font-size:14px">${esc(names[r.c] ?? r.c)} · ${esc(r.loc[0] ?? 'United States')}${sponsors.has(r.c) ? ' · <span style="color:#2f7a4a">Sponsors H-1B</span>' : ''}</span></p>`).join('\n')}
${total > rows.length ? `<p style="font-family:system-ui,sans-serif"><a href="${SITE}/jobs/">${total - rows.length} more on Upstream →</a></p>` : ''}
</body></html>`;
  return { subject, text, html };
}

async function main() {
  const token = process.env.DIGEST_TOKEN;
  if (!token) throw new Error('DIGEST_TOKEN is not set');
  const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'upstream', '--remote', '--json', '--command',
    'SELECT unsub_token, prefs, digest_at, newsletter_at FROM users WHERE newsletter = 1'], { encoding: 'utf8' });
  const subs = (JSON.parse(out)[0]?.results ?? []) as Sub[];
  console.log(`${subs.length} subscriber(s)`);
  if (!subs.length) return;

  const m = await (await fetch(`${SITE}/data/manifest.json`)).json() as { functions: { id: string }[]; companies: { slug: string; name: string }[] };
  const names = Object.fromEntries(m.companies.map((c) => [c.slug, c.name]));
  const rows = (await Promise.all(m.functions.map(async (f) => {
    const r = await fetch(`${SITE}/data/idx/${f.id}.json`);
    return r.ok ? ((await r.json()) as Row[]) : [];
  }))).flat();
  const h1b = parse(readFileSync(new URL('../config/h1b.yaml', import.meta.url), 'utf8')) as { companies: Record<string, { filings: number }> };
  const sponsors = new Set(Object.entries(h1b.companies).filter(([, v]) => v.filings >= 10).map(([k]) => k));
  console.log(`${rows.length} live roles`);

  let sent = 0, empty = 0, failed = 0;
  for (const s of subs) {
    let prefs: Prefs = {};
    try { prefs = JSON.parse(s.prefs); } catch { /* treat as "any" */ }
    const since = Math.max(Date.now() - WEEK, s.digest_at ? Date.parse(s.digest_at) : 0);
    const all = rows.filter((r) => r.fs * 60_000 > since && matches(r, prefs));
    if (!all.length) { empty++; continue; }
    const top = pick(all, prefs, since);
    const email = render(top, all.length, names, sponsors);
    const res = await fetch(`${SITE}/api/digest`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ t: s.unsub_token, ...email, dryRun: DRY }),
    });
    if (res.ok) sent++; else { failed++; console.log(`send failed: ${res.status} ${await res.text()}`); }
    await new Promise((r) => setTimeout(r, 600)); // stay under Resend's rate limit
  }
  console.log(`${DRY ? 'checked' : 'sent'} ${sent}, nothing new for ${empty}, failed ${failed}`);
  if (failed) process.exitCode = 1;
}

if (process.argv[1]?.endsWith('digest.ts')) main().catch((e) => { console.error(e); process.exit(1); });
