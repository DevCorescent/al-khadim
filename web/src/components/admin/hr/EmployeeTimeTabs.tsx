'use client';
/** Read-only summaries of attendance / timesheets / leave / payroll (those modules own their write UIs). */
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, CalendarCheck, Clock, Plane, Wallet } from 'lucide-react';
import api from '@/lib/api';
import { Skeleton, StatSkeleton, TableSkeleton } from '@/components/ui/Loaders';
import { Card, Empty, Kpi, fmtDate, humanize, money } from './EmployeeUi';

const STATUS_TONE: Record<string, string> = {
  PRESENT: 'bg-emerald-50 text-emerald-700', ABSENT: 'bg-red-50 text-red-700', LATE: 'bg-amber-50 text-amber-700', HALF_DAY: 'bg-amber-50 text-amber-700',
  APPROVED: 'bg-emerald-50 text-emerald-700', PAID: 'bg-emerald-50 text-emerald-700', REJECTED: 'bg-red-50 text-red-700', PENDING: 'bg-amber-50 text-amber-700',
  SUBMITTED: 'bg-sky-50 text-sky-700', CLIENT_APPROVED: 'bg-indigo-50 text-indigo-700', INVOICED: 'bg-primary-50 text-primary-600', DRAFT: 'bg-gray-100 text-gray-500',
  PROCESSED: 'bg-sky-50 text-sky-700', CANCELLED: 'bg-gray-100 text-gray-500',
};
const Pill = ({ s }: { s: string }) => <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_TONE[String(s).toUpperCase()] || 'bg-gray-100 text-gray-500'}`}>{humanize(s)}</span>;
const time = (d?: string | null) => (d ? new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '—');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function OpenLink({ href, label }: { href: string; label: string }) {
  return <Link href={href} className="inline-flex items-center gap-1 text-xs font-semibold text-primary-500 hover:underline">{label} <ArrowUpRight size={12} /></Link>;
}

export default function EmployeeTimeTab({ employee, section }: { employee: any; section: 'Attendance' | 'Timesheets' | 'Leave' | 'Payroll' }) {
  const { data, isLoading } = useQuery({
    queryKey: ['employee-time', employee.id],
    queryFn: () => api.get(`/employees/${employee.id}/time-summary`).then((r) => r.data),
  });
  if (isLoading) return (
    <div className="space-y-5" aria-busy>
      <StatSkeleton count={4} />
      <Skeleton className="h-11 rounded-xl" />
      <TableSkeleton rows={5} cols={5} />
    </div>
  );
  if (!data) return <Empty title="Could not load data" />;
  const cur = employee.currency || 'AED';
  const q = `?employeeId=${employee.id}`;

  if (section === 'Attendance') {
    const s = data.attendance.last30;
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Kpi label="Present (30d)" value={s.present} tone="green" icon={CalendarCheck} />
          <Kpi label="Absent" value={s.absent} tone="red" />
          <Kpi label="Late" value={s.late} tone="gold" />
          <Kpi label="Half days" value={s.halfDay} tone="slate" />
          <Kpi label="Hours" value={s.hours} tone="navy" icon={Clock} />
          <Kpi label="Overtime" value={s.overtime} tone="gold" />
        </div>
        <Card title="Recent attendance" action={<OpenLink href={`/admin/attendance${q}`} label="Open attendance" />} bodyClass="p-0">
          {data.attendance.recent.length === 0 ? <div className="p-5"><Empty title="No attendance recorded in the last 90 days" /></div> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50/70 text-left text-[11px] uppercase tracking-wide text-gray-400">
                  <tr><th className="px-5 py-2">Date</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">In</th><th className="px-3 py-2">Out</th><th className="px-3 py-2">Hours</th><th className="px-3 py-2">OT</th><th className="px-3 py-2">Late</th></tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {data.attendance.recent.map((a: any) => (
                    <tr key={a.id}><td className="px-5 py-2">{fmtDate(a.date)}</td><td className="px-3 py-2"><Pill s={a.status} /></td><td className="px-3 py-2">{time(a.checkIn)}</td><td className="px-3 py-2">{time(a.checkOut)}</td><td className="px-3 py-2">{a.hoursWorked ?? '—'}</td><td className="px-3 py-2">{a.overtime || '—'}</td><td className="px-3 py-2">{a.lateMinutes ? `${a.lateMinutes}m` : '—'}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    );
  }

  if (section === 'Timesheets') {
    const ts = data.timesheets;
    return (
      <Card title="Timesheets" icon={Clock} action={<OpenLink href={`/admin/timesheets${q}`} label="Open timesheets" />} bodyClass="p-0">
        {ts.length === 0 ? <div className="p-5"><Empty title="No timesheets yet" /></div> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50/70 text-left text-[11px] uppercase tracking-wide text-gray-400">
                <tr><th className="px-5 py-2">Period</th><th className="px-3 py-2">Client</th><th className="px-3 py-2">Days</th><th className="px-3 py-2">Regular</th><th className="px-3 py-2">OT</th><th className="px-3 py-2">Total</th><th className="px-3 py-2">Status</th></tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {ts.map((t: any) => (
                  <tr key={t.id}><td className="px-5 py-2 whitespace-nowrap">{fmtDate(t.periodStart)} – {fmtDate(t.periodEnd)}</td><td className="px-3 py-2">{t.client?.companyName || '—'}</td><td className="px-3 py-2">{t.daysWorked}</td><td className="px-3 py-2">{t.regularHours}</td><td className="px-3 py-2">{t.overtimeHours}</td><td className="px-3 py-2 font-semibold">{t.totalHours}</td><td className="px-3 py-2"><Pill s={t.status} /></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    );
  }

  if (section === 'Leave') {
    const l = data.leave;
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Kpi label="Taken this year" value={`${l.takenThisYear} d`} icon={Plane} tone="gold" />
          <Kpi label="Pending requests" value={l.pending} tone="slate" />
          {l.balances.slice(0, 2).map((b: any) => (
            <Kpi key={b.id} label={`${humanize(b.policyCode)} balance`} value={`${Math.round((b.entitled + b.carried + b.adjusted - b.taken) * 10) / 10} d`} sub={`${b.entitled} entitled · ${b.taken} taken`} tone="navy" />
          ))}
        </div>
        {l.balances.length > 2 && (
          <div className="flex flex-wrap gap-2">
            {l.balances.slice(2).map((b: any) => <span key={b.id} className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-gray-600 ring-1 ring-gray-100">{humanize(b.policyCode)}: {Math.round((b.entitled + b.carried + b.adjusted - b.taken) * 10) / 10} d left</span>)}
          </div>
        )}
        <Card title="Leave history" action={<OpenLink href={`/admin/leave${q}`} label="Open leave" />} bodyClass="p-0">
          {l.recent.length === 0 ? <div className="p-5"><Empty title="No leave requests" /></div> : (
            <ul className="divide-y divide-gray-50">
              {l.recent.map((x: any) => (
                <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-sm">
                  <div><span className="font-semibold text-gray-800">{humanize(x.leaveType)}</span> <span className="text-gray-400">· {x.days} day{x.days === 1 ? '' : 's'}{x.halfDay ? ' (half)' : ''}</span>
                    <p className="text-xs text-gray-400">{fmtDate(x.startDate)} – {fmtDate(x.endDate)}{x.reason ? ` · ${x.reason}` : ''}</p></div>
                  <Pill s={x.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    );
  }

  const p = data.payroll;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Kpi label="YTD gross" value={money(p.ytdGross, cur)} icon={Wallet} tone="navy" />
        <Kpi label="YTD net" value={money(p.ytdNet, cur)} tone="gold" />
        <Kpi label="Monthly package" value={money(employee.pay.totalPackage, cur)} tone="slate" />
      </div>
      <Card title="Payroll runs" action={<OpenLink href={`/admin/payroll${q}`} label="Open payroll" />} bodyClass="p-0">
        {p.recent.length === 0 ? <div className="p-5"><Empty title="No payroll records yet" /></div> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50/70 text-left text-[11px] uppercase tracking-wide text-gray-400">
                <tr><th className="px-5 py-2">Period</th><th className="px-3 py-2 text-right">Basic</th><th className="px-3 py-2 text-right">Allowances</th><th className="px-3 py-2 text-right">OT</th><th className="px-3 py-2 text-right">Deductions</th><th className="px-3 py-2 text-right">Net</th><th className="px-3 py-2">Status</th></tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {p.recent.map((r: any) => (
                  <tr key={r.id}><td className="px-5 py-2">{MONTHS[r.month - 1]} {r.year}</td><td className="px-3 py-2 text-right">{money(r.basicSalary, r.currency)}</td><td className="px-3 py-2 text-right">{money(r.allowances, r.currency)}</td><td className="px-3 py-2 text-right">{money(r.overtime, r.currency)}</td><td className="px-3 py-2 text-right text-red-600">{r.deductions ? `−${money(r.deductions, r.currency)}` : '—'}</td><td className="px-3 py-2 text-right font-bold">{money(r.netSalary, r.currency)}</td><td className="px-3 py-2"><Pill s={r.status} /></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
