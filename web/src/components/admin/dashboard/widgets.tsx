'use client';
import Link from 'next/link';
import {
  AlertTriangle, ArrowDownRight, ArrowUpRight, Briefcase, CalendarClock, CheckCircle2,
  CircleDollarSign, Clock, FileWarning, Handshake, Inbox, Receipt, TrendingUp, UserCheck,
  UserPlus, Users, Wallet, Building2, Activity as ActivityIcon, ChevronRight, Video, MapPin,
} from 'lucide-react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer,
  Tooltip, XAxis, YAxis, PieChart, Pie, Cell,
} from 'recharts';
import { clsx } from 'clsx';

export const NAVY = '#102638';
export const GOLD = '#C3A16A';
export const IVORY = '#F7F5F0';
export const SLATE = '#5F7891';
export const MIST = '#C9D3DD';
const GOLD_TEXT = '#8A6D42';

export type Overview = {
  generatedAt: string;
  finance: null | {
    mtdInvoiced: number; lastMonthInvoiced: number; mtdCollected: number; lastMonthCollected: number;
    mtdExpenses: number | null; lastMonthExpenses: number | null; ytdInvoiced: number; ytdCollected: number;
    outstanding: number; overdueAmount: number; overdueCount: number; collectionRate: number | null;
    aging: { current: number; d30: number; d60: number; d90: number; d90plus: number };
    series: { month: string; invoiced: number; collected: number; expenses: number | null }[];
  };
  crm: null | {
    stages: { stage: string; count: number; value: number }[];
    pipelineValue: number; weightedValue: number; openDeals: number; wonThisMonth: number; wonCountThisMonth: number;
    winRate: number | null; clientsTotal: number; clientsMonth: number; enquiries7: number | null; openEnquiries: number | null;
  };
  recruitment: null | {
    funnel: { stage: string; count: number }[] | null; totalCandidates: number | null;
    newThisMonth: number | null; newLastMonth: number | null; trend: { month: string; value: number }[] | null;
    openJobs: number | null; openPositions: number | null; interviewsToday: number | null;
    upcomingInterviews: { id: string; scheduledAt: string; mode: string; candidate: { id: string; firstName: string; lastName: string }; job: { title: string } }[] | null;
  };
  workforce: null | {
    active: number | null; present: number | null; late: number | null; absent: number | null; onLeaveToday: number | null;
    notMarked: number | null; pendingLeaves: number | null; timesheets: number | null; expiring: number | null; expired: number | null; joiners: number | null;
  };
  tasks: null | {
    overdue: number; dueToday: number;
    mine: { id: string; subject: string; dueDate: string; priority: string; type: string; client: { companyName: string } | null; candidate: { firstName: string; lastName: string } | null }[];
  };
  attention: { key: string; label: string; detail: string; count: number; href: string; tone: 'critical' | 'warning' | 'info' }[];
  activity: { id: string; kind: string; title: string; detail: string; at: string; href: string; amount?: number }[];
};

export type Fmt = { money: (n: number) => string; compact: (n: number) => string; currency: string };

const humanise = (s: string) => s.toLowerCase().replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());

/* ───────────────────────── primitives ───────────────────────── */

export function Card({ title, icon: Icon, action, children, className, bodyClass }: {
  title?: string; icon?: typeof Users; action?: React.ReactNode; children: React.ReactNode; className?: string; bodyClass?: string;
}) {
  return (
    <section className={clsx('h-full flex flex-col bg-white rounded-2xl border border-[#102638]/[0.06] shadow-[0_1px_2px_rgba(16,38,56,0.04),0_12px_32px_-22px_rgba(16,38,56,0.28)]', className)}>
      {title && (
        <header className="flex items-center gap-2.5 px-5 pt-4 pb-3">
          {Icon && <span className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: IVORY, color: NAVY }}><Icon size={14} /></span>}
          <h3 className="text-[13.5px] font-semibold tracking-tight" style={{ color: NAVY }}>{title}</h3>
          <div className="ml-auto flex items-center gap-2">{action}</div>
        </header>
      )}
      <div className={clsx('flex-1 min-h-0', bodyClass ?? 'px-5 pb-5')}>{children}</div>
    </section>
  );
}

export function CardLink({ href, children = 'View all' }: { href: string; children?: React.ReactNode }) {
  return (
    <Link href={href} className="text-[11.5px] font-semibold inline-flex items-center gap-0.5 hover:underline underline-offset-2" style={{ color: GOLD_TEXT }}>
      {children}<ChevronRight size={12} />
    </Link>
  );
}

function Delta({ cur, prev, invert }: { cur: number; prev: number; invert?: boolean }) {
  if (!prev && !cur) return <span className="text-[11px] text-gray-400 whitespace-nowrap">No change</span>;
  if (!prev) return <span className="text-[11px] font-semibold whitespace-nowrap" style={{ color: NAVY }}>New this month</span>;
  const pct = Math.round(((cur - prev) / prev) * 100);
  const up = pct >= 0;
  const good = invert ? !up : up;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={clsx('inline-flex items-center gap-0.5 text-[11px] font-semibold rounded-md px-1.5 py-0.5 whitespace-nowrap',
      good ? 'bg-[#102638]/[0.06] text-[#102638]' : 'bg-[#C3A16A]/15 text-[#8A6D42]')}>
      <Icon size={12} />{Math.abs(pct)}%<span className="font-medium text-gray-400 ml-1 hidden 2xl:inline">vs last month</span>
    </span>
  );
}

function Empty({ icon: Icon, text, href, cta }: { icon: typeof Users; text: string; href?: string; cta?: string }) {
  return (
    <div className="h-full min-h-[140px] flex flex-col items-center justify-center text-center gap-2 py-6">
      <span className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: IVORY, color: GOLD_TEXT }}><Icon size={18} /></span>
      <p className="text-[12.5px] text-gray-500">{text}</p>
      {href && cta && <CardLink href={href}>{cta}</CardLink>}
    </div>
  );
}

const tooltipStyle = { fontSize: 11.5, borderRadius: 10, border: '1px solid rgba(16,38,56,0.08)', boxShadow: '0 10px 24px -12px rgba(16,38,56,0.35)' };

/* ───────────────────────── KPI strip ───────────────────────── */

type Kpi = { label: string; value: string; sub: React.ReactNode; icon: typeof Users; href: string; spark?: number[]; accent?: boolean };

function Spark({ data, color }: { data: number[]; color: string }) {
  const rows = data.map((v, i) => ({ i, v }));
  const id = `sp${color.replace('#', '')}`;
  return (
    <div className="h-9 w-20 shrink-0 hidden sm:block">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.28} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area type="monotone" dataKey="v" stroke={color} strokeWidth={1.75} fill={`url(#${id})`} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function KpiStrip({ d, fmt }: { d: Overview; fmt: Fmt }) {
  const k: Kpi[] = [];
  const f = d.finance, c = d.crm, r = d.recruitment, w = d.workforce;
  if (f) {
    k.push({ label: 'Revenue this month', value: fmt.money(f.mtdInvoiced), sub: <Delta cur={f.mtdInvoiced} prev={f.lastMonthInvoiced} />, icon: TrendingUp, href: '/admin/finance', spark: f.series.slice(-6).map(s => s.invoiced), accent: true });
    k.push({ label: 'Collected this month', value: fmt.money(f.mtdCollected), sub: <Delta cur={f.mtdCollected} prev={f.lastMonthCollected} />, icon: Wallet, href: '/admin/finance/accounts', spark: f.series.slice(-6).map(s => s.collected) });
    k.push({ label: 'Outstanding', value: fmt.money(f.outstanding), sub: f.overdueAmount ? <span className="text-[11px] font-semibold" style={{ color: GOLD_TEXT }}>{fmt.money(f.overdueAmount)} overdue</span> : <span className="text-[11px] text-gray-400">Nothing overdue</span>, icon: Receipt, href: '/admin/finance/ar-aging' });
  }
  if (c) k.push({ label: 'Open pipeline', value: fmt.money(c.pipelineValue), sub: <span className="text-[11px] text-gray-400">{c.openDeals} deals · {fmt.money(c.weightedValue)} weighted</span>, icon: Handshake, href: '/admin/crm/deals' });
  if (r?.openPositions != null) k.push({ label: 'Open positions', value: String(r.openPositions), sub: <span className="text-[11px] text-gray-400">across {r.openJobs} job orders</span>, icon: Briefcase, href: '/admin/jobs' });
  if (r?.newThisMonth != null) k.push({ label: 'New candidates', value: String(r.newThisMonth), sub: <Delta cur={r.newThisMonth} prev={r.newLastMonth ?? 0} />, icon: UserPlus, href: '/admin/candidates', spark: r.trend?.map(t => t.value) });
  if (w?.active != null) k.push({ label: 'Active workforce', value: String(w.active), sub: <span className="text-[11px] text-gray-400">{w.present != null ? `${w.present} present today` : `${w.joiners ?? 0} joined this month`}</span>, icon: Users, href: '/admin/hr' });

  if (!k.length) return <Card><Empty icon={ActivityIcon} text="No metrics available for your role." /></Card>;
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3">
      {k.slice(0, 6).map(item => (
        <Link key={item.label} href={item.href}
          className={clsx('group relative overflow-hidden rounded-2xl p-4 border transition-all duration-200 hover:-translate-y-0.5',
            item.accent ? 'text-white border-transparent' : 'bg-white border-[#102638]/[0.06] hover:border-[#C3A16A]/40 shadow-[0_1px_2px_rgba(16,38,56,0.04),0_12px_32px_-24px_rgba(16,38,56,0.3)]')}
          style={item.accent ? { background: `linear-gradient(140deg, #0B1B29 0%, ${NAVY} 60%, #24405A 100%)`, boxShadow: '0 16px 34px -18px rgba(16,38,56,0.65)' } : undefined}>
          <div className="flex items-start justify-between gap-2">
            <p className={clsx('text-[11.5px] font-medium', item.accent ? 'text-white/70' : 'text-gray-500')}>{item.label}</p>
            <item.icon size={15} style={{ color: item.accent ? GOLD : GOLD_TEXT }} />
          </div>
          <p className={clsx('mt-2 text-[22px] leading-none font-bold tracking-tight tabular-nums truncate', item.accent ? 'text-white' : '')} style={item.accent ? undefined : { color: NAVY }}>{item.value}</p>
          <div className="mt-2.5 flex items-end justify-between gap-2 min-h-[22px]">
            <div className={clsx('min-w-0 flex-1 truncate', item.accent && '[&_span]:!text-white/75')}>{item.sub}</div>
            {item.spark && item.spark.some(v => v > 0) && <Spark data={item.spark} color={item.accent ? GOLD : NAVY} />}
          </div>
        </Link>
      ))}
    </div>
  );
}

/* ───────────────────────── Needs attention ───────────────────────── */

const TONE = {
  critical: { dot: NAVY, chip: 'bg-[#102638] text-white', icon: AlertTriangle },
  warning: { dot: GOLD, chip: 'bg-[#C3A16A] text-[#102638]', icon: Clock },
  info: { dot: MIST, chip: 'bg-[#F7F5F0] text-[#102638] ring-1 ring-[#102638]/10', icon: Inbox },
};

export function AttentionWidget({ d }: { d: Overview }) {
  return (
    <Card title="Needs attention" icon={AlertTriangle} bodyClass="px-3 pb-3"
      action={d.attention.length ? <span className="text-[11px] font-semibold text-gray-400">{(() => { const n = d.attention.reduce((s, a) => s + a.count, 0); return `${n} ${n === 1 ? 'item' : 'items'}`; })()}</span> : null}>
      {d.attention.length === 0 ? (
        <Empty icon={CheckCircle2} text="All clear — nothing needs your attention." />
      ) : (
        <ul className="space-y-0.5">
          {d.attention.map(a => {
            const t = TONE[a.tone];
            return (
              <li key={a.key}>
                <Link href={a.href} className="group flex items-center gap-3 px-2.5 py-2.5 rounded-xl hover:bg-[#F7F5F0] transition-colors">
                  <span className="w-1.5 h-8 rounded-full shrink-0" style={{ background: t.dot }} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold truncate" style={{ color: NAVY }}>{a.label}</span>
                    <span className="block text-[11.5px] text-gray-400 truncate">{a.detail}</span>
                  </span>
                  <span className={clsx('text-[12px] font-bold tabular-nums rounded-lg px-2 py-0.5 min-w-[30px] text-center', t.chip)}>{a.count}</span>
                  <ChevronRight size={14} className="text-gray-300 group-hover:text-gray-500 transition-colors" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/* ───────────────────────── Cash flow ───────────────────────── */

export function CashflowWidget({ d, fmt }: { d: Overview; fmt: Fmt }) {
  const f = d.finance!;
  const hasExp = f.series.some(s => s.expenses != null);
  const any = f.series.some(s => s.invoiced || s.collected || s.expenses);
  return (
    <Card title="Revenue & cash flow · 12 months" icon={CircleDollarSign} action={<CardLink href="/admin/finance/profit-loss">Reports</CardLink>}>
      <div className="flex flex-wrap gap-x-6 gap-y-2 mb-3">
        <Stat label="Invoiced YTD" value={fmt.money(f.ytdInvoiced)} />
        <Stat label="Collected YTD" value={fmt.money(f.ytdCollected)} />
        {f.collectionRate != null && <Stat label="Collection rate" value={`${f.collectionRate}%`} />}
        {f.mtdExpenses != null && <Stat label="Expenses this month" value={fmt.money(f.mtdExpenses)} />}
      </div>
      {any ? (
        <div className="h-[230px]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={f.series} margin={{ top: 6, right: 4, bottom: 0, left: -8 }}>
              <defs>
                <linearGradient id="cfCollected" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={GOLD} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={GOLD} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="#EEF1F4" />
              <XAxis dataKey="month" tick={{ fontSize: 10.5, fill: '#9AA5B1' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10.5, fill: '#9AA5B1' }} axisLine={false} tickLine={false} tickFormatter={v => fmt.compact(v)} width={48} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: number, n: string) => [fmt.money(v), n]} cursor={{ fill: 'rgba(16,38,56,0.04)' }} />
              <Bar dataKey="invoiced" name="Invoiced" fill={NAVY} radius={[5, 5, 0, 0]} maxBarSize={22} />
              <Area type="linear" dataKey="collected" name="Collected" stroke={GOLD} strokeWidth={2} fill="url(#cfCollected)" />
              {hasExp && <Line type="monotone" dataKey="expenses" name="Expenses" stroke={SLATE} strokeWidth={1.75} strokeDasharray="4 4" dot={false} />}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      ) : <Empty icon={Receipt} text="No invoices in the last 12 months." href="/admin/crm/invoices/new" cta="Create an invoice" />}
      <Legend items={[{ c: NAVY, l: 'Invoiced' }, { c: GOLD, l: 'Collected' }, ...(hasExp ? [{ c: SLATE, l: 'Expenses', dash: true }] : [])]} />
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] text-gray-400 font-medium">{label}</p>
      <p className="text-[15px] font-bold tabular-nums" style={{ color: NAVY }}>{value}</p>
    </div>
  );
}

function Legend({ items }: { items: { c: string; l: string; dash?: boolean }[] }) {
  return (
    <div className="flex flex-wrap gap-4 mt-2">
      {items.map(i => (
        <span key={i.l} className="inline-flex items-center gap-1.5 text-[11px] text-gray-500">
          <span className="w-3 h-[3px] rounded-full" style={{ background: i.dash ? `repeating-linear-gradient(90deg, ${i.c} 0 3px, transparent 3px 5px)` : i.c }} />{i.l}
        </span>
      ))}
    </div>
  );
}

/* ───────────────────────── Receivables ───────────────────────── */

export function ReceivablesWidget({ d, fmt }: { d: Overview; fmt: Fmt }) {
  const f = d.finance!;
  const rows = [
    { label: 'Not yet due', v: f.aging.current, c: MIST },
    { label: '1–30 days', v: f.aging.d30, c: GOLD },
    { label: '31–60 days', v: f.aging.d60, c: '#A9874F' },
    { label: '61–90 days', v: f.aging.d90, c: SLATE },
    { label: '90+ days', v: f.aging.d90plus, c: NAVY },
  ];
  const total = rows.reduce((s, r) => s + r.v, 0);
  const rate = f.collectionRate ?? 0;
  return (
    <Card title="Receivables" icon={Receipt} action={<CardLink href="/admin/finance/ar-aging">Aging report</CardLink>}>
      <div className="flex items-center gap-4 mb-4">
        <div className="relative w-[84px] h-[84px] shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={[{ v: rate }, { v: 100 - rate }]} dataKey="v" innerRadius={30} outerRadius={40} startAngle={90} endAngle={-270} stroke="none" isAnimationActive={false}>
                <Cell fill={GOLD} /><Cell fill="#EEF1F4" />
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <span className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[15px] font-bold" style={{ color: NAVY }}>{f.collectionRate ?? '—'}{f.collectionRate != null && '%'}</span>
            <span className="text-[9px] uppercase tracking-wider text-gray-400">collected</span>
          </span>
        </div>
        <div className="min-w-0">
          <p className="text-[11px] text-gray-400">Total outstanding</p>
          <p className="text-[20px] font-bold tabular-nums" style={{ color: NAVY }}>{fmt.money(f.outstanding)}</p>
          <p className="text-[11.5px]" style={{ color: f.overdueAmount ? GOLD_TEXT : '#9AA5B1' }}>
            {f.overdueAmount ? `${fmt.money(f.overdueAmount)} overdue · ${f.overdueCount} invoices` : 'Nothing overdue'}
          </p>
        </div>
      </div>
      {total > 0 && (
        <div className="flex h-2 rounded-full overflow-hidden mb-3 bg-gray-100">
          {rows.filter(r => r.v > 0).map(r => <span key={r.label} style={{ width: `${(r.v / total) * 100}%`, background: r.c }} />)}
        </div>
      )}
      <ul className="space-y-1.5">
        {rows.map(r => (
          <li key={r.label} className="flex items-center gap-2 text-[12px]">
            <span className="w-2 h-2 rounded-sm" style={{ background: r.c }} />
            <span className="text-gray-500">{r.label}</span>
            <span className="ml-auto font-semibold tabular-nums" style={{ color: NAVY }}>{fmt.money(r.v)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ───────────────────────── Pipeline ───────────────────────── */

export function PipelineWidget({ d, fmt }: { d: Overview; fmt: Fmt }) {
  const c = d.crm!;
  const max = Math.max(1, ...c.stages.map(s => s.value));
  const shades = [MIST, '#9AACBE', SLATE, NAVY];
  return (
    <Card title="Sales pipeline" icon={Handshake} action={<CardLink href="/admin/crm/deals">Deals</CardLink>}>
      <div className="grid grid-cols-3 gap-2 mb-4">
        <MiniStat label="Won this month" value={fmt.money(c.wonThisMonth)} sub={`${c.wonCountThisMonth} deals`} />
        <MiniStat label="Win rate · 90d" value={c.winRate != null ? `${c.winRate}%` : '—'} />
        <MiniStat label="New clients" value={String(c.clientsMonth)} sub={`${c.clientsTotal} total`} />
      </div>
      {c.openDeals === 0 ? <Empty icon={Handshake} text="No open deals." href="/admin/crm/deals?new=1" cta="Add a deal" /> : (
        <ul className="space-y-3">
          {c.stages.map((s, i) => (
            <li key={s.stage}>
              <div className="flex items-center justify-between text-[12px] mb-1">
                <span className="font-medium text-gray-600">{humanise(s.stage)} <span className="text-gray-400">· {s.count}</span></span>
                <span className="font-semibold tabular-nums" style={{ color: NAVY }}>{fmt.money(s.value)}</span>
              </div>
              <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(2, (s.value / max) * 100)}%`, background: shades[i] }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function MiniStat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl px-3 py-2.5" style={{ background: IVORY }}>
      <p className="text-[10.5px] text-gray-500 truncate">{label}</p>
      <p className="text-[15px] font-bold tabular-nums truncate" style={{ color: NAVY }}>{value}</p>
      {sub && <p className="text-[10.5px] text-gray-400 truncate">{sub}</p>}
    </div>
  );
}

/* ───────────────────────── Recruitment ───────────────────────── */

export function RecruitmentWidget({ d }: { d: Overview }) {
  const r = d.recruitment!;
  const funnel = r.funnel ?? [];
  const max = Math.max(1, ...funnel.map(f => f.count));
  return (
    <Card title="Recruitment funnel" icon={Users} action={<CardLink href="/admin/candidate-tracking">Tracking</CardLink>}>
      {!funnel.length || !r.totalCandidates ? <Empty icon={Users} text="No candidates yet." href="/admin/candidates?new=1" cta="Add a candidate" /> : (
        <>
          <ul className="space-y-1.5">
            {funnel.map((f, i) => {
              const pct = (f.count / max) * 100;
              return (
                <li key={f.stage} className="flex items-center gap-3">
                  <span className="w-[124px] shrink-0 text-[11.5px] text-gray-500 truncate">{humanise(f.stage)}</span>
                  <div className="flex-1 h-6 rounded-lg bg-[#F7F5F0] overflow-hidden">
                    <div className="h-full rounded-lg flex items-center justify-end px-2 transition-all duration-500"
                      style={{ width: `${Math.max(pct, 8)}%`, background: i === funnel.length - 1 ? GOLD : `rgba(16,38,56,${0.25 + (i / funnel.length) * 0.75})` }}>
                      <span className={clsx('text-[11px] font-bold tabular-nums', i === funnel.length - 1 ? 'text-[#102638]' : 'text-white')}>{f.count}</span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          {r.trend && (
            <div className="mt-4 pt-3 border-t border-gray-100">
              <div className="flex items-center justify-between mb-1">
                <p className="text-[11px] text-gray-400">New candidates · 6 months</p>
                <p className="text-[11px] font-semibold" style={{ color: NAVY }}>{r.trend.reduce((s, t) => s + t.value, 0)}</p>
              </div>
              <div className="h-[70px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={r.trend} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                    <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#9AA5B1' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'rgba(16,38,56,0.04)' }} />
                    <Bar dataKey="value" name="Candidates" fill={SLATE} radius={[4, 4, 0, 0]} maxBarSize={26} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

/* ───────────────────────── Workforce today ───────────────────────── */

export function WorkforceWidget({ d }: { d: Overview }) {
  const w = d.workforce!;
  const parts = [
    { l: 'Present', v: w.present ?? 0, c: NAVY },
    { l: 'On leave', v: w.onLeaveToday ?? 0, c: GOLD },
    { l: 'Absent', v: w.absent ?? 0, c: SLATE },
    { l: 'Not marked', v: w.notMarked ?? 0, c: '#E3E8ED' },
  ];
  const total = parts.reduce((s, p) => s + p.v, 0);
  return (
    <Card title="Workforce today" icon={UserCheck} action={<CardLink href="/admin/attendance">Register</CardLink>}>
      {w.active === 0 ? <Empty icon={Users} text="No active employees yet." href="/admin/employees/new" cta="Add an employee" /> : (
        <>
          <div className="flex items-center gap-4">
            <div className="relative w-[108px] h-[108px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={total ? parts : [{ l: 'none', v: 1, c: '#EEF1F4' }]} dataKey="v" innerRadius={38} outerRadius={52} paddingAngle={total ? 2 : 0} stroke="none" isAnimationActive={false}>
                    {(total ? parts : [{ c: '#EEF1F4' }]).map((p, i) => <Cell key={i} fill={p.c} />)}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <span className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-[20px] font-bold leading-none" style={{ color: NAVY }}>{w.active ?? '—'}</span>
                <span className="text-[9px] uppercase tracking-wider text-gray-400 mt-1">active</span>
              </span>
            </div>
            <ul className="flex-1 space-y-1.5">
              {parts.map(p => (
                <li key={p.l} className="flex items-center gap-2 text-[12px]">
                  <span className="w-2 h-2 rounded-sm" style={{ background: p.c }} />
                  <span className="text-gray-500">{p.l}</span>
                  <span className="ml-auto font-semibold tabular-nums" style={{ color: NAVY }}>{p.v}</span>
                </li>
              ))}
              {w.late ? <li className="text-[11px] pl-4" style={{ color: GOLD_TEXT }}>{w.late} arrived late</li> : null}
            </ul>
          </div>
          <div className="grid grid-cols-3 gap-2 mt-4">
            <MiniLink href="/admin/leave" label="Leave requests" value={w.pendingLeaves} />
            <MiniLink href="/admin/timesheets" label="Timesheets" value={w.timesheets} />
            <MiniLink href="/admin/hr/compliance" label="Docs expiring" value={w.expiring} />
          </div>
        </>
      )}
    </Card>
  );
}

function MiniLink({ href, label, value }: { href: string; label: string; value: number | null }) {
  if (value == null) return <div />;
  return (
    <Link href={href} className="rounded-xl px-3 py-2 transition-colors hover:ring-1 hover:ring-[#C3A16A]/40" style={{ background: IVORY }}>
      <p className="text-[15px] font-bold tabular-nums" style={{ color: NAVY }}>{value}</p>
      <p className="text-[10.5px] text-gray-500 truncate">{label}</p>
    </Link>
  );
}

/* ───────────────────────── Agenda ───────────────────────── */

const fmtDay = (iso: string) => {
  const d = new Date(iso); const t = new Date();
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const tm = new Date(t.getTime() + 86_400_000);
  const day = same(d, t) ? 'Today' : same(d, tm) ? 'Tomorrow' : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  return day;
};
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

export function AgendaWidget({ d }: { d: Overview }) {
  const ints = d.recruitment?.upcomingInterviews ?? null;
  const tasks = d.tasks?.mine ?? null;
  const now = Date.now();
  return (
    <Card title="Agenda" icon={CalendarClock}
      action={d.tasks ? <span className="text-[11px] text-gray-400">{d.tasks.dueToday} due today{d.tasks.overdue ? ` · ${d.tasks.overdue} overdue` : ''}</span> : null}>
      <div className="space-y-4">
        {ints && (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">Interviews · next 7 days</p>
              <CardLink href="/admin/interviews">All</CardLink>
            </div>
            {ints.length === 0 ? <p className="text-[12px] text-gray-400 py-2">No interviews scheduled.</p> : (
              <ul className="divide-y divide-gray-100">
                {ints.map(i => (
                  <li key={i.id}>
                    <Link href={`/admin/candidates/${i.candidate.id}`} className="flex items-center gap-3 py-2 group">
                      <span className="w-11 shrink-0 text-center rounded-lg py-1" style={{ background: IVORY }}>
                        <span className="block text-[10px] text-gray-500 leading-tight">{fmtDay(i.scheduledAt)}</span>
                        <span className="block text-[11px] font-bold leading-tight" style={{ color: NAVY }}>{fmtTime(i.scheduledAt)}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12.5px] font-semibold truncate group-hover:underline" style={{ color: NAVY }}>{i.candidate.firstName} {i.candidate.lastName}</span>
                        <span className="block text-[11px] text-gray-400 truncate">{i.job.title}</span>
                      </span>
                      {i.mode === 'ONLINE' ? <Video size={13} className="text-gray-400" /> : <MapPin size={13} className="text-gray-400" />}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {tasks && (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">My tasks</p>
              <CardLink href="/admin/crm/tasks">All</CardLink>
            </div>
            {tasks.length === 0 ? <p className="text-[12px] text-gray-400 py-2">No open tasks.</p> : (
              <ul className="divide-y divide-gray-100">
                {tasks.map(t => {
                  const overdue = new Date(t.dueDate).getTime() < now;
                  const who = t.client?.companyName ?? (t.candidate ? `${t.candidate.firstName} ${t.candidate.lastName}` : '');
                  return (
                    <li key={t.id}>
                      <Link href="/admin/crm/tasks" className="flex items-center gap-3 py-2 group">
                        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: t.priority === 'URGENT' || t.priority === 'HIGH' ? GOLD : MIST }} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[12.5px] font-medium truncate group-hover:underline" style={{ color: NAVY }}>{t.subject}</span>
                          {who && <span className="block text-[11px] text-gray-400 truncate">{who}</span>}
                        </span>
                        <span className={clsx('text-[11px] shrink-0 tabular-nums', overdue ? 'font-semibold' : 'text-gray-400')} style={overdue ? { color: GOLD_TEXT } : undefined}>
                          {overdue ? 'Overdue' : fmtDay(t.dueDate)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

/* ───────────────────────── Activity ───────────────────────── */

const KIND: Record<string, { icon: typeof Users; label: string }> = {
  candidate: { icon: UserPlus, label: 'Recruitment' },
  client: { icon: Building2, label: 'CRM' },
  payment: { icon: Wallet, label: 'Finance' },
  employee: { icon: UserCheck, label: 'HR' },
};

function ago(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  const m = s / 60; if (m < 60) return `${Math.floor(m)}m ago`;
  const h = m / 60; if (h < 24) return `${Math.floor(h)}h ago`;
  const d = h / 24; if (d < 7) return `${Math.floor(d)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function ActivityWidget({ d, fmt }: { d: Overview; fmt: Fmt }) {
  return (
    <Card title="Recent activity" icon={ActivityIcon} bodyClass="px-3 pb-3">
      {d.activity.length === 0 ? <Empty icon={ActivityIcon} text="No recent activity." /> : (
        <ul className="relative">
          {d.activity.slice(0, 7).map((a, i) => {
            const k = KIND[a.kind] ?? KIND.candidate;
            return (
              <li key={a.id} className="relative">
                {i < Math.min(7, d.activity.length) - 1 && <span className="absolute left-[23px] top-9 bottom-0 w-px bg-gray-100" />}
                <Link href={a.href} className="flex items-start gap-3 px-2 py-2 rounded-xl hover:bg-[#F7F5F0] transition-colors">
                  <span className="relative w-[30px] h-[30px] rounded-lg flex items-center justify-center shrink-0 bg-white ring-1 ring-[#102638]/10" style={{ color: a.kind === 'payment' ? GOLD_TEXT : NAVY }}>
                    <k.icon size={14} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="text-[12.5px] font-semibold truncate" style={{ color: NAVY }}>{a.title}</span>
                      {a.amount != null && <span className="text-[11.5px] font-semibold tabular-nums shrink-0" style={{ color: GOLD_TEXT }}>+{fmt.money(a.amount)}</span>}
                    </span>
                    <span className="block text-[11px] text-gray-400 truncate">{k.label}{a.detail ? ` · ${a.detail}` : ''}</span>
                  </span>
                  <span className="text-[10.5px] text-gray-400 shrink-0 pt-0.5">{ago(a.at)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export const FileWarningIcon = FileWarning;
