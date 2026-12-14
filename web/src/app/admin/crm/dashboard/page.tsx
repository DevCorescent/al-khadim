'use client';
/** CRM dashboard: pipeline, forecast, conversion, team, tasks, stale deals and receivables. */
import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { useCurrency } from '@/lib/useSettings';
import { PageSkeleton } from '@/components/ui/Loaders';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, LabelList,
} from 'recharts';
import {
  DollarSign, TrendingUp, Percent, Timer, Trophy, Hourglass, Inbox, ListTodo, AlertTriangle, ArrowRight,
  Wallet, Building2, CalendarClock,
} from 'lucide-react';
import TaskDrawer from '@/components/admin/crm/TaskDrawer';
import TaskRow from '@/components/admin/crm/TaskRow';
import {
  STAGE_LABELS, LIFECYCLE_LABELS, ScoreChip, fmtCompact, fmtMoney, serviceTitle, useServiceLines,
} from '@/components/admin/crm/crmMeta';

const NAVY = '#102638';
const GOLD = '#8A6D42';

function Kpi({ label, value, sub, icon: Icon, tone = NAVY, href }: any) {
  const body = (
    <div className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm h-full hover:shadow-md transition-shadow">
      <div className="w-9 h-9 rounded-xl flex items-center justify-center mb-3" style={{ background: tone + '14' }}>
        <Icon size={16} style={{ color: tone }} />
      </div>
      <p className="text-lg font-bold text-gray-900 tracking-tight leading-tight">{value}</p>
      <p className="text-xs font-semibold text-gray-400 mt-0.5">{label}</p>
      {sub && <p className="text-[10px] text-gray-400 mt-0.5">{sub}</p>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

function Card({ title, action, children, className = '' }: any) {
  return (
    <div className={`bg-white rounded-2xl border border-gray-100 shadow-sm p-5 ${className}`}>
      <div className="flex items-center justify-between mb-4">
        <p className="text-sm font-bold text-gray-700">{title}</p>
        {action}
      </div>
      {children}
    </div>
  );
}


export default function CrmDashboardPage() {
  const cur = useCurrency();
  const [taskId, setTaskId] = useState<string | null>(null);
  const { data: services } = useServiceLines();
  const { data, isLoading, error } = useQuery({
    queryKey: ['crm-dashboard'],
    queryFn: () => api.get('/crm/dashboard').then(r => r.data),
    staleTime: 30_000,
  });

  if (isLoading) return <div className="p-4 sm:p-6"><PageSkeleton variant="dashboard" /></div>;
  if (error || !data) return <div className="p-8 text-red-500">Failed to load the CRM dashboard.</div>;

  const k = data.kpis;
  const pipeline = data.pipeline.map((p: any) => ({ ...p, label: STAGE_LABELS[p.stage] }));

  return (
    <div className="p-4 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">CRM Dashboard</h1>
          <p className="text-xs text-gray-400 mt-0.5">Pipeline health, team performance and what needs attention today</p>
        </div>
        <div className="flex flex-wrap gap-2" data-tour="crm-dashboard-links">
          {[['Deals', '/admin/crm/deals'], ['Tasks', '/admin/crm/tasks'], ['Clients', '/admin/crm'], ['Enquiries', '/admin/crm/enquiries']].map(([l, h]) => (
            <Link key={h} href={h} className="text-sm font-semibold border border-gray-200 bg-white px-3.5 py-2 rounded-xl hover:bg-gray-50 text-gray-600">{l}</Link>
          ))}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3" data-tour="crm-dashboard-kpis">
        <Kpi label="Open pipeline" value={`${cur} ${fmtCompact(k.openValue)}`} sub={`${k.openCount} open deals`} icon={DollarSign} href="/admin/crm/deals" />
        <Kpi label="Weighted forecast" value={`${cur} ${fmtCompact(k.weightedForecast)}`} sub="value × probability" icon={TrendingUp} tone={GOLD} />
        <Kpi label="Win rate (12m)" value={`${k.winRate}%`} sub={`${k.wonCount12} won of ${k.closedCount12} closed`} icon={Percent} />
        <Kpi label="Avg sales cycle" value={`${Math.round(k.avgCycleDays)} days`} sub="created → won, 12m" icon={Timer} />
        <Kpi label="Won (12m)" value={`${cur} ${fmtCompact(k.wonValue12)}`} icon={Trophy} tone="#1F8A57" />
        <Kpi label="Stale deals" value={k.staleCount} sub={`${k.overdueNextSteps} overdue next steps`} icon={Hourglass} tone={GOLD} href="/admin/crm/deals" />
        <Kpi label="New enquiries" value={k.newEnquiries} icon={Inbox} href="/admin/crm/enquiries" />
      </div>

      {/* Pipeline + forecast */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5" data-tour="crm-dashboard-pipeline">
        <Card title="Open pipeline by stage">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={pipeline} layout="vertical" margin={{ left: 10, right: 60 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 11, fill: '#94a3b8' }} tickFormatter={fmtCompact} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} width={95} axisLine={false} tickLine={false} />
              <Tooltip formatter={(v: any) => fmtMoney(Number(v), cur)} cursor={{ fill: '#f8fafc' }} />
              <Bar dataKey="value" name="Value" fill={NAVY} radius={[0, 4, 4, 0]} barSize={18}>
                <LabelList dataKey="count" position="right" formatter={(v: any) => `${v} deal${v === 1 ? '' : 's'}`} style={{ fontSize: 10, fill: '#64748b' }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Card>
        <Card title="Forecast by expected close month"
          action={data.undatedValue > 0 ? <span className="text-[10px] text-gray-400">{cur} {fmtCompact(data.undatedValue)} has no close date</span> : null}>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={data.forecast} barGap={2}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} tickFormatter={fmtCompact} axisLine={false} tickLine={false} />
              <Tooltip formatter={(v: any) => fmtMoney(Number(v), cur)} cursor={{ fill: '#f8fafc' }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="value" name="Pipeline value" fill="#9AACBE" radius={[4, 4, 0, 0]} barSize={16} />
              <Bar dataKey="weighted" name="Weighted forecast" fill={GOLD} radius={[4, 4, 0, 0]} barSize={16} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
      </div>

      {/* My tasks + stale deals */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden" data-tour="crm-dashboard-my-tasks">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
            <p className="text-sm font-bold text-gray-700 flex items-center gap-1.5"><ListTodo size={15} className="text-amber-500" /> My tasks</p>
            <Link href="/admin/crm/tasks" className="text-xs text-primary-500 font-semibold hover:underline">Task centre</Link>
          </div>
          <div className="grid grid-cols-3 divide-x divide-gray-100 border-b border-gray-100">
            {[
              { label: 'Overdue', value: data.myTasks.overdue, cls: data.myTasks.overdue ? 'text-red-600' : 'text-gray-900', href: '/admin/crm/tasks?view=overdue' },
              { label: 'Due today', value: data.myTasks.dueToday, cls: 'text-gray-900', href: '/admin/crm/tasks?view=today' },
              { label: 'Open', value: data.myTasks.open, cls: 'text-gray-900', href: '/admin/crm/tasks?view=mine' },
            ].map(t => (
              <Link key={t.label} href={t.href} className="px-4 py-3 text-center hover:bg-gray-50">
                <p className={`text-xl font-bold ${t.cls}`}>{t.value}</p>
                <p className="text-[11px] font-semibold text-gray-400">{t.label}</p>
              </Link>
            ))}
          </div>
          <div className="divide-y divide-gray-50 max-h-[320px] overflow-y-auto">
            {data.myTasks.items.length === 0 && <p className="px-5 py-8 text-sm text-gray-400 text-center">Nothing due today. Nice.</p>}
            {data.myTasks.items.map((t: any) => <TaskRow key={t.id} task={t} onOpen={() => setTaskId(t.id)} />)}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden" data-tour="crm-dashboard-stale-deals">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
            <p className="text-sm font-bold text-gray-700 flex items-center gap-1.5"><Hourglass size={15} className="text-amber-500" /> Stale deals <span className="text-[11px] font-normal text-gray-400">no activity in 14+ days</span></p>
            <span className="text-[11px] font-bold text-gray-400">{k.staleCount}</span>
          </div>
          <div className="divide-y divide-gray-50 max-h-[392px] overflow-y-auto">
            {data.stale.length === 0 && <p className="px-5 py-8 text-sm text-gray-400 text-center">Every open deal has recent activity.</p>}
            {data.stale.map((d: any) => (
              <Link key={d.id} href={`/admin/crm/deals/${d.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-gray-50">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-800 truncate">{d.title}</p>
                  <p className="text-[11px] text-gray-400 truncate">{d.client?.companyName} · {STAGE_LABELS[d.stage]}{d.owner ? ` · ${d.owner.name}` : ''}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xs font-bold text-gray-800">{fmtMoney(d.value, d.currency || cur)}</p>
                  <p className="text-[10px] font-semibold text-amber-700">{d.daysIdle} days idle</p>
                </div>
                <ScoreChip score={d.score} label="Deal score" />
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* Leaderboard */}
      <Card title="Team leaderboard" action={<span className="text-[10px] text-gray-400">won = last 12 months</span>}>
        <div className="overflow-x-auto -mx-5">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100">
                {['Owner', 'Open deals', 'Open value', 'Weighted', 'Won', 'Won value', 'Win rate'].map(h => (
                  <th key={h} className="text-left px-5 py-2 text-[11px] font-bold text-gray-400 uppercase tracking-wide whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {data.leaderboard.length === 0 && <tr><td colSpan={7} className="px-5 py-6 text-center text-gray-400">No deals yet</td></tr>}
              {data.leaderboard.map((o: any, i: number) => (
                <tr key={o.ownerId || 'none'} className="hover:bg-gray-50/60">
                  <td className="px-5 py-2.5 font-semibold text-gray-800 whitespace-nowrap">
                    <span className={`inline-flex w-5 h-5 mr-2 items-center justify-center rounded-full text-[10px] font-bold ${i === 0 && o.wonValue > 0 ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-500'}`}>{i + 1}</span>
                    {o.name}
                  </td>
                  <td className="px-5 py-2.5 text-gray-600">{o.openCount}</td>
                  <td className="px-5 py-2.5 text-gray-600 whitespace-nowrap">{fmtMoney(o.openValue, cur)}</td>
                  <td className="px-5 py-2.5 text-gray-600 whitespace-nowrap">{fmtMoney(o.weighted, cur)}</td>
                  <td className="px-5 py-2.5 text-gray-600">{o.wonCount}</td>
                  <td className="px-5 py-2.5 font-bold text-gray-900 whitespace-nowrap">{fmtMoney(o.wonValue, cur)}</td>
                  <td className="px-5 py-2.5 text-gray-600">{o.winRate === null ? '—' : `${o.winRate}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Source + service line */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {[
          { title: 'Deals by source', rows: data.bySource, label: (n: string) => n },
          { title: 'Deals by service line', rows: data.byServiceLine, label: (n: string) => n === 'Not set' ? n : serviceTitle(services, n) },
        ].map(({ title, rows, label }) => {
          const max = Math.max(1, ...rows.map((r: any) => r.openValue + r.wonValue));
          return (
            <Card key={title} title={title}>
              <div className="space-y-3">
                {rows.length === 0 && <p className="text-sm text-gray-400">No deals yet</p>}
                {rows.slice(0, 8).map((r: any) => (
                  <div key={r.name}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-semibold text-gray-700 truncate">{label(r.name)}</span>
                      <span className="text-gray-500 whitespace-nowrap">{r.openCount} open · {cur} {fmtCompact(r.openValue)} · won {cur} {fmtCompact(r.wonValue)}</span>
                    </div>
                    <div className="h-2 rounded-full bg-gray-100 overflow-hidden flex gap-[2px]">
                      <div className="h-full rounded-l-full" style={{ width: `${(r.openValue / max) * 100}%`, background: NAVY }} title={`Open ${fmtMoney(r.openValue, cur)}`} />
                      <div className="h-full rounded-r-full" style={{ width: `${(r.wonValue / max) * 100}%`, background: GOLD }} title={`Won ${fmtMoney(r.wonValue, cur)}`} />
                    </div>
                  </div>
                ))}
                {rows.length > 0 && (
                  <div className="flex gap-4 pt-1 text-[10px] text-gray-500">
                    <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: NAVY }} /> Open pipeline</span>
                    <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: GOLD }} /> Won (12m)</span>
                  </div>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Receivables + top clients (finance permission) */}
      {data.receivables && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <Card title="Receivables" action={
            <Link href="/admin/finance/aging" className="text-xs text-primary-500 font-semibold hover:underline flex items-center gap-1">Aging report <ArrowRight size={11} /></Link>
          }>
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary-50 flex items-center justify-center"><Wallet size={17} className="text-primary-400" /></div>
                <div>
                  <p className="text-xl font-bold text-gray-900">{fmtMoney(data.receivables.outstanding, cur)}</p>
                  <p className="text-xs text-gray-400">outstanding from {data.receivables.debtors} client{data.receivables.debtors === 1 ? '' : 's'}</p>
                </div>
              </div>
              <div className="flex items-center justify-between text-sm pt-2 border-t border-gray-50">
                <span className="text-gray-500 flex items-center gap-1"><AlertTriangle size={12} className="text-red-500" /> Overdue</span>
                <span className={`font-bold ${data.receivables.overdue > 0 ? 'text-red-600' : 'text-gray-700'}`}>{fmtMoney(data.receivables.overdue, cur)}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-500 flex items-center gap-1"><CalendarClock size={12} /> Over 30 days late</span>
                <span className="font-semibold text-gray-700">{fmtMoney(data.receivables.overdue30, cur)}</span>
              </div>
            </div>
          </Card>
          <Card title="Top clients by billed revenue (12m)" className="lg:col-span-2">
            {data.topClients.length === 0 ? <p className="text-sm text-gray-400">No issued invoices in the last 12 months</p> : (
              <div className="space-y-2.5">
                {data.topClients.map((c: any) => {
                  const max = data.topClients[0].billed || 1;
                  return (
                    <Link key={c.clientId} href={`/admin/crm/clients/${c.clientId}`} className="block group">
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-semibold text-gray-700 group-hover:text-primary-500 flex items-center gap-1.5 truncate"><Building2 size={11} className="text-gray-300" /> {c.companyName}</span>
                        <span className="font-bold text-gray-800 whitespace-nowrap">{fmtMoney(c.billed, cur)} <span className="font-normal text-gray-400">· {c.invoices} inv</span></span>
                      </div>
                      <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${(c.billed / max) * 100}%`, background: NAVY }} />
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Accounts by lifecycle */}
      {data.clientsByLifecycle?.length > 0 && (
        <Card title="Accounts by lifecycle stage">
          <div className="flex flex-wrap gap-3">
            {data.clientsByLifecycle.map((c: any) => (
              <Link key={c.stage} href="/admin/crm" className="px-4 py-2.5 rounded-xl border border-gray-100 bg-gray-50/50 hover:bg-gray-50">
                <p className="text-lg font-bold text-gray-900">{c.count}</p>
                <p className="text-[11px] font-semibold text-gray-500">{LIFECYCLE_LABELS[c.stage] || c.stage}</p>
              </Link>
            ))}
          </div>
        </Card>
      )}

      <TaskDrawer open={!!taskId} taskId={taskId} onClose={() => setTaskId(null)} />
    </div>
  );
}
