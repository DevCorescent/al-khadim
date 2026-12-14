'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  Activity, ArrowDownRight, ArrowUpRight, BarChart3, CalendarRange, Database, Eye, Globe2, Laptop,
  Megaphone, MousePointerClick, RefreshCw, Repeat, Target, Timer, Users, Briefcase, Inbox, UserPlus, AlertTriangle,
} from 'lucide-react';
import api from '@/lib/api';
import { Skeleton, StatSkeleton } from '@/components/ui/Loaders';

/* ─── Types (mirror src/server/analytics/report.ts & business.ts) ──────── */

interface Kpis { visitors: number; pageviews: number; sessions: number; bounces: number; viewsPerVisit: number; bounceRate: number; conversions: number; conversionRate: number }
interface Row { key: string; label?: string; value: number; visitors?: number }
interface Overview {
  range: { from: string; to: string; days: number }; previous: { from: string; to: string };
  kpis: Kpis; previousKpis: Kpis;
  series: { day: string; pageviews: number; visitors: number; conversions: number }[];
  pages: Row[]; entryPages: Row[]; referrers: Row[]; campaigns: Row[]; devices: Row[]; browsers: Row[]; os: Row[]; countries: Row[]; events: Row[];
  funnel: { key: string; label: string; value: number }[];
  available: boolean;
}
interface Business {
  kpis: { enquiries: number; prevEnquiries: number; applications: number; prevApplications: number; registrations: number; prevRegistrations: number; convertedEnquiries: number; openJobs: number };
  series: { day: string; enquiries: number; applications: number; registrations: number }[];
  enquiriesByService: Row[]; enquiriesByStatus: Row[]; applicationsByJob: (Row & { status: string | null })[];
  applicationsByStatus: Row[]; registrationsBySource: Row[]; candidatesBySource: Row[];
}

const NAVY = '#102638';
const GOLD = '#C3A16A';
const TEAL = '#2F7D7A';

const EVENT_LABELS: Record<string, string> = {
  enquiry_submitted: 'Business enquiry', contact_submitted: 'Contact message', candidate_registered: 'Candidate registration',
  job_applied: 'Job application', careers_search: 'Careers search', form_submitted: 'Form submitted',
};

/* ─── Date range ─────────────────────────────────────────────────────── */

const dubaiToday = () => new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10);
const shift = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const PRESETS = [
  { key: '7d', label: '7 days', days: 7 },
  { key: '30d', label: '30 days', days: 30 },
  { key: '90d', label: '90 days', days: 90 },
  { key: '12m', label: '12 months', days: 365 },
] as const;

const fmt = (n: number) => n.toLocaleString('en-US');
const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function delta(cur: number, prev: number): number | null {
  if (!prev) return cur ? null : 0;
  return Math.round(((cur - prev) / prev) * 1000) / 10;
}

/* ─── Page ───────────────────────────────────────────────────────────── */

export default function AnalyticsPage() {
  const [tab, setTab] = useState<'website' | 'business'>('website');
  const [preset, setPreset] = useState<string>('30d');
  const [custom, setCustom] = useState({ from: shift(dubaiToday(), -29), to: dubaiToday() });

  const range = useMemo(() => {
    const p = PRESETS.find(x => x.key === preset);
    if (p) { const to = dubaiToday(); return { from: shift(to, -(p.days - 1)), to }; }
    return custom;
  }, [preset, custom]);

  const overview = useQuery<Overview>({
    queryKey: ['analytics-overview', range.from, range.to],
    queryFn: () => api.get('/analytics/overview', { params: range }).then(r => r.data),
    enabled: tab === 'website',
    retry: false,
  });
  const realtime = useQuery<{ available: boolean; active: number; pageviews: number; pages: Row[] }>({
    queryKey: ['analytics-realtime'],
    queryFn: () => api.get('/analytics/realtime').then(r => r.data),
    refetchInterval: 30_000,
    enabled: tab === 'website',
  });
  const business = useQuery<Business>({
    queryKey: ['analytics-business', range.from, range.to],
    queryFn: () => api.get('/analytics/business', { params: range }).then(r => r.data),
    enabled: tab === 'business',
  });
  const active = tab === 'website' ? overview : business;

  return (
    <div className="space-y-5 pb-10 min-w-0">
      {/* Title */}
      <div className="flex flex-col lg:flex-row lg:items-end gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8A6D42]">Website</p>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Analytics</h1>
          <p className="text-sm text-gray-500">Anonymous, cookie-free visit statistics for the public site, plus what those visits turned into.</p>
        </div>
        <div className="flex rounded-xl border border-gray-200 p-0.5 bg-gray-50 self-start lg:self-auto" data-tour="analytics-tabs">
          {([['website', 'Website traffic', Globe2], ['business', 'Business analytics', BarChart3]] as const).map(([k, label, Icon]) => (
            <button key={k} onClick={() => setTab(k)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-[10px] text-xs font-semibold transition-colors ${tab === k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>
      </div>

      {/* Range */}
      <div data-tour="analytics-range" className="rounded-2xl border border-gray-200 bg-white p-3 flex flex-col md:flex-row md:items-center gap-3">
        <div className="flex gap-1.5 overflow-x-auto scrollbar-hide -mx-1 px-1">
          {PRESETS.map(p => (
            <button key={p.key} onClick={() => setPreset(p.key)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${preset === p.key ? 'bg-primary-400 text-white border-primary-400' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}>
              {p.label}
            </button>
          ))}
          <button onClick={() => { setCustom(range); setPreset('custom'); }}
            className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${preset === 'custom' ? 'bg-primary-400 text-white border-primary-400' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}>
            <CalendarRange size={13} /> Custom
          </button>
        </div>
        {preset === 'custom' && (
          <div className="flex items-center gap-2 text-sm">
            <input type="date" value={custom.from} max={custom.to} onChange={e => e.target.value && setCustom(c => ({ ...c, from: e.target.value }))}
              className="min-w-0 flex-1 px-3 py-1.5 border border-gray-200 rounded-xl text-sm" aria-label="From" />
            <span className="text-gray-400">→</span>
            <input type="date" value={custom.to} min={custom.from} max={dubaiToday()} onChange={e => e.target.value && setCustom(c => ({ ...c, to: e.target.value }))}
              className="min-w-0 flex-1 px-3 py-1.5 border border-gray-200 rounded-xl text-sm" aria-label="To" />
          </div>
        )}
        <div className="md:ml-auto flex items-center gap-2 text-xs text-gray-500">
          <span>{fmtDay(range.from)} – {fmtDay(range.to)} · vs previous period</span>
          <button onClick={() => active.refetch()} aria-label="Refresh" className="p-2 rounded-xl border border-gray-200 text-gray-500 hover:bg-gray-50">
            <RefreshCw size={14} className={active.isFetching ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {tab === 'website'
        ? <WebsiteTab q={overview} realtime={realtime.data} />
        : <BusinessTab q={business} />}
    </div>
  );
}

/* ─── Website tab ────────────────────────────────────────────────────── */

function WebsiteTab({ q, realtime }: { q: UseQueryResult<Overview>; realtime?: { available: boolean; active: number; pageviews: number; pages: Row[] } }) {
  if (q.isLoading) return <WebsiteSkeleton />;
  if (q.isError || !q.data) {
    return <Notice icon={AlertTriangle} title="Analytics could not be loaded" text="Try again in a moment. If this persists, check that the latest database migration has been applied." />;
  }
  const d = q.data;
  const k = d.kpis, p = d.previousKpis;
  const noData = !d.available || (k.pageviews === 0 && p.pageviews === 0);

  return (
    <div className="space-y-5">
      {!d.available && (
        <Notice icon={Database} title="Analytics tables are not set up yet"
          text="Apply the 20261209120000_seo_analytics database migration (npm run db:deploy). Visits are recorded from then on." />
      )}

      <div data-tour="analytics-kpis" className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <Kpi icon={Users} label="Visitors" value={fmt(k.visitors)} d={delta(k.visitors, p.visitors)} primary />
        <Kpi icon={Eye} label="Page views" value={fmt(k.pageviews)} d={delta(k.pageviews, p.pageviews)} />
        <Kpi icon={Repeat} label="Views / visit" value={k.viewsPerVisit.toFixed(2)} d={delta(k.viewsPerVisit, p.viewsPerVisit)} />
        <Kpi icon={Timer} label="Single-page visits" value={`${k.bounceRate}%`} d={delta(k.bounceRate, p.bounceRate)} invert />
        <Kpi icon={Target} label="Conversions" value={fmt(k.conversions)} d={delta(k.conversions, p.conversions)} />
        <Kpi icon={MousePointerClick} label="Conversion rate" value={`${k.conversionRate}%`} d={delta(k.conversionRate, p.conversionRate)} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
        <Card title="Traffic" subtitle="Visitors, page views and conversions per day (Gulf time)" data-tour="analytics-chart">
          {noData ? <Empty text="No visits recorded in this period yet." /> : (
            <div className="h-64 sm:h-72 -ml-2">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={d.series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gPv" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={NAVY} stopOpacity={0.22} /><stop offset="100%" stopColor={NAVY} stopOpacity={0} /></linearGradient>
                    <linearGradient id="gVi" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={GOLD} stopOpacity={0.35} /><stop offset="100%" stopColor={GOLD} stopOpacity={0} /></linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EEF0F3" vertical={false} />
                  <XAxis dataKey="day" tickFormatter={fmtDay} tick={{ fontSize: 11, fill: '#9CA3AF' }} tickLine={false} axisLine={false} minTickGap={24} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#9CA3AF' }} tickLine={false} axisLine={false} width={36} />
                  <Tooltip labelFormatter={(l: any) => fmtDay(String(l))} contentStyle={{ borderRadius: 12, border: '1px solid #E5E7EB', fontSize: 12 }} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  <Area type="monotone" dataKey="pageviews" name="Page views" stroke={NAVY} strokeWidth={2} fill="url(#gPv)" />
                  <Area type="monotone" dataKey="visitors" name="Visitors" stroke={GOLD} strokeWidth={2} fill="url(#gVi)" />
                  <Area type="monotone" dataKey="conversions" name="Conversions" stroke={TEAL} strokeWidth={2} fill="transparent" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card title="Right now" subtitle="Active in the last 5 minutes" data-tour="analytics-realtime">
          <div className="flex items-center gap-3">
            <span className="relative flex w-3 h-3"><span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 animate-ping" /><span className="relative inline-flex w-3 h-3 rounded-full bg-emerald-500" /></span>
            <span className="text-3xl font-bold tabular-nums text-gray-900">{realtime?.active ?? 0}</span>
            <span className="text-sm text-gray-500">visitor{realtime?.active === 1 ? '' : 's'} · {realtime?.pageviews ?? 0} views</span>
          </div>
          <BarList rows={realtime?.pages || []} empty="Nobody on the site right now." className="mt-4" />
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Top pages" icon={Eye} data-tour="analytics-pages"><BarList rows={d.pages} link empty="No page views yet." showVisitors /></Card>
        <Card title="Entry pages" subtitle="Where visits start" icon={Activity}><BarList rows={d.entryPages} link empty="No visits yet." /></Card>
        <Card title="Referrers" icon={Globe2}><BarList rows={d.referrers} empty="No referrers yet." showVisitors /></Card>
        <Card title="Campaigns (UTM)" subtitle="source / medium / campaign" icon={Megaphone}><BarList rows={d.campaigns} empty="No tagged campaign traffic. Add ?utm_source=…&utm_campaign=… to links you share." /></Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Devices" icon={Laptop}><BarList rows={d.devices.map(r => ({ ...r, label: cap(r.key) }))} empty="—" /></Card>
        <Card title="Browsers"><BarList rows={d.browsers} empty="—" /></Card>
        <Card title="Countries" icon={Globe2}><BarList rows={d.countries.map(r => ({ ...r, label: countryName(r.key) }))} empty="Country is recorded when the site runs behind Cloudflare or Vercel." /></Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <Card title="Conversion funnel" subtitle="Visits that went on to each step" data-tour="analytics-funnel">
          <Funnel steps={d.funnel} />
        </Card>
        <Card title="Conversions & events" icon={Target}>
          <BarList rows={d.events.map(r => ({ ...r, label: EVENT_LABELS[r.key] || r.key }))} empty="No conversions recorded yet." />
        </Card>
      </div>

      <p className="text-[11px] text-gray-400 leading-relaxed">
        Privacy: no cookies and no IP addresses are stored. Visitors are counted with a salted hash that changes every day, so a returning visitor counts once per day.
        Staff areas, the portals and previews are never counted. Raw visits are kept for 13 months; daily totals are kept afterwards.
      </p>
    </div>
  );
}

function Funnel({ steps }: { steps: { key: string; label: string; value: number }[] }) {
  if (!steps.length) return <Empty text="No visits yet." />;
  const byKey = Object.fromEntries(steps.map(s => [s.key, s.value]));
  const top = byKey.visits || 0;
  const paths = [
    { title: 'Job seekers', steps: ['visits', 'careers', 'job_views', 'applied'] },
    { title: 'Employers', steps: ['visits', 'enquiry_views', 'enquired'] },
  ];
  return (
    <div className="grid sm:grid-cols-2 gap-5">
      {paths.map(path => (
        <div key={path.title} className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">{path.title}</p>
          <ol className="space-y-2">
            {path.steps.map((key, i) => {
              const s = steps.find(x => x.key === key)!;
              const pct = top ? Math.round((s.value / top) * 1000) / 10 : 0;
              const prev = i ? byKey[path.steps[i - 1]] || 0 : 0;
              const stepPct = i && prev ? Math.round((s.value / prev) * 100) : null;
              return (
                <li key={key}>
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="text-gray-700 truncate">{s.label}</span>
                    <span className="font-semibold tabular-nums text-gray-900 shrink-0">{fmt(s.value)} <span className="text-xs font-normal text-gray-400">{pct}%</span></span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-gray-100 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${Math.max(pct, s.value ? 2 : 0)}%`, background: i === path.steps.length - 1 ? GOLD : NAVY }} />
                  </div>
                  {stepPct !== null && <p className="text-[11px] text-gray-400 mt-0.5">{stepPct}% of the previous step</p>}
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </div>
  );
}

function WebsiteSkeleton() {
  return (
    <div className="space-y-5" role="status" aria-label="Loading analytics">
      <StatSkeleton count={6} className="lg:grid-cols-3 xl:grid-cols-6" />
      <div className="rounded-2xl border border-gray-200 bg-white p-5"><Skeleton className="h-4 w-32 mb-4" /><Skeleton className="h-64 w-full" /></div>
      <div className="grid gap-5 lg:grid-cols-2">
        {[0, 1].map(i => <div key={i} className="rounded-2xl border border-gray-200 bg-white p-5 space-y-3"><Skeleton className="h-4 w-28" />{[0, 1, 2, 3, 4].map(j => <Skeleton key={j} className="h-6 w-full" />)}</div>)}
      </div>
    </div>
  );
}

/* ─── Business tab ───────────────────────────────────────────────────── */

function BusinessTab({ q }: { q: UseQueryResult<Business> }) {
  if (q.isLoading) return <WebsiteSkeleton />;
  if (q.isError || !q.data) return <Notice icon={AlertTriangle} title="Business analytics could not be loaded" text="Try again in a moment." />;
  const d = q.data;
  const k = d.kpis;
  const hasSeries = d.series.some(s => s.enquiries || s.applications || s.registrations);
  return (
    <div className="space-y-5" data-tour="analytics-business">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi icon={Inbox} label="Enquiries" value={fmt(k.enquiries)} d={delta(k.enquiries, k.prevEnquiries)} primary />
        <Kpi icon={Briefcase} label="Job applications" value={fmt(k.applications)} d={delta(k.applications, k.prevApplications)} />
        <Kpi icon={UserPlus} label="Candidate registrations" value={fmt(k.registrations)} d={delta(k.registrations, k.prevRegistrations)} />
        <Kpi icon={Target} label="Open published jobs" value={fmt(k.openJobs)} />
      </div>

      <Card title="Activity over time" subtitle="Enquiries, applications and registrations per day">
        {!hasSeries ? <Empty text="Nothing recorded in this period." /> : (
          <div className="h-64 sm:h-72 -ml-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={d.series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EEF0F3" vertical={false} />
                <XAxis dataKey="day" tickFormatter={fmtDay} tick={{ fontSize: 11, fill: '#9CA3AF' }} tickLine={false} axisLine={false} minTickGap={24} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#9CA3AF' }} tickLine={false} axisLine={false} width={32} />
                <Tooltip labelFormatter={(l: any) => fmtDay(String(l))} contentStyle={{ borderRadius: 12, border: '1px solid #E5E7EB', fontSize: 12 }} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="enquiries" name="Enquiries" stackId="a" fill={NAVY} />
                <Bar dataKey="applications" name="Applications" stackId="a" fill={GOLD} />
                <Bar dataKey="registrations" name="Registrations" stackId="a" fill={TEAL} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Enquiries by service" icon={Inbox} action={<Link href="/admin/crm/enquiries" className="text-xs font-semibold text-primary-400 hover:underline">Open enquiries →</Link>}>
          <BarList rows={d.enquiriesByService} empty="No enquiries in this period." />
        </Card>
        <Card title="Enquiry status" subtitle={`${k.convertedEnquiries} converted to clients`}>
          <BarList rows={d.enquiriesByStatus.map(r => ({ ...r, label: cap(r.key.toLowerCase().replace(/_/g, ' ')) }))} empty="No enquiries in this period." />
        </Card>
        <Card title="Applications per job" icon={Briefcase} action={<Link href="/admin/jobs" className="text-xs font-semibold text-primary-400 hover:underline">Job orders →</Link>}>
          <BarList rows={d.applicationsByJob.map(r => ({ ...r, href: `/admin/jobs/${r.key}` }))} empty="No applications in this period." />
        </Card>
        <Card title="Application status">
          <BarList rows={d.applicationsByStatus.map(r => ({ ...r, label: cap(r.key.toLowerCase().replace(/_/g, ' ')) }))} empty="No applications in this period." />
        </Card>
        <Card title="Registrations by channel" icon={UserPlus}>
          <BarList rows={d.registrationsBySource} empty="No registrations in this period." />
        </Card>
        <Card title="New candidates by source" icon={Users}>
          <BarList rows={d.candidatesBySource} empty="No candidates added in this period." />
        </Card>
      </div>
    </div>
  );
}

/* ─── Building blocks ────────────────────────────────────────────────── */

function Kpi({ icon: Icon, label, value, d, primary, invert }: { icon: typeof Users; label: string; value: string; d?: number | null; primary?: boolean; invert?: boolean }) {
  const good = d == null || d === 0 ? null : invert ? d < 0 : d > 0;
  return (
    <div className={`rounded-2xl border p-4 min-w-0 ${primary ? 'bg-primary-400 border-primary-400 text-white' : 'bg-white border-gray-200'}`}>
      <div className="flex items-center gap-2">
        <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${primary ? 'bg-white/10 text-[#C3A16A]' : 'bg-[#F7F5F0] text-primary-400'}`}><Icon size={15} /></span>
        <span className={`text-xs font-medium truncate ${primary ? 'text-white/70' : 'text-gray-500'}`}>{label}</span>
      </div>
      <p className={`mt-2 text-2xl font-bold tabular-nums truncate ${primary ? 'text-white' : 'text-gray-900'}`}>{value}</p>
      {d !== undefined && (
        <p className={`mt-0.5 text-[11px] font-semibold flex items-center gap-0.5 ${good === null ? (primary ? 'text-white/50' : 'text-gray-400') : good ? (primary ? 'text-emerald-300' : 'text-emerald-600') : (primary ? 'text-rose-300' : 'text-rose-600')}`}>
          {d === null ? 'new' : d === 0 ? 'no change' : <>{d > 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}{Math.abs(d)}%</>}
        </p>
      )}
    </div>
  );
}

function Card({ title, subtitle, icon: Icon, children, 'data-tour': tour, action }: { title: string; subtitle?: string; icon?: typeof Users; children: React.ReactNode; 'data-tour'?: string; action?: React.ReactNode }) {
  return (
    <section data-tour={tour} className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5 min-w-0">
      <div className="flex items-start gap-2 mb-4">
        {Icon && <Icon size={16} className="text-[#8A6D42] mt-0.5 shrink-0" />}
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-gray-900">{title}</h2>
          {subtitle && <p className="text-xs text-gray-500">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Horizontal bar list — wraps instead of scrolling, so it works on phones. */
function BarList({ rows, empty, link, showVisitors, className = '' }: { rows: (Row & { href?: string })[]; empty: string; link?: boolean; showVisitors?: boolean; className?: string }) {
  if (!rows.length) return <Empty text={empty} className={className} />;
  const max = Math.max(...rows.map(r => r.value), 1);
  return (
    <ul className={`space-y-1.5 ${className}`}>
      {showVisitors && (
        <li className="flex justify-end gap-4 text-[10px] font-semibold uppercase tracking-wider text-gray-400 pr-1"><span>Visitors</span><span className="w-12 text-right">Views</span></li>
      )}
      {rows.map(r => {
        const label = r.label || r.key;
        const href = r.href || (link && r.key.startsWith('/') ? r.key : undefined);
        return (
          <li key={r.key} className="relative flex items-center gap-3 rounded-lg px-2 py-1.5 min-w-0">
            <span className="absolute inset-y-0 left-0 rounded-lg bg-[#F7F5F0]" style={{ width: `${(r.value / max) * 100}%` }} aria-hidden />
            <span className="relative flex-1 min-w-0 text-[13px] text-gray-700 truncate" title={label}>
              {href ? <Link href={href} target={href.startsWith('/admin') ? undefined : '_blank'} className="hover:text-primary-400 hover:underline">{label}</Link> : label}
            </span>
            {showVisitors && <span className="relative text-xs tabular-nums text-gray-500 shrink-0">{fmt(r.visitors || 0)}</span>}
            <span className="relative w-12 text-right text-[13px] font-semibold tabular-nums text-gray-900 shrink-0">{fmt(r.value)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Empty({ text, className = '' }: { text: string; className?: string }) {
  return <p className={`rounded-xl border border-dashed border-gray-200 py-8 px-4 text-center text-sm text-gray-400 ${className}`}>{text}</p>;
}

function Notice({ icon: Icon, title, text }: { icon: typeof Users; title: string; text: string }) {
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex gap-3">
      <Icon size={18} className="text-amber-600 shrink-0 mt-0.5" />
      <div className="min-w-0"><p className="text-sm font-semibold text-amber-900">{title}</p><p className="text-sm text-amber-800/80">{text}</p></div>
    </div>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

let regionNames: Intl.DisplayNames | null = null;
function countryName(code: string) {
  if (!/^[A-Z]{2}$/.test(code)) return code;
  try {
    regionNames ??= new Intl.DisplayNames(['en'], { type: 'region' });
    return regionNames.of(code) || code;
  } catch {
    return code;
  }
}
