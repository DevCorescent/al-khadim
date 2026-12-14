'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart, Bar, ComposedChart, Line, AreaChart, Area, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts';
import {
  Users, UserPlus, UserMinus, Plane, UserX, ClipboardCheck, Wallet, Package, ShieldCheck, FileWarning, CalendarClock,
  AlertTriangle, ChevronRight, Clock, CalendarDays, Briefcase, Receipt,
} from 'lucide-react';
import api from '@/lib/api';
import { PageSkeleton } from '@/components/ui/Loaders';
import {
  CHART_COLORS, Card, DocStateChip, Empty, Kpi, fmtDate, humanize, money,
} from '@/components/admin/hr/EmployeeUi';

const QUICK_LINKS = [
  { href: '/admin/employees', label: 'Employees', icon: Users },
  { href: '/admin/hr/compliance', label: 'Compliance centre', icon: ShieldCheck },
  { href: '/admin/hr/assets', label: 'Assets register', icon: Package },
  { href: '/admin/attendance', label: 'Attendance', icon: Clock },
  { href: '/admin/timesheets', label: 'Timesheets', icon: ClipboardCheck },
  { href: '/admin/leave', label: 'Leave', icon: CalendarDays },
  { href: '/admin/payroll', label: 'Payroll', icon: Receipt },
];

const tooltipStyle = { borderRadius: 12, border: '1px solid #EEF1F4', fontSize: 12 };

function MiniList({ items, empty, render }: { items: any[]; empty: string; render: (i: any) => React.ReactNode }) {
  if (!items?.length) return <p className="py-6 text-center text-xs text-gray-400">{empty}</p>;
  return <ul className="divide-y divide-gray-50">{items.map(render)}</ul>;
}

const daysTone = (d: number) => (d <= 7 ? 'bg-red-50 text-red-700' : d <= 14 ? 'bg-amber-50 text-amber-700' : 'bg-gray-100 text-gray-600');

export default function HrDashboardPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['hr-dashboard'],
    queryFn: () => api.get('/hr/dashboard').then((r) => r.data),
  });

  if (isLoading) return <div className="min-h-full bg-gray-50 px-4 py-5 sm:px-6"><PageSkeleton variant="dashboard" /></div>;
  if (error || !data) return <div className="p-8 text-sm text-red-500">Failed to load the HR dashboard.</div>;

  const { headcount, movement, today, compliance, contractsEnding, probationEnding, cases, assets, payroll, timesheetsPending } = data;
  const k = compliance.kpis;

  return (
    <div className="min-h-full bg-gray-50 px-4 py-5 sm:px-6">
      {/* Header */}
      <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-amber-600">Human resources</p>
          <h1 className="text-2xl font-bold tracking-tight text-gray-900">HR overview</h1>
          <p className="mt-0.5 text-sm text-gray-500">Workforce, compliance and movement at a glance.</p>
        </div>
        <div className="flex flex-wrap gap-1.5" data-tour="hr-quick-links">
          {QUICK_LINKS.map((l) => (
            <Link key={l.href} href={l.href}
              className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-600 transition hover:border-primary-200 hover:text-primary-500">
              <l.icon size={13} className="text-amber-600" /> {l.label}
            </Link>
          ))}
        </div>
      </div>

      {/* KPIs */}
      <div data-tour="hr-kpis" className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Kpi label="Active headcount" value={headcount.active} sub={`${headcount.outsourced} outsourced · ${headcount.internal} internal`} icon={Users} />
        <Kpi label="Joiners (month)" value={movement.joiners.length} icon={UserPlus} tone="green" />
        <Kpi label="Leavers (month)" value={movement.leavers.length} icon={UserMinus} tone="slate" />
        <Kpi label="On leave today" value={today.onLeave.length} icon={Plane} tone="gold" />
        <Kpi label="Absent today" value={today.absent} sub={`${today.late} late · ${today.notMarked} not marked`} icon={UserX} tone={today.absent ? 'red' : 'slate'} />
        <Link href="/admin/timesheets?status=SUBMITTED" className="block transition hover:opacity-90">
          <Kpi label="Timesheets to approve" value={timesheetsPending} sub="Submitted / client-approved" icon={ClipboardCheck} tone={timesheetsPending ? 'gold' : 'slate'} />
        </Link>
        <Kpi label="Payroll this month" value={money(payroll.thisMonthGross)} sub={`Package ${money(payroll.monthlyPackage)}/mo`} icon={Wallet} />
        <Kpi label="Assets issued" value={money(assets.value)} sub={`${assets.issued} items · ${assets.overdue} overdue`} icon={Package} tone={assets.overdue ? 'red' : 'navy'} />
      </div>

      {/* Charts row 1 */}
      <div data-tour="hr-charts" className="mb-5 grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card title="Headcount by client" icon={Briefcase} className="xl:col-span-2">
          {headcount.byClient.length ? (
            <ResponsiveContainer width="100%" height={Math.max(200, headcount.byClient.length * 30)}>
              <BarChart data={headcount.byClient} layout="vertical" margin={{ left: 10, right: 20 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#F1F3F5" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} />
                <YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: '#F8FAFC' }} />
                <Bar dataKey="value" name="Employees" fill="#102638" radius={[0, 6, 6, 0]} barSize={16} />
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty icon={Briefcase} title="No active staff yet" />}
        </Card>
        <Card title="Nationality mix" icon={Users}>
          {headcount.byNationality.length ? (
            <>
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie data={headcount.byNationality} dataKey="value" nameKey="name" innerRadius={52} outerRadius={82} paddingAngle={2}>
                    {headcount.byNationality.map((_: any, i: number) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} />
                </PieChart>
              </ResponsiveContainer>
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                {headcount.byNationality.map((n: any, i: number) => (
                  <span key={n.name} className="flex items-center gap-1.5 text-[11px] text-gray-600">
                    <span className="h-2 w-2 rounded-full" style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />
                    {n.name} <span className="font-semibold text-gray-900">{n.value}</span>
                  </span>
                ))}
              </div>
            </>
          ) : <Empty icon={Users} title="No nationality data" />}
        </Card>
      </div>

      {/* Charts row 2 */}
      <div className="mb-5 grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card title="Movement — last 6 months" icon={UserPlus}>
          <ResponsiveContainer width="100%" height={230}>
            <ComposedChart data={movement.months}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F3F5" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} />
              <YAxis yAxisId="l" allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} />
              <YAxis yAxisId="r" orientation="right" allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar yAxisId="l" dataKey="joiners" name="Joiners" fill="#C3A16A" radius={[4, 4, 0, 0]} barSize={14} />
              <Bar yAxisId="l" dataKey="leavers" name="Leavers" fill="#9AACBE" radius={[4, 4, 0, 0]} barSize={14} />
              <Line yAxisId="r" type="monotone" dataKey="headcount" name="Headcount" stroke="#102638" strokeWidth={2} dot={{ r: 3 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </Card>
        <Card title="Headcount by department" icon={Briefcase}>
          {headcount.byDepartment.length ? (
            <ResponsiveContainer width="100%" height={230}>
              <BarChart data={headcount.byDepartment}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F3F5" />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#94A3B8' }} interval={0} angle={-20} textAnchor="end" height={50} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: '#F8FAFC' }} />
                <Bar dataKey="value" name="Employees" radius={[6, 6, 0, 0]} barSize={22}>
                  {headcount.byDepartment.map((_: any, i: number) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty icon={Briefcase} title="No departments recorded" />}
        </Card>
        <Card title="Payroll cost trend (gross)" icon={Wallet}>
          <ResponsiveContainer width="100%" height={230}>
            <AreaChart data={movement.months}>
              <defs>
                <linearGradient id="hrPay" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#C3A16A" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#C3A16A" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F3F5" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} />
              <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : v)} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: any) => money(Number(v))} />
              <Area type="monotone" dataKey="payroll" name="Gross payroll" stroke="#8A6D42" strokeWidth={2} fill="url(#hrPay)" />
            </AreaChart>
          </ResponsiveContainer>
        </Card>
      </div>

      {/* Compliance */}
      <Card title="Document compliance" icon={ShieldCheck} className="mb-5"
        action={<Link href="/admin/hr/compliance" className="flex items-center gap-0.5 text-xs font-semibold text-primary-500 hover:underline">Compliance centre <ChevronRight size={13} /></Link>}>
        <div className="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {[
            ['Expired', k.expired, 'text-red-600'],
            ['≤ 30 days', k.d30, 'text-amber-600'],
            ['≤ 60 days', k.d60, 'text-amber-500'],
            ['≤ 90 days', k.d90, 'text-gray-700'],
            ['Missing', k.missing, 'text-gray-700'],
            ['Avg. score', `${k.avgScore}%`, 'text-primary-500'],
          ].map(([label, v, cls]) => (
            <div key={label as string} className="rounded-xl bg-gray-50 px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">{label}</p>
              <p className={`text-lg font-bold ${cls}`}>{v}</p>
            </div>
          ))}
        </div>
        {compliance.top.length ? (
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-left text-[11px] uppercase tracking-wide text-gray-400">
                  <th className="px-5 py-2 font-semibold">Employee</th>
                  <th className="px-3 py-2 font-semibold">Document</th>
                  <th className="px-3 py-2 font-semibold">Client</th>
                  <th className="px-3 py-2 font-semibold">Expiry</th>
                  <th className="px-5 py-2 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {compliance.top.map((i: any) => (
                  <tr key={`${i.employeeId}-${i.key}`} className="hover:bg-gray-50/60">
                    <td className="px-5 py-2">
                      <Link href={`/admin/employees/${i.employeeId}?tab=Documents`} className="font-semibold text-gray-900 hover:text-primary-500">{i.name}</Link>
                      <span className="ml-1.5 text-[11px] text-gray-400">{i.employeeCode}</span>
                    </td>
                    <td className="px-3 py-2 text-gray-700">{i.label}</td>
                    <td className="px-3 py-2 text-gray-500">{i.client || '—'}</td>
                    <td className="px-3 py-2 text-gray-700">{fmtDate(i.expiry)}</td>
                    <td className="px-5 py-2 text-right"><DocStateChip state={i.state} daysLeft={i.daysLeft} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty icon={ShieldCheck} title="Nothing expiring in the next 90 days" hint="All tracked documents are in date." />}
      </Card>

      {/* Lists */}
      <div data-tour="hr-watchlists" className="mb-5 grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-3">
        <Card title="Contracts ending (30 days)" icon={CalendarClock} bodyClass="px-5 py-2">
          <MiniList items={contractsEnding} empty="No contracts end in the next 30 days." render={(e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <Link href={`/admin/employees/${e.id}`} className="block truncate text-sm font-semibold text-gray-900 hover:text-primary-500">{e.name}</Link>
                <p className="truncate text-[11px] text-gray-400">{e.employeeId} · {e.designation}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-xs text-gray-600">{fmtDate(e.date)}</p>
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${daysTone(e.daysLeft)}`}>{e.daysLeft}d</span>
              </div>
            </li>
          )} />
        </Card>
        <Card title="Probation ending (30 days)" icon={Clock} bodyClass="px-5 py-2">
          <MiniList items={probationEnding} empty="No probation periods end in the next 30 days." render={(e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <Link href={`/admin/employees/${e.id}`} className="block truncate text-sm font-semibold text-gray-900 hover:text-primary-500">{e.name}</Link>
                <p className="truncate text-[11px] text-gray-400">{e.employeeId} · {e.designation}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-xs text-gray-600">{fmtDate(e.date)}</p>
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${daysTone(e.daysLeft)}`}>{e.daysLeft}d</span>
              </div>
            </li>
          )} />
        </Card>
        <Card title={`Open cases (${cases.open})`} icon={AlertTriangle} bodyClass="px-5 py-2"
          action={cases.warnings ? <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-600">{cases.warnings} warnings</span> : undefined}>
          <MiniList items={cases.recent} empty="No open cases." render={(c) => (
            <li key={c.id} className="flex items-start justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-gray-900">{c.title}</p>
                <Link href={`/admin/employees/${c.employeeId}?tab=Performance`} className="text-[11px] text-gray-400 hover:text-primary-500">{c.name} · {fmtDate(c.date)}</Link>
              </div>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${c.type === 'COMMENDATION' ? 'bg-emerald-50 text-emerald-700' : c.severity === 'HIGH' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'}`}>{humanize(c.type)}</span>
            </li>
          )} />
        </Card>
        <Card title="On leave today" icon={Plane} bodyClass="px-5 py-2">
          <MiniList items={today.onLeave} empty="Nobody is on approved leave today." render={(l) => (
            <li key={l.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <Link href={`/admin/employees/${l.id}`} className="block truncate text-sm font-semibold text-gray-900 hover:text-primary-500">{l.name}</Link>
                <p className="text-[11px] text-gray-400">{l.employeeId} · {humanize(l.leaveType)}</p>
              </div>
              <span className="shrink-0 text-xs text-gray-500">until {fmtDate(l.until)}</span>
            </li>
          )} />
        </Card>
        <Card title="Joiners this month" icon={UserPlus} bodyClass="px-5 py-2">
          <MiniList items={movement.joiners} empty="No joiners this month." render={(e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <Link href={`/admin/employees/${e.id}`} className="block truncate text-sm font-semibold text-gray-900 hover:text-primary-500">{e.name}</Link>
                <p className="truncate text-[11px] text-gray-400">{e.employeeId} · {e.designation}</p>
              </div>
              <span className="shrink-0 text-xs text-gray-500">{fmtDate(e.date)}</span>
            </li>
          )} />
        </Card>
        <Card title="Leavers this month" icon={UserMinus} bodyClass="px-5 py-2">
          <MiniList items={movement.leavers} empty="No leavers this month." render={(e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <Link href={`/admin/employees/${e.id}`} className="block truncate text-sm font-semibold text-gray-900 hover:text-primary-500">{e.name}</Link>
                <p className="truncate text-[11px] text-gray-400">{e.employeeId} · {e.designation}</p>
              </div>
              <span className="shrink-0 text-xs text-gray-500">{fmtDate(e.date)}</span>
            </li>
          )} />
        </Card>
      </div>

      {k.expired > 0 && (
        <Link href="/admin/hr/compliance" className="flex items-center gap-2 rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          <FileWarning size={16} /> {k.expired} compliance item{k.expired === 1 ? ' has' : 's have'} expired — review the renewals queue.
          <ChevronRight size={14} className="ml-auto" />
        </Link>
      )}
    </div>
  );
}
