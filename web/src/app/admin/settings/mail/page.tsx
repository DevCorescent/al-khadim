'use client';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Check, Copy, ExternalLink, Eye, EyeOff, Info, Lock, Mail, Plug, Save, ShieldCheck, Users } from 'lucide-react';
import api from '@/lib/api';
import { mailApi } from '@/lib/mail/api';
import type { MailSettings } from '@/lib/mail/types';
import { LoadingOverlay, Spinner } from '@/components/ui/Loaders';
import ProviderLogo from '@/components/mail/connect/ProviderLogo';
import { openMailWindow } from '@/lib/mail/openWindow';

const INPUT = 'input py-2';
const fallbackUri = (p: string) => (typeof window !== 'undefined' ? `${window.location.origin}/api/mail/oauth/${p}/callback` : '');

const GUIDES = {
  google: {
    title: 'Google Workspace / Gmail',
    console: 'https://console.cloud.google.com/apis/credentials',
    steps: [
      'Open Google Cloud Console and create (or pick) a project for Al Khadim.',
      'APIs & Services → Library: enable the **Gmail API**.',
      'OAuth consent screen: choose **Internal** (Workspace) or External, add your support email, and add the scope **https://mail.google.com/**.',
      'Credentials → Create credentials → **OAuth client ID** → type **Web application**.',
      'Under **Authorised redirect URIs**, paste the redirect URI shown below.',
      'Copy the **Client ID** and **Client secret** into the fields here and save.',
    ],
  },
  microsoft: {
    title: 'Microsoft 365 / Outlook',
    console: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
    steps: [
      'Open Microsoft Entra admin centre → **App registrations** → **New registration**.',
      'Supported account types: your organisation only (single tenant) or any organisation (multitenant).',
      'Redirect URI: platform **Web**, paste the redirect URI shown below.',
      'API permissions → Add → **APIs my organisation uses** → *Office 365 Exchange Online*: add **IMAP.AccessAsUser.All** and **SMTP.Send** (delegated), plus **offline_access**, **openid**, **email**. Grant admin consent.',
      'Certificates & secrets → **New client secret**. Copy the secret **Value** (not the ID).',
      'Copy the **Application (client) ID** and, for single-tenant apps, the **Directory (tenant) ID** into the fields here.',
      'Exchange admins: make sure **Authenticated SMTP** and **IMAP** are enabled for the mailboxes.',
    ],
  },
};

function md(s: string) {
  return s.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).map((p, i) =>
    p.startsWith('**') ? <strong key={i} className="font-semibold text-gray-800">{p.slice(2, -2)}</strong>
      : p.startsWith('*') ? <em key={i}>{p.slice(1, -1)}</em> : p);
}

export default function MailIntegrationsPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['mail-settings'], queryFn: mailApi.getSettings });
  const usage = useQuery({
    queryKey: ['mail-admin-usage'],
    queryFn: () => api.get('/mail/admin/usage').then((r) => (Array.isArray(r.data) ? r.data : []) as { userId: string; name?: string; email?: string; accounts: number; providers: Record<string, number>; errors: number }[]),
    retry: false,
  });

  const [form, setForm] = useState({ googleId: '', googleSecret: '', msId: '', msSecret: '', tenant: 'common', syncIntervalSec: 90, initialSyncDays: 30, maxAttachmentMb: 25 });
  useEffect(() => {
    if (!data) return;
    setForm((f) => ({
      ...f, googleId: data.google?.clientId || '', msId: data.microsoft?.clientId || '', tenant: data.microsoft?.tenant || 'common',
      syncIntervalSec: data.syncIntervalSec ?? 90, initialSyncDays: data.initialSyncDays ?? 30, maxAttachmentMb: data.maxAttachmentMb ?? 25,
      googleSecret: '', msSecret: '',
    }));
  }, [data]);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.type === 'number' ? Number(e.target.value) : e.target.value }));

  const save = useMutation({
    mutationFn: () => mailApi.putSettings({
      google: { clientId: form.googleId.trim(), ...(form.googleSecret ? { clientSecret: form.googleSecret.trim() } : {}) },
      microsoft: { clientId: form.msId.trim(), tenant: form.tenant.trim() || 'common', ...(form.msSecret ? { clientSecret: form.msSecret.trim() } : {}) },
      syncIntervalSec: form.syncIntervalSec, initialSyncDays: form.initialSyncDays, maxAttachmentMb: form.maxAttachmentMb,
    }),
    onSuccess: (d: MailSettings) => { qc.setQueryData(['mail-settings'], d); qc.invalidateQueries({ queryKey: ['mail', 'providers'] }); toast.success('Mail settings saved'); },
    onError: (e: any) => toast.error(e?.response?.data?.error || 'Could not save'),
  });

  const uris = { google: data?.redirectUris?.google || fallbackUri('google'), microsoft: data?.redirectUris?.microsoft || fallbackUri('microsoft') };

  return (
    <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="w-full space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2.5 mr-auto">
          <div className="w-9 h-9 rounded-xl bg-primary-100 text-primary-600 flex items-center justify-center"><Plug size={18} /></div>
          <div>
            <h1 className="text-lg font-bold text-gray-900">Mail integrations</h1>
            <p className="text-xs text-gray-400">Let staff connect Google and Microsoft mailboxes with one-click sign-in, and tune syncing.</p>
          </div>
        </div>
        <button type="button" onClick={() => openMailWindow()} className="btn-outline text-sm py-2 px-4 flex items-center gap-2"><Mail size={14} /> Open Mail</button>
        <button type="submit" disabled={save.isPending || isLoading} data-tour="mail-settings-save"
          className="btn-primary text-sm py-2 px-5 flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed">
          {save.isPending ? <Spinner size={14} onDark /> : <Save size={14} />}{save.isPending ? 'Saving…' : 'Save settings'}
        </button>
      </div>

      <LoadingOverlay show={isLoading} label="Loading settings…">
        <div className="grid xl:grid-cols-3 gap-4 items-start">
          <div className="xl:col-span-2 space-y-4 min-w-0">
            <ProviderCard pkey="google" guide={GUIDES.google} uri={uris.google} configured={!!(data?.google?.clientId && data?.google?.clientSecretSet)}>
              <div className="grid md:grid-cols-2 gap-4">
                <Labeled label="Client ID"><input className={INPUT} value={form.googleId} onChange={set('googleId')} placeholder="1234-abc.apps.googleusercontent.com" autoComplete="off" /></Labeled>
                <SecretField label="Client secret" isSet={!!data?.google?.clientSecretSet} value={form.googleSecret} onChange={set('googleSecret')} placeholder="GOCSPX-…" />
              </div>
            </ProviderCard>
            <ProviderCard pkey="microsoft" guide={GUIDES.microsoft} uri={uris.microsoft} configured={!!(data?.microsoft?.clientId && data?.microsoft?.clientSecretSet)}>
              <div className="grid md:grid-cols-2 gap-4">
                <Labeled label="Application (client) ID"><input className={INPUT} value={form.msId} onChange={set('msId')} placeholder="00000000-0000-0000-0000-000000000000" autoComplete="off" /></Labeled>
                <SecretField label="Client secret value" isSet={!!data?.microsoft?.clientSecretSet} value={form.msSecret} onChange={set('msSecret')} placeholder="Secret value" />
                <Labeled label="Tenant" hint="“common” for any organisation, “organizations”, or your directory (tenant) ID.">
                  <input className={INPUT} value={form.tenant} onChange={set('tenant')} placeholder="common" autoComplete="off" />
                </Labeled>
              </div>
            </ProviderCard>
          </div>

          <div className="space-y-4 min-w-0">
            <section className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
              <h2 className="text-sm font-bold text-gray-900">Sync</h2>
              <Labeled label="Check for new mail every" hint="Seconds between syncs for each account (30–3600).">
                <select className={INPUT} value={form.syncIntervalSec} onChange={set('syncIntervalSec')}>
                  {[30, 60, 90, 120, 300, 600, 900, 1800, 3600].map((s) => <option key={s} value={s}>{s < 60 ? `${s} seconds` : s === 60 ? '1 minute' : s < 3600 ? `${s / 60} minutes` : '1 hour'}</option>)}
                </select>
              </Labeled>
              <Labeled label="Initial sync" hint="How far back to fetch when an account is connected (max 2,000 messages).">
                <select className={INPUT} value={form.initialSyncDays} onChange={set('initialSyncDays')}>
                  {[7, 14, 30, 60, 90, 180, 365].map((d) => <option key={d} value={d}>Last {d} days</option>)}
                </select>
              </Labeled>
              <Labeled label="Max attachment size (MB)">
                <input type="number" min={1} max={35} className={INPUT} value={form.maxAttachmentMb} onChange={set('maxAttachmentMb')} />
              </Labeled>
            </section>

            <section className="bg-white rounded-2xl border border-gray-200 p-5">
              <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2"><Lock size={14} className="text-gray-400" /> Privacy</h2>
              <p className="text-xs text-gray-500 mt-2 leading-relaxed">Mailboxes are private to the person who connected them. Admins only see how many accounts each user has, never their messages. Secrets are stored encrypted.</p>
            </section>

            <section className="bg-white rounded-2xl border border-gray-200 p-5">
              <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2"><Users size={14} className="text-gray-400" /> Connected mailboxes</h2>
              {usage.isLoading ? <div className="py-4"><Spinner size={16} /></div> : !usage.data?.length ? (
                <p className="text-xs text-gray-400 mt-2">No one has connected a mailbox yet.</p>
              ) : (
                <ul className="mt-3 divide-y divide-gray-100">
                  {usage.data.map((u) => (
                    <li key={u.userId} className="py-2 flex items-center gap-2 text-xs">
                      <span className="min-w-0 flex-1"><span className="block font-semibold text-gray-800 truncate">{u.name || u.email}</span>
                        <span className="block text-gray-400 truncate">{Object.entries(u.providers).map(([p, n]) => `${p} ×${n}`).join(', ')}</span></span>
                      <span className="font-bold text-gray-700">{u.accounts}</span>
                      {u.errors > 0 && <span className="text-amber-600 font-semibold">{u.errors} need attention</span>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      </LoadingOverlay>
    </form>
  );
}

function ProviderCard({ pkey, guide, uri, configured, children }: { pkey: string; guide: { title: string; console: string; steps: string[] }; uri: string; configured: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(!configured);
  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 space-y-4 min-w-0" data-tour={`mail-settings-${pkey}`}>
      <div className="flex items-center gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#F7F5F0] border border-gray-100 flex items-center justify-center"><ProviderLogo providerKey={pkey} size={22} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-gray-900">{guide.title}</h2>
          <p className="text-xs text-gray-400">“Sign in with {pkey === 'google' ? 'Google' : 'Microsoft'}” in the connect wizard</p>
        </div>
        <span className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${configured ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
          {configured ? <ShieldCheck size={12} /> : <Info size={12} />}{configured ? 'Configured' : 'Not set up'}
        </span>
      </div>

      <CopyField label="Redirect URI" value={uri} />
      {children}

      <div className="rounded-xl bg-[#F7F5F0] border border-gray-100">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full flex items-center gap-2 px-4 h-10 text-xs font-semibold text-gray-700">
          <Info size={13} className="text-[#C3A16A]" /> Step-by-step setup guide
          <span className="ml-auto text-gray-400">{open ? 'Hide' : 'Show'}</span>
        </button>
        {open && (
          <div className="px-4 pb-4">
            <ol className="space-y-2">
              {guide.steps.map((s, i) => (
                <li key={i} className="flex gap-2.5 text-xs text-gray-600 leading-relaxed">
                  <span className="w-5 h-5 rounded-full bg-primary-400 text-white text-[10.5px] font-bold flex items-center justify-center shrink-0">{i + 1}</span>
                  <span>{md(s)}</span>
                </li>
              ))}
            </ol>
            <a href={guide.console} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-primary-400 hover:underline">
              Open {pkey === 'google' ? 'Google Cloud Console' : 'Microsoft Entra'} <ExternalLink size={11} />
            </a>
          </div>
        )}
      </div>
    </section>
  );
}

function Labeled({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-gray-400 mt-1">{hint}</span>}
    </label>
  );
}

function SecretField({ label, isSet, value, onChange, placeholder }: { label: string; isSet: boolean; value: string; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void; placeholder: string }) {
  const [show, setShow] = useState(false);
  return (
    <Labeled label={label} hint={isSet ? 'A secret is saved. Leave blank to keep it.' : undefined}>
      <div className="relative">
        <input type={show ? 'text' : 'password'} className={INPUT + ' pr-10'} value={value} onChange={onChange} placeholder={isSet ? '•••••••• (saved)' : placeholder} autoComplete="new-password" />
        <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide' : 'Show'} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700">
          {show ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
      </div>
    </Labeled>
  );
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <span className="label">{label}</span>
      <div className="flex items-center gap-2">
        <code className="flex-1 min-w-0 truncate rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-mono text-gray-700" title={value}>{value}</code>
        <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { toast.error('Copy failed'); } }}
          className="shrink-0 h-9 px-3 rounded-xl border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50 flex items-center gap-1.5" aria-label={`Copy ${label}`}>
          {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}{copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}
