import { useEffect, useRef, useState } from 'react';
import { getMe, mergeLocalSaves, requestLink, verifyLink, type Me } from '@/lib/account';

/**
 * /signin. Handles three arrivals: a fresh visit (show Google + email options), an email link
 * (?t=…, finished with a POST so mail scanners can't use it up) and the return from Google (?done=1).
 */
const ERRORS: Record<string, string> = {
  google: 'Google sign-in didn’t finish. Please try again.',
  'google-off': 'Google sign-in isn’t available yet. Use your email instead.',
  expired: 'That sign-in link has expired or was already used. Send yourself a new one below.',
  email: 'That email doesn’t look right.',
  verification: 'We couldn’t confirm you’re human. Please try the check again.',
  'slow-down': 'That’s a few links in a short time. Please wait a little and try again.',
  send: 'We couldn’t send the email just now. Please try again in a minute.',
  'not-configured': 'Email sign-in isn’t switched on yet.',
};

const safeNext = (n: string | null) => (n && /^\/(?![/\\])/.test(n) ? n : '/saved');

export default function SignIn({ siteKey }: { siteKey: string }) {
  const [me, setMe] = useState<Me | null>(null);
  const [stage, setStage] = useState<'loading' | 'form' | 'sent' | 'finishing'>('loading');
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [newsletter, setNewsletter] = useState(false);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const widget = useRef<HTMLDivElement>(null);
  const next = useRef('/saved');

  const finish = async () => {
    setStage('finishing');
    await getMe(true);
    await mergeLocalSaves();
    location.replace(next.current);
  };

  useEffect(() => {
    const p = new URLSearchParams(location.search);
    next.current = safeNext(p.get('next'));
    if (p.get('error')) setError(ERRORS[p.get('error')!] ?? ERRORS.google);
    const t = p.get('t');
    if (t) {
      setStage('finishing');
      history.replaceState(null, '', `/signin/?next=${encodeURIComponent(next.current)}`);
      verifyLink(t).then((r) => (r.ok ? finish() : (setError(ERRORS.expired), getMe(true).then((m) => { setMe(m); setStage('form'); }))));
      return;
    }
    if (p.get('done')) { finish(); return; }
    getMe(true).then((m) => { setMe(m); setStage('form'); });
  }, []);

  // Turnstile, rendered explicitly once the email form is on screen.
  useEffect(() => {
    if (stage !== 'form' || !me?.configured.email || !widget.current || widget.current.childElementCount) return;
    const draw = () => (window as any).turnstile?.render(widget.current, { sitekey: siteKey, theme: 'auto', callback: setToken, 'expired-callback': () => setToken('') });
    if ((window as any).turnstile) { draw(); return; }
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = draw;
    document.head.appendChild(s);
  }, [stage, me, siteKey]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!token) { setError('Please complete the quick check first.'); return; }
    setBusy(true);
    const r = await requestLink({ email, next: next.current, newsletter: String(newsletter), 'cf-turnstile-response': token });
    setBusy(false);
    if (r.ok) { setStage('sent'); (window as any).upstreamTrack?.('signin_link', {}); return; }
    setError(ERRORS[r.data.error as string] ?? ERRORS.send);
    setToken('');
    (window as any).turnstile?.reset?.();
  };

  if (stage === 'loading' || stage === 'finishing') return <p className="meta py-16" aria-live="polite">{stage === 'finishing' ? 'Signing you in…' : 'Loading…'}</p>;

  if (me?.user) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-lg">You’re signed in as <strong className="font-medium">{me.user.email}</strong>.</p>
        <p className="flex gap-6"><a href="/saved/" className="link">Saved roles →</a><a href="/account/" className="link">Account →</a></p>
      </div>
    );
  }

  if (!me || (!me.configured.email && !me.configured.google)) {
    return <p className="text-muted">Accounts are being switched on. Until then, saved roles stay on this device.</p>;
  }

  if (stage === 'sent') {
    return (
      <div className="flex flex-col gap-4" aria-live="polite">
        <h2 className="text-[length:var(--t-h2)]">Check your inbox</h2>
        <p className="max-w-md text-muted">We sent a sign-in link to <strong className="font-medium text-ink">{email}</strong>. It works once and expires in 20 minutes. Nothing there? Check spam, or <button type="button" className="link" onClick={() => { setStage('form'); setToken(''); }}>send another</button>.</p>
      </div>
    );
  }

  const googleHref = `/api/auth/google?next=${encodeURIComponent(next.current)}${newsletter ? '&newsletter=1' : ''}`;
  return (
    <div className="flex max-w-md flex-col gap-8">
      {error && <p role="alert" className="rounded-[var(--radius)] border border-accent/50 px-4 py-3 text-sm text-accent">{error}</p>}

      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" checked={newsletter} onChange={(e) => setNewsletter(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-accent)]" />
        <span className="text-muted">Email me a weekly pick of new roles that match my preferences. Unsubscribe anytime, in one click.</span>
      </label>

      {me.configured.google && (
        <a href={googleHref} className="inline-flex h-14 items-center justify-center gap-3 rounded-full border border-hairline-strong px-6 text-sm transition-colors duration-200 hover:border-accent">
          <svg aria-hidden="true" viewBox="0 0 48 48" className="size-5"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.2-13.5-10l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>
          Continue with Google
        </a>
      )}

      {me.configured.google && me.configured.email && (
        <div className="flex items-center gap-4" aria-hidden="true"><span className="h-px flex-1 bg-hairline" /><span className="meta">or</span><span className="h-px flex-1 bg-hairline" /></div>
      )}

      {me.configured.email && (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <label className="block">
            <span className="meta mb-2 block">Email</span>
            <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com"
              className="h-12 w-full rounded-[var(--radius)] border border-hairline bg-surface px-4 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none" />
          </label>
          <div ref={widget} className="min-h-[65px]" />
          <button type="submit" disabled={busy} className="inline-flex h-12 items-center justify-center rounded-full bg-ink px-8 text-sm text-surface transition-opacity duration-200 hover:opacity-90 disabled:opacity-60">
            {busy ? 'Sending…' : 'Email me a sign-in link'}
          </button>
        </form>
      )}

      <p className="text-xs text-muted">No passwords. We use your email to keep your saved roles and, only if you tick the box, to send the weekly pick. See our <a href="/privacy/" className="link">privacy notice</a>.</p>
    </div>
  );
}
