'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, MailX, MailCheck, AlertTriangle } from 'lucide-react';
import { InlineLoader, Spinner } from '@/components/ui/Loaders';

type State =
  | { kind: 'loading' }
  | { kind: 'invalid' }
  | { kind: 'ready'; suppressed: boolean; reason?: string | null }
  | { kind: 'done'; suppressed: boolean; message: string };

function maskEmail(e: string) {
  const [user, domain] = e.split('@');
  if (!domain) return e;
  return `${user.slice(0, 2)}${'•'.repeat(Math.max(1, user.length - 2))}@${domain}`;
}

function UnsubscribeInner() {
  const params = useSearchParams();
  const e = params.get('e') || '';
  const t = params.get('t') || '';
  const r = params.get('r') || '';
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!e || !t) { setState({ kind: 'invalid' }); return; }
    fetch(`/api/email/unsubscribe?e=${encodeURIComponent(e)}&t=${encodeURIComponent(t)}`)
      .then(res => res.json().then(d => ({ ok: res.ok, d })))
      .then(({ ok, d }) => setState(ok && d.valid ? { kind: 'ready', suppressed: d.suppressed, reason: d.reason } : { kind: 'invalid' }))
      .catch(() => setState({ kind: 'invalid' }));
  }, [e, t]);

  async function act(action: 'unsubscribe' | 'resubscribe') {
    setBusy(true);
    try {
      const res = await fetch('/api/email/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ e, t, r: r || undefined, action }),
      });
      const d = await res.json();
      if (!res.ok) setState({ kind: 'invalid' });
      else setState({ kind: 'done', suppressed: d.suppressed, message: d.message });
    } catch {
      setState({ kind: 'invalid' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F2F4F5] flex flex-col items-center px-4 py-10 sm:py-16">
      <div className="w-full max-w-md">
        <div className="rounded-t-2xl bg-[#102638] px-7 py-5 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo-192.png" alt="Al Khadim" width={40} height={40} className="rounded-full" />
          <div>
            <p className="text-white font-bold tracking-wide">Al Khadim LLC</p>
            <p className="text-[10px] uppercase tracking-[0.15em] text-[#C3A16A]">Email preferences</p>
          </div>
        </div>
        <div className="h-[3px] bg-gradient-to-r from-[#8A6D42] via-[#C3A16A] to-[#8A6D42]" />
        <div className="bg-white rounded-b-2xl shadow-sm border border-t-0 border-gray-200 px-7 py-8">
          {state.kind === 'loading' && (
            <InlineLoader label="Checking your link…" className="py-6" />
          )}

          {state.kind === 'invalid' && (
            <div className="text-center">
              <AlertTriangle size={36} className="mx-auto text-amber-500 mb-3" />
              <h1 className="text-lg font-bold text-[#102638] mb-1.5">This link isn&apos;t valid</h1>
              <p className="text-sm text-gray-500">The unsubscribe link is incomplete or has been changed. Please use the link from the most recent email, or contact us at <a className="text-[#102638] underline" href="mailto:info@alkhadim.ae">info@alkhadim.ae</a>.</p>
            </div>
          )}

          {state.kind === 'ready' && !state.suppressed && (
            <div className="text-center">
              <MailX size={36} className="mx-auto text-[#102638] mb-3" />
              <h1 className="text-lg font-bold text-[#102638] mb-1.5">Unsubscribe from marketing emails?</h1>
              <p className="text-sm text-gray-500 mb-6">
                <span className="font-semibold text-gray-700">{maskEmail(e)}</span> will stop receiving newsletters and announcements from Al Khadim.
                You&apos;ll still get emails about your account, applications, interviews and invoices.
              </p>
              <button onClick={() => act('unsubscribe')} disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#102638] hover:bg-[#1B3A52] text-white text-sm font-semibold py-3 disabled:opacity-60">
                {busy ? <><Spinner size={14} onDark /> Please wait…</> : 'Yes, unsubscribe me'}
              </button>
              <Link href="/" className="block mt-3 text-xs text-gray-400 hover:text-gray-600">No, keep me subscribed</Link>
            </div>
          )}

          {state.kind === 'ready' && state.suppressed && (
            <div className="text-center">
              <CheckCircle2 size={36} className="mx-auto text-emerald-600 mb-3" />
              <h1 className="text-lg font-bold text-[#102638] mb-1.5">You&apos;re already unsubscribed</h1>
              <p className="text-sm text-gray-500 mb-6"><span className="font-semibold text-gray-700">{maskEmail(e)}</span> doesn&apos;t receive our marketing emails.</p>
              {state.reason === 'UNSUBSCRIBED' && (
                <button onClick={() => act('resubscribe')} disabled={busy}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#C3A16A] text-[#8A6D42] hover:bg-amber-50 text-sm font-semibold py-3 disabled:opacity-60">
                  {busy ? <><Spinner size={14} /> Please wait…</> : 'Subscribe me again'}
                </button>
              )}
            </div>
          )}

          {state.kind === 'done' && (
            <div className="text-center">
              {state.suppressed
                ? <CheckCircle2 size={36} className="mx-auto text-emerald-600 mb-3" />
                : <MailCheck size={36} className="mx-auto text-emerald-600 mb-3" />}
              <h1 className="text-lg font-bold text-[#102638] mb-1.5">{state.suppressed ? 'You have been unsubscribed' : 'Welcome back'}</h1>
              <p className="text-sm text-gray-500 mb-6">{state.message}</p>
              {state.suppressed ? (
                <button onClick={() => act('resubscribe')} disabled={busy} className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8A6D42] hover:underline disabled:opacity-60">
                  {busy && <Spinner size={12} />} Unsubscribed by mistake? Subscribe again
                </button>
              ) : (
                <Link href="/" className="inline-block rounded-xl bg-[#102638] text-white text-sm font-semibold px-5 py-2.5">Visit alkhadim.ae</Link>
              )}
            </div>
          )}
        </div>
        <p className="text-center text-[11px] text-gray-400 mt-5">Al Khadim LLC · Sharjah Media City, Sharjah, United Arab Emirates</p>
      </div>
    </div>
  );
}

export default function UnsubscribePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F2F4F5] grid place-items-center"><Spinner size={22} /></div>}>
      <UnsubscribeInner />
    </Suspense>
  );
}
