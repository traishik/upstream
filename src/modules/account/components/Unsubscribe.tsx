import { useEffect, useState } from 'react';

/** /account/unsubscribe?t=… — one button, no sign-in needed. */
export default function Unsubscribe() {
  const [t, setT] = useState('');
  const [state, setState] = useState<'ready' | 'busy' | 'done' | 'error'>('ready');
  useEffect(() => setT(new URLSearchParams(location.search).get('t') ?? ''), []);
  const go = async () => {
    setState('busy');
    const r = await fetch(`/api/unsubscribe?t=${encodeURIComponent(t)}`, { method: 'POST' }).then((x) => x.json()).catch(() => ({ ok: false }));
    setState(r.ok ? 'done' : 'error');
  };
  if (state === 'done') return <p className="text-lg" aria-live="polite">You’re unsubscribed. No more weekly emails. You can switch them back on from your <a href="/account/" className="link">account</a>.</p>;
  return (
    <div className="flex flex-col items-start gap-4">
      <p className="text-muted">Stop the weekly pick of new roles? Your account and saved roles stay as they are.</p>
      <button type="button" onClick={go} disabled={!t || state === 'busy'} className="inline-flex h-12 items-center rounded-full bg-ink px-8 text-sm text-surface transition-opacity duration-200 hover:opacity-90 disabled:opacity-60">
        {state === 'busy' ? 'Unsubscribing…' : 'Unsubscribe'}
      </button>
      {state === 'error' && <p role="alert" className="text-sm text-accent">That link didn’t work. Sign in and switch the email off from your account instead.</p>}
    </div>
  );
}
