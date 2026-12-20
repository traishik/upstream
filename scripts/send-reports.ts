/**
 * Emails each new market recap (content/reports/<kind>/<id>.json with no `sentAt`) to insights-newsletter
 * subscribers, then stamps `sentAt` so it is never sent twice. Run by the refresh workflow after the deploy,
 * so the report's page is live before anyone gets the link.
 *
 *   npx tsx scripts/send-reports.ts            # send
 *   npx tsx scripts/send-reports.ts --dry-run  # check each subscriber, send nothing, stamp nothing
 *
 * Reads only unsubscribe tokens from D1, never addresses; /api/digest looks up the address and sends.
 * Needs CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID (wrangler d1) and DIGEST_TOKEN.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderEmail, type Report } from './reports.ts';

const SITE = process.env.SITE_URL ?? 'https://upstreamjobs.org';
const DRY = process.argv.includes('--dry-run');
const DIR = fileURLToPath(new URL('../content/reports', import.meta.url));
// Bigger periods first, so a weekend that closes a month sends the monthly review before the weekly recap.
const ORDER = ['yearly', 'quarterly', 'monthly', 'weekly'];

async function main() {
  const pending: { file: string; r: Report }[] = [];
  for (const k of ORDER) {
    const d = join(DIR, k);
    if (!existsSync(d)) continue;
    for (const f of readdirSync(d).filter((x) => x.endsWith('.json')).sort()) {
      const r = JSON.parse(readFileSync(join(d, f), 'utf8')) as Report;
      if (!r.sentAt) pending.push({ file: join(d, f), r });
    }
  }
  if (!pending.length) { console.log('no new reports to send'); return; }

  const token = process.env.DIGEST_TOKEN;
  if (!token) throw new Error('DIGEST_TOKEN is not set');
  const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'upstream', '--remote', '--json', '--command',
    'SELECT unsub_token FROM users WHERE insights = 1'], { encoding: 'utf8' });
  const subs = (JSON.parse(out)[0]?.results ?? []) as { unsub_token: string }[];
  console.log(`${pending.length} new report(s), ${subs.length} subscriber(s)`);

  let failed = 0;
  for (const { file, r } of pending) {
    // Make sure the page is live first; the email links to it.
    const page = await fetch(`${SITE}/insights/reports/${r.kind}/${r.id}/`, { method: 'HEAD' }).catch(() => null);
    if (!page?.ok) { console.log(`${r.kind}/${r.id}: page not live yet (${page?.status ?? 'error'}), will retry next run`); continue; }
    const email = renderEmail(r);
    let sent = 0, bad = 0;
    for (const s of subs) {
      const res = await fetch(`${SITE}/api/digest`, {
        method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ t: s.unsub_token, list: 'insights', ...email, dryRun: DRY }),
      });
      if (res.ok) sent++; else { bad++; console.log(`send failed: ${res.status} ${await res.text()}`); }
      await new Promise((ok) => setTimeout(ok, 600)); // Resend rate limit
    }
    console.log(`${r.kind}/${r.id}: ${DRY ? 'checked' : 'sent'} ${sent}, failed ${bad}`);
    failed += bad;
    if (!DRY) writeFileSync(file, JSON.stringify({ ...r, sentAt: new Date().toISOString(), sentTo: sent }, null, 2));
  }
  if (failed) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exit(1); });
