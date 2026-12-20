import { useEffect, useState } from 'react';
import { deleteAccount, getMe, signOut, signinHref, updateMe, type Me, type Prefs } from '@/lib/account';
import MultiSelect from '@/modules/jobs/components/MultiSelect';

/** /account: what we email you about (preferences), the newsletter switch, sign out, delete account. */
type Opt = [string, string];
const field = 'h-12 w-full rounded-[var(--radius)] border border-hairline bg-surface px-4 text-sm text-ink placeholder:text-muted transition-colors duration-200 hover:border-hairline-strong focus:border-accent focus:outline-none';

export default function Account({ functions, levels, workplace, companies, locations }: { functions: Opt[]; levels: Opt[]; workplace: Opt[]; companies: Opt[]; locations: Opt[] }) {
  const [me, setMe] = useState<Me | null>(null);
  const [prefs, setPrefs] = useState<Prefs>({});
  const [newsletter, setNewsletter] = useState(false);
  const [insights, setInsights] = useState(false);
  const [status, setStatus] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    getMe(true).then((m) => {
      if (!m.user) { location.replace(signinHref('/account')); return; }
      setMe(m);
      setPrefs(m.user.prefs ?? {});
      setNewsletter(m.user.newsletter);
      setInsights(m.user.insights);
      // Arriving from "Get the recap by email" on an Insights page: switch it on (that click was the opt-in).
      if (new URLSearchParams(location.search).get('insights') === '1') {
        history.replaceState(null, '', '/account/');
        if (!m.user.insights) updateMe({ insights: true }).then((r) => {
          if (!r.ok) return;
          setInsights(true);
          setStatus('Insights newsletter switched on. The next recap arrives this weekend.');
          (window as any).upstreamTrack?.('insights_on', {});
        });
        else setStatus('You already get the insights newsletter.');
      }
    });
  }, []);

  if (!me?.user) return <p className="meta py-16">Loading…</p>;

  const set = (k: keyof Prefs) => (v: string[]) => setPrefs((p) => ({ ...p, [k]: v }));
  const save = async () => {
    setStatus('Saving…');
    const r = await updateMe({ prefs, newsletter, insights });
    setStatus(r.ok ? 'Saved.' : 'Couldn’t save. Please try again.');
    if (r.ok) (window as any).upstreamTrack?.('prefs_saved', { newsletter: newsletter ? 1 : 0 });
  };

  return (
    <div className="flex flex-col gap-12">
      <p className="text-muted">Signed in as <strong className="font-medium text-ink">{me.user.email}</strong></p>

      <section className="flex flex-col gap-6">
        <div>
          <h2 className="text-[length:var(--t-h3)]">What are you looking for?</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted">We use this to pick roles for your weekly email. Leave a field empty to mean “any”.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <MultiSelect label="Functions" all="Any function" value={prefs.functions ?? []} onChange={set('functions')} options={functions} cls={field} />
          <MultiSelect label="Levels" all="Any level" value={prefs.levels ?? []} onChange={set('levels')} options={levels} cls={field} />
          <MultiSelect label="Locations" all="Anywhere" value={prefs.locations ?? []} onChange={set('locations')} options={locations} cls={field} searchable allowCustom placeholder="City, state or “remote”" />
          <MultiSelect label="Workplace" all="Any workplace" value={prefs.workplace ?? []} onChange={set('workplace')} options={workplace} cls={field} />
          <MultiSelect label="Companies" all="Any company" value={prefs.companies ?? []} onChange={set('companies')} options={companies} cls={field} searchable />
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-[length:var(--t-h3)]">Emails</h2>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" checked={newsletter} onChange={(e) => setNewsletter(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-accent)]" />
          <span>Send me a weekly pick of new roles that match the preferences above. <span className="text-muted">Every email has a one-click unsubscribe.</span></span>
        </label>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" checked={insights} onChange={(e) => setInsights(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-accent)]" />
          <span>Send me the <a href="/insights/reports/" className="link">insights newsletter</a>: a job-market recap every weekend, plus monthly, quarterly and yearly reviews.</span>
        </label>
      </section>

      <div className="flex flex-wrap items-center gap-4">
        <button type="button" onClick={save} className="inline-flex h-12 items-center rounded-full bg-ink px-8 text-sm text-surface transition-opacity duration-200 hover:opacity-90">Save preferences</button>
        <span className="meta" aria-live="polite">{status}</span>
      </div>

      <section className="flex flex-col gap-4 border-t border-hairline pt-8">
        <div className="flex flex-wrap gap-6 text-sm">
          <a href="/saved/" className="link">Saved roles →</a>
          <button type="button" className="link" onClick={async () => { await signOut(); location.replace('/'); }}>Sign out</button>
        </div>
        {!confirmDelete ? (
          <button type="button" className="meta w-fit hover:text-ink" onClick={() => setConfirmDelete(true)}>Delete my account</button>
        ) : (
          <div className="flex flex-col gap-3 rounded-[var(--radius)] border border-accent/50 p-4 text-sm">
            <p>This permanently deletes your account, saved roles and preferences. It can’t be undone.</p>
            <div className="flex gap-4">
              <button type="button" className="link text-accent" onClick={async () => { const r = await deleteAccount(); if (r.ok) location.replace('/'); }}>Yes, delete everything</button>
              <button type="button" className="link" onClick={() => setConfirmDelete(false)}>Keep my account</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
