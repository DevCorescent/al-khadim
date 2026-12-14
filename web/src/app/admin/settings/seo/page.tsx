'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  AlertCircle, AlertTriangle, BadgeCheck, Building2, CheckCircle2, ExternalLink, FileSearch, Globe, Info,
  Loader2, Plus, RefreshCw, Save, Search, ShieldCheck, Trash2, X,
} from 'lucide-react';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import { Skeleton, StatSkeleton } from '@/components/ui/Loaders';
import { ImageInput } from '@/components/admin/site-builder/fields';
import { DEFAULT_SEO_SETTINGS, lengthTone, type SeoSettings } from '@/lib/seo/settings';

type Tab = 'general' | 'business' | 'social' | 'tracking' | 'audit';
const TABS: { key: Tab; label: string; icon: typeof Globe }[] = [
  { key: 'general', label: 'Search defaults', icon: Search },
  { key: 'business', label: 'Business listing', icon: Building2 },
  { key: 'social', label: 'Social & verification', icon: BadgeCheck },
  { key: 'tracking', label: 'Tracking & privacy', icon: ShieldCheck },
  { key: 'audit', label: 'SEO audit', icon: FileSearch },
];
const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

interface AuditItem { kind: string; id: string; label: string; url: string; editUrl: string | null; title: string; description: string; noindex: boolean; score: number; issues: { severity: 'error' | 'warning' | 'info'; code: string; message: string }[] }
interface Audit { score: number; grade: string; generatedAt: string; counts: Record<'error' | 'warning' | 'info', number>; totals: { items: number; pages: number; services: number; jobs: number }; items: AuditItem[] }

const inputCls = 'w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/15 focus:border-primary-300 disabled:bg-gray-50 disabled:text-gray-500';

export default function SeoSettingsPage() {
  const can = useCan();
  const canEdit = can('settings', 'edit');
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('general');
  const [form, setForm] = useState<SeoSettings | null>(null);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab') as Tab | null;
    if (t && TABS.some(x => x.key === t)) setTab(t);
  }, []);

  const { data, isLoading, isError } = useQuery<{ settings: SeoSettings; effective: SeoSettings; origin: string; envOrigin: string }>({
    queryKey: ['seo-settings'],
    queryFn: () => api.get('/seo/settings').then(r => r.data),
  });
  useEffect(() => { if (data && !form) setForm(data.settings); }, [data, form]);

  const dirty = useMemo(() => !!form && !!data && JSON.stringify(form) !== JSON.stringify(data.settings), [form, data]);

  const save = useMutation({
    mutationFn: (v: SeoSettings) => api.put('/seo/settings', v).then(r => r.data),
    onSuccess: (res) => {
      qc.setQueryData(['seo-settings'], (old: any) => ({ ...old, settings: res.settings, effective: res.effective }));
      setForm(res.settings);
      qc.invalidateQueries({ queryKey: ['seo-audit'] });
      try { sessionStorage.removeItem('ak-tracking-config'); } catch { /* ignore */ }
      toast.success('SEO settings saved');
    },
    onError: (e: any) => toast.error(e?.response?.data?.error || 'Could not save the settings'),
  });

  const set = <K extends keyof SeoSettings>(k: K, v: SeoSettings[K]) => setForm(f => (f ? { ...f, [k]: v } : f));
  const setB = (patch: Partial<SeoSettings['business']>) => setForm(f => (f ? { ...f, business: { ...f.business, ...patch } } : f));

  return (
    <div className="space-y-5 pb-24 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8A6D42]">Website</p>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">SEO</h1>
          <p className="text-sm text-gray-500">How the site appears in Google, social shares and maps — plus verification, tracking tags and an audit of every public page.</p>
        </div>
        {data?.origin && (
          <div className="flex gap-2 flex-wrap">
            <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50"><ExternalLink size={13} /> sitemap.xml</a>
            <a href="/robots.txt" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50"><ExternalLink size={13} /> robots.txt</a>
          </div>
        )}
      </div>

      <div data-tour="seo-tabs" className="flex gap-1.5 overflow-x-auto scrollbar-hide -mx-1 px-1">
        {TABS.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)} data-tour={`seo-tab-${t.key}`}
            className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border transition-colors ${tab === t.key ? 'bg-primary-400 text-white border-primary-400' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}>
            <t.icon size={13} /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'audit' ? <AuditPanel /> : isLoading || !form ? (
        isError ? <p className="text-sm text-rose-600">Could not load the SEO settings.</p> : <FormSkeleton />
      ) : (
        <fieldset disabled={!canEdit} className="space-y-5 min-w-0">
          {!canEdit && <p className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-800">You can view these settings; editing needs the <b>Settings → edit</b> permission.</p>}

          {tab === 'general' && (
            <>
              <Section title="Site address" data-tour="seo-site-url" text="Used for canonical URLs, the sitemap, structured data and share links.">
                <Field label="Live site URL" hint={`Leave empty to use the server setting${data?.envOrigin ? ` (${data.envOrigin})` : ''}. Example: https://www.alkhadim.ae`}>
                  <input className={inputCls} value={form.siteUrl} placeholder={data?.envOrigin || 'https://www.alkhadim.ae'} onChange={e => set('siteUrl', e.target.value.trim())} />
                </Field>
                {/localhost/.test(data?.origin || '') && (
                  <p className="text-xs text-amber-700 flex items-center gap-1.5"><AlertTriangle size={13} /> The site currently resolves to {data?.origin}. Set the live domain before launch.</p>
                )}
              </Section>
              <Section title="Search defaults" data-tour="seo-defaults" text="Used where a page has no SEO text of its own. Page builder pages and the homepage have their own SEO panels.">
                <SnippetPreview origin={data?.origin || ''} title={form.defaultTitle} description={form.defaultDescription} />
                <div className="grid sm:grid-cols-2 gap-4">
                  <Field label="Site name"><input className={inputCls} value={form.siteName} onChange={e => set('siteName', e.target.value)} /></Field>
                  <Field label="Title suffix" hint={`Page titles read “Page | ${form.titleSuffix || '…'}”. Empty = no suffix.`}><input className={inputCls} value={form.titleSuffix} onChange={e => set('titleSuffix', e.target.value)} /></Field>
                </div>
                <Field label="Default title" counter={<Counter value={form.defaultTitle} kind="title" />}><input className={inputCls} value={form.defaultTitle} onChange={e => set('defaultTitle', e.target.value)} /></Field>
                <Field label="Default description" counter={<Counter value={form.defaultDescription} kind="description" />}>
                  <textarea rows={3} className={`${inputCls} resize-y`} value={form.defaultDescription} onChange={e => set('defaultDescription', e.target.value)} />
                </Field>
                <Field label="Keywords" hint="Comma-separated. Google ignores keywords, but other engines and the audit use them."><input className={inputCls} value={form.keywords} onChange={e => set('keywords', e.target.value)} /></Field>
                <div className="max-w-md">
                  <ImageInput field={{ key: 'defaultOgImage', type: 'image', label: 'Default share image', hint: '1200×630. When empty, a brand card with the page title is generated automatically.' }} value={form.defaultOgImage} onChange={v => set('defaultOgImage', v)} />
                </div>
                <Toggle checked={form.indexCandidateProfiles} onChange={v => set('indexCandidateProfiles', v)}
                  label="Let search engines index public candidate profiles" hint="Off by default — profiles describe private individuals. When off they are noindex and left out of the sitemap." />
              </Section>
            </>
          )}

          {tab === 'business' && (
            <Section title="Local business listing" data-tour="seo-business" text="Published as Organization / LocalBusiness structured data, so Google can show your address, phone and hours. Empty phone, email and address fall back to the website footer.">
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Legal name"><input className={inputCls} value={form.business.legalName} onChange={e => setB({ legalName: e.target.value })} /></Field>
                <Field label="Business type">
                  <select className={inputCls} value={form.business.type} onChange={e => setB({ type: e.target.value as any })}>
                    <option value="EmploymentAgency">Employment agency</option>
                    <option value="ProfessionalService">Professional service</option>
                    <option value="LocalBusiness">Local business</option>
                  </select>
                </Field>
                <Field label="Phone" hint={!form.business.phone && data?.effective.business.phone ? `Using footer: ${data.effective.business.phone}` : 'International format, e.g. +971 6 000 0000'}><input className={inputCls} value={form.business.phone} onChange={e => setB({ phone: e.target.value })} /></Field>
                <Field label="Email" hint={!form.business.email && data?.effective.business.email ? `Using footer: ${data.effective.business.email}` : undefined}><input className={inputCls} value={form.business.email} onChange={e => setB({ email: e.target.value })} /></Field>
                <Field label="Street address" className="sm:col-span-2"><input className={inputCls} value={form.business.streetAddress} placeholder="Office, building, street" onChange={e => setB({ streetAddress: e.target.value })} /></Field>
                <Field label="City"><input className={inputCls} value={form.business.locality} onChange={e => setB({ locality: e.target.value })} /></Field>
                <Field label="Emirate / region"><input className={inputCls} value={form.business.region} onChange={e => setB({ region: e.target.value })} /></Field>
                <Field label="P.O. Box / postal code"><input className={inputCls} value={form.business.postalCode} onChange={e => setB({ postalCode: e.target.value })} /></Field>
                <Field label="Country code" hint="ISO code, e.g. AE"><input className={inputCls} maxLength={2} value={form.business.country} onChange={e => setB({ country: e.target.value.toUpperCase() })} /></Field>
                <Field label="Latitude" hint="From Google Maps (right-click → coordinates)"><input className={inputCls} value={form.business.latitude} placeholder="25.3463" onChange={e => setB({ latitude: e.target.value.trim() })} /></Field>
                <Field label="Longitude"><input className={inputCls} value={form.business.longitude} placeholder="55.4209" onChange={e => setB({ longitude: e.target.value.trim() })} /></Field>
                <Field label="Founded"><input className={inputCls} value={form.business.foundingDate} onChange={e => setB({ foundingDate: e.target.value })} /></Field>
                <Field label="Areas served" hint="Comma-separated"><input className={inputCls} value={form.business.areaServed} onChange={e => setB({ areaServed: e.target.value })} /></Field>
              </div>
              <div className="max-w-md">
                <ImageInput field={{ key: 'logo', type: 'image', label: 'Logo for search results', hint: 'Square, at least 112×112 px' }} value={form.business.logo} onChange={v => setB({ logo: v })} />
              </div>
              <OpeningHoursEditor value={form.business.openingHours} onChange={v => setB({ openingHours: v })} />
            </Section>
          )}

          {tab === 'social' && (
            <>
              <Section title="Social profiles" data-tour="seo-social" text="Linked from structured data (sameAs) so search engines connect them to your brand. Empty = the footer's social links.">
                <ListEditor value={form.socialProfiles} onChange={v => set('socialProfiles', v)} placeholder="https://www.linkedin.com/company/…" />
                <Field label="X / Twitter handle" hint="For Twitter cards, e.g. @alkhadim"><input className={inputCls} value={form.twitterHandle} onChange={e => set('twitterHandle', e.target.value)} /></Field>
              </Section>
              <Section title="Search console verification" data-tour="seo-verification" text="Paste the code (or the whole <meta> tag) each tool gives you for the “HTML tag” method. It is added to every page.">
                <Field label="Google Search Console" hint="Search Console → Add property → URL prefix → HTML tag"><input className={`${inputCls} font-mono`} value={form.verification.google} onChange={e => set('verification', { ...form.verification, google: e.target.value })} /></Field>
                <Field label="Bing Webmaster Tools" hint="msvalidate.01 code"><input className={`${inputCls} font-mono`} value={form.verification.bing} onChange={e => set('verification', { ...form.verification, bing: e.target.value })} /></Field>
                <Field label="Yandex (optional)"><input className={`${inputCls} font-mono`} value={form.verification.yandex} onChange={e => set('verification', { ...form.verification, yandex: e.target.value })} /></Field>
                <p className="text-xs text-gray-500">After verifying, submit <code className="px-1 rounded bg-gray-100">{(data?.origin || '')}/sitemap.xml</code> in each tool.</p>
              </Section>
            </>
          )}

          {tab === 'tracking' && (
            <>
              <Section title="Built-in analytics" data-tour="seo-analytics" text="First-party, cookie-free visit statistics shown in Website → Analytics. No consent banner is needed for these.">
                <Toggle checked={form.analytics.enabled} onChange={v => set('analytics', { enabled: v })} label="Record anonymous page views and conversions" />
                <Link href="/admin/analytics" className="inline-flex text-sm font-semibold text-primary-400 hover:underline">Open the analytics dashboard →</Link>
              </Section>
              <Section title="Marketing tags" data-tour="seo-tracking" text="Optional third-party tools. They load on the public site only — never in the admin or portals — and only after a visitor accepts cookies.">
                <div className="grid sm:grid-cols-3 gap-4">
                  <Field label="Google Analytics 4" hint="Measurement ID, G-XXXXXXX"><input className={`${inputCls} font-mono`} value={form.tracking.ga4Id} placeholder="G-…" onChange={e => set('tracking', { ...form.tracking, ga4Id: e.target.value.trim() })} /></Field>
                  <Field label="Google Tag Manager" hint="Container ID, GTM-XXXXXX"><input className={`${inputCls} font-mono`} value={form.tracking.gtmId} placeholder="GTM-…" onChange={e => set('tracking', { ...form.tracking, gtmId: e.target.value.trim() })} /></Field>
                  <Field label="Meta Pixel" hint="Numeric pixel ID"><input className={`${inputCls} font-mono`} value={form.tracking.metaPixelId} placeholder="1234567890" onChange={e => set('tracking', { ...form.tracking, metaPixelId: e.target.value.trim() })} /></Field>
                </div>
                <p className="text-xs text-gray-500">IDs in the wrong format are discarded when saving. If you use Tag Manager, add GA4 inside it instead of here to avoid counting twice.</p>
              </Section>
              <Section title="Cookie consent" data-tour="seo-consent" text="A small banner shown only when at least one marketing tag is set.">
                <Toggle checked={form.consent.enabled} onChange={v => set('consent', { ...form.consent, enabled: v })} label="Ask for consent before loading marketing tags" hint="Recommended. Turning this off loads the tags immediately for everyone." />
                <Field label="Banner text"><textarea rows={2} className={`${inputCls} resize-y`} value={form.consent.message} onChange={e => set('consent', { ...form.consent, message: e.target.value })} /></Field>
                <Field label="Privacy policy link (optional)"><input className={inputCls} value={form.consent.policyUrl} placeholder="/privacy-policy" onChange={e => set('consent', { ...form.consent, policyUrl: e.target.value })} /></Field>
              </Section>
            </>
          )}

          {canEdit && (
            <div className="fixed bottom-20 lg:bottom-6 right-4 lg:right-8 z-30 flex items-center gap-2" data-tour="seo-save">
              {dirty && <button type="button" onClick={() => setForm(data!.settings)} className="px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm font-semibold text-gray-600 shadow-sm hover:bg-gray-50">Discard</button>}
              <button type="button" disabled={!dirty || save.isPending} onClick={() => form && save.mutate(form)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary-400 text-white text-sm font-bold shadow-lg hover:bg-primary-500 disabled:opacity-50">
                {save.isPending ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} {dirty ? 'Save changes' : 'Saved'}
              </button>
            </div>
          )}
        </fieldset>
      )}
    </div>
  );
}

/* ─── Audit ──────────────────────────────────────────────────────────── */

const SEV = {
  error: { icon: AlertCircle, cls: 'text-rose-600', chip: 'bg-rose-50 text-rose-700 border-rose-200', label: 'Errors' },
  warning: { icon: AlertTriangle, cls: 'text-amber-600', chip: 'bg-amber-50 text-amber-700 border-amber-200', label: 'Warnings' },
  info: { icon: Info, cls: 'text-sky-600', chip: 'bg-sky-50 text-sky-700 border-sky-200', label: 'Suggestions' },
} as const;
const KIND_LABEL: Record<string, string> = { site: 'Settings', home: 'Homepage', static: 'Fixed page', page: 'Page', service: 'Service', job: 'Job' };

function AuditPanel() {
  const [filter, setFilter] = useState<'all' | 'error' | 'warning' | 'info'>('all');
  const [kind, setKind] = useState('all');
  const { data, isLoading, isFetching, refetch, isError } = useQuery<Audit>({
    queryKey: ['seo-audit'],
    queryFn: () => api.get('/seo/audit').then(r => r.data),
  });
  if (isLoading) return <div className="space-y-4" role="status" aria-label="Running audit"><StatSkeleton count={4} /><Skeleton className="h-64 w-full rounded-2xl" /></div>;
  if (isError || !data) return <p className="text-sm text-rose-600">The audit could not be run.</p>;

  const items = data.items.filter(i => (kind === 'all' || i.kind === kind) && (filter === 'all' || i.issues.some(x => x.severity === filter)));
  const tone = data.score >= 90 ? '#059669' : data.score >= 65 ? '#C3A16A' : '#E11D48';
  const kinds = ['all', ...Array.from(new Set(data.items.map(i => i.kind)))];

  return (
    <div className="space-y-5" data-tour="seo-audit">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-[auto_1fr_1fr_1fr]">
        <div data-tour="seo-audit-score" className="col-span-2 lg:col-span-1 rounded-2xl bg-primary-400 text-white p-4 flex items-center gap-4">
          <div className="relative w-20 h-20 shrink-0">
            <svg viewBox="0 0 36 36" className="w-20 h-20 -rotate-90"><circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="3" /><circle cx="18" cy="18" r="15.5" fill="none" stroke={tone} strokeWidth="3" strokeLinecap="round" strokeDasharray={`${(data.score / 100) * 97.4} 97.4`} /></svg>
            <span className="absolute inset-0 grid place-items-center text-xl font-bold tabular-nums">{data.score}</span>
          </div>
          <div className="min-w-0">
            <p className="text-xs text-white/60">SEO score</p>
            <p className="text-2xl font-bold">Grade {data.grade}</p>
            <p className="text-[11px] text-white/50">{plural(data.totals.pages, 'page')} · {plural(data.totals.services, 'service')} · {plural(data.totals.jobs, 'job')}</p>
          </div>
        </div>
        {(['error', 'warning', 'info'] as const).map(s => {
          const S = SEV[s];
          return (
            <button key={s} onClick={() => setFilter(filter === s ? 'all' : s)}
              className={`text-left rounded-2xl border p-4 flex items-center gap-3 transition-colors ${filter === s ? 'border-primary-400 ring-2 ring-primary-400/15 bg-white' : 'bg-white border-gray-200 hover:border-gray-300'}`}>
              <span className={`w-10 h-10 rounded-xl bg-[#F7F5F0] grid place-items-center shrink-0 ${S.cls}`}><S.icon size={18} /></span>
              <span><span className="block text-2xl font-bold tabular-nums text-gray-900">{data.counts[s]}</span><span className="block text-xs text-gray-500">{S.label}</span></span>
            </button>
          );
        })}
      </div>

      <div className="rounded-2xl border border-gray-200 bg-white p-3 flex flex-col sm:flex-row sm:items-center gap-2">
        <div className="flex gap-1.5 overflow-x-auto scrollbar-hide -mx-1 px-1 flex-1">
          {kinds.map(k => (
            <button key={k} onClick={() => setKind(k)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border ${kind === k ? 'bg-primary-400 text-white border-primary-400' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}>
              {k === 'all' ? 'Everything' : KIND_LABEL[k] || k}
            </button>
          ))}
        </div>
        <button onClick={() => refetch()} className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50">
          <RefreshCw size={13} className={isFetching ? 'animate-spin' : ''} /> Re-run audit
        </button>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-200 bg-white py-14 text-center">
          <CheckCircle2 size={28} className="text-emerald-500 mx-auto mb-2" />
          <p className="font-semibold text-gray-600">Nothing to fix here</p>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {items.map(it => (
            <li key={`${it.kind}-${it.id}`} className="rounded-2xl border border-gray-200 bg-white p-4 min-w-0">
              <div className="flex items-start gap-3">
                <span className={`w-11 h-11 rounded-xl grid place-items-center shrink-0 text-sm font-bold tabular-nums ${it.score >= 90 ? 'bg-emerald-50 text-emerald-700' : it.score >= 65 ? 'bg-amber-50 text-amber-700' : 'bg-rose-50 text-rose-700'}`}>{it.score}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="font-semibold text-gray-900 truncate max-w-full">{it.label}</p>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#8A6D42] bg-[#C3A16A]/15 px-1.5 rounded">{KIND_LABEL[it.kind] || it.kind}</span>
                    {it.noindex && <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 bg-gray-100 px-1.5 rounded">noindex</span>}
                  </div>
                  <p className="text-xs text-gray-500 truncate">{it.title || <i>no title</i>}</p>
                  <ul className="mt-2 space-y-1">
                    {it.issues.length === 0 && <li className="text-xs text-emerald-700 flex items-center gap-1.5"><CheckCircle2 size={13} /> All checks passed</li>}
                    {it.issues.map((x, i) => {
                      const S = SEV[x.severity];
                      return <li key={i} className="text-[13px] text-gray-700 flex items-start gap-1.5"><S.icon size={14} className={`${S.cls} shrink-0 mt-0.5`} /><span className="min-w-0 break-words">{x.message}</span></li>;
                    })}
                  </ul>
                </div>
                <div className="flex flex-col sm:flex-row gap-1.5 shrink-0">
                  {it.editUrl && <Link href={it.editUrl} className="px-3 py-1.5 rounded-lg bg-primary-400 text-white text-xs font-bold text-center hover:bg-primary-500">Fix</Link>}
                  <a href={it.url} target="_blank" rel="noreferrer" aria-label="Open page" className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 grid place-items-center"><ExternalLink size={13} /></a>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-gray-400">Audited {new Date(data.generatedAt).toLocaleString()}. Fixed pages (About, Careers …) have built-in SEO text and no editor link.</p>
    </div>
  );
}

/* ─── Small controls ─────────────────────────────────────────────────── */

function Section({ title, text, 'data-tour': tour, children }: { title: string; text?: string; 'data-tour'?: string; children: React.ReactNode }) {
  return (
    <section data-tour={tour} className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5 space-y-4 min-w-0">
      <div><h2 className="text-sm font-bold text-gray-900">{title}</h2>{text && <p className="text-xs text-gray-500 mt-0.5">{text}</p>}</div>
      {children}
    </section>
  );
}

function Field({ label, hint, counter, className = '', children }: { label: string; hint?: string; counter?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <label className={`block min-w-0 ${className}`}>
      <span className="flex items-center justify-between gap-2 text-xs font-semibold text-gray-700 mb-1.5">{label}{counter}</span>
      {children}
      {hint && <span className="block text-[11px] text-gray-400 mt-1">{hint}</span>}
    </label>
  );
}

function Counter({ value, kind }: { value: string; kind: 'title' | 'description' }) {
  const t = lengthTone(value.length, kind);
  const max = kind === 'title' ? 60 : 160;
  const cls = t === 'good' ? 'text-emerald-600' : t === 'empty' ? 'text-gray-400' : 'text-amber-600';
  const note = t === 'short' ? ' · short' : t === 'long' ? ' · too long' : '';
  return <span className={`text-[11px] font-semibold tabular-nums ${cls}`}>{value.length}/{max}{note}</span>;
}

function SnippetPreview({ origin, title, description }: { origin: string; title: string; description: string }) {
  return (
    <div className="rounded-xl border border-gray-200 p-4 bg-white max-w-2xl">
      <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-2">Google preview</p>
      <div className="flex items-center gap-2 mb-1">
        <span className="w-7 h-7 rounded-full bg-[#102638] text-[#C3A16A] text-[10px] font-bold grid place-items-center">AK</span>
        <span className="min-w-0"><span className="block text-[13px] text-gray-800 leading-tight">{DEFAULT_SEO_SETTINGS.siteName}</span><span className="block text-[12px] text-gray-500 truncate">{origin.replace(/^https?:\/\//, '') || 'alkhadim.ae'}</span></span>
      </div>
      <p className="text-[19px] leading-snug text-[#1a0dab] truncate">{title || 'Page title'}</p>
      <p className="text-[13px] text-gray-600 leading-snug line-clamp-2">{description || 'Add a description to control the text shown in search results.'}</p>
    </div>
  );
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer">
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={`relative mt-0.5 w-10 h-6 rounded-full shrink-0 transition-colors ${checked ? 'bg-primary-400' : 'bg-gray-200'}`}>
        <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-4' : ''}`} />
      </button>
      <span className="min-w-0"><span className="block text-sm font-semibold text-gray-800">{label}</span>{hint && <span className="block text-xs text-gray-500">{hint}</span>}</span>
    </label>
  );
}

function ListEditor({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [draft, setDraft] = useState('');
  const add = () => { const v = draft.trim(); if (/^https?:\/\//i.test(v) && !value.includes(v)) { onChange([...value, v]); setDraft(''); } else if (v) toast.error('Enter a full URL starting with https://'); };
  return (
    <div className="space-y-2">
      {value.map((u, i) => (
        <div key={u} className="flex items-center gap-2 min-w-0">
          <span className="flex-1 min-w-0 truncate text-sm text-gray-700 px-3 py-2 rounded-xl bg-[#F7F5F0]">{u}</span>
          <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="Remove" className="p-2 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50"><Trash2 size={14} /></button>
        </div>
      ))}
      <div className="flex gap-2">
        <input className={inputCls} value={draft} placeholder={placeholder} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
        <button type="button" onClick={add} className="shrink-0 inline-flex items-center gap-1 px-3 rounded-xl border border-gray-200 text-sm font-semibold text-gray-700 hover:bg-gray-50"><Plus size={14} /> Add</button>
      </div>
    </div>
  );
}

function OpeningHoursEditor({ value, onChange }: { value: SeoSettings['business']['openingHours']; onChange: (v: SeoSettings['business']['openingHours']) => void }) {
  const update = (i: number, patch: Partial<SeoSettings['business']['openingHours'][number]>) => onChange(value.map((h, j) => (j === i ? { ...h, ...patch } : h)));
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold text-gray-700">Opening hours <span className="font-normal text-gray-400">(Gulf time)</span></p>
      {value.map((h, i) => (
        <div key={i} className="rounded-xl border border-gray-200 p-3 flex flex-col md:flex-row md:items-center gap-3">
          <div className="flex flex-wrap gap-1">
            {DAYS.map(d => {
              const on = h.days.includes(d);
              return (
                <button key={d} type="button" onClick={() => update(i, { days: on ? h.days.filter(x => x !== d) : DAYS.filter(x => x === d || h.days.includes(x)) })}
                  className={`w-9 h-8 rounded-lg text-xs font-semibold border ${on ? 'bg-primary-400 text-white border-primary-400' : 'bg-white text-gray-500 border-gray-200'}`}>{d}</button>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <input type="time" value={h.opens} onChange={e => update(i, { opens: e.target.value })} className="px-2 py-1.5 border border-gray-200 rounded-lg text-sm" aria-label="Opens" />
            <span className="text-gray-400">–</span>
            <input type="time" value={h.closes} onChange={e => update(i, { closes: e.target.value })} className="px-2 py-1.5 border border-gray-200 rounded-lg text-sm" aria-label="Closes" />
            <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="Remove hours" className="p-2 rounded-lg text-gray-400 hover:text-rose-600"><X size={14} /></button>
          </div>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...value, { days: ['Sa'], opens: '09:00', closes: '13:00' }])} className="inline-flex items-center gap-1 text-sm font-semibold text-primary-400 hover:underline"><Plus size={14} /> Add hours</button>
    </div>
  );
}

function FormSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading settings">
      {[0, 1].map(i => (
        <div key={i} className="rounded-2xl border border-gray-200 bg-white p-5 space-y-3">
          <Skeleton className="h-4 w-40" /><Skeleton className="h-3 w-72 max-w-full" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" />
        </div>
      ))}
    </div>
  );
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
