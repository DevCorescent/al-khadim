'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  AlertTriangle, ArrowRight, Briefcase, CalendarDays, ClipboardList, FileText, LogIn, LogOut, MapPin, Receipt, Sun, Timer, UserRound,
} from 'lucide-react';
import { apiError, employeeApi } from '@/lib/employeeAuth';
import { Card, Pill, SectionTitle, fmtDate, fmtTime } from '../_components/ui';
import { Skeleton, Spinner } from '@/components/ui/Loaders';

/** Current position, or null when the browser can't / won't share it (never blocks clocking). */
function getPosition(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  });
}

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function TodayCard() {
  const qc = useQueryClient();
  const now = useClock();
  const { data: t, isLoading } = useQuery({ queryKey: ['ess-today'], queryFn: () => employeeApi().get('/api/employee-portal/today').then((r) => r.data), refetchInterval: 60_000 });
  const [locating, setLocating] = useState(false);

  const clock = useMutation({
    mutationFn: async (dir: 'in' | 'out') => {
      setLocating(true);
      const pos = await getPosition().finally(() => setLocating(false));
      const { data } = await employeeApi().post(`/api/employee-portal/clock-${dir}`, pos ?? {});
      return { data, dir, located: !!pos };
    },
    onSuccess: ({ data, dir, located }) => {
      qc.setQueryData(['ess-today'], data);
      qc.invalidateQueries({ queryKey: ['ess-attendance'] });
      toast.success(`${dir === 'in' ? 'Clocked in' : 'Clocked out'} at ${fmtTime(new Date())}${located ? '' : ' (location unavailable)'}`);
    },
    onError: (e) => toast.error(apiError(e)),
  });

  if (isLoading || !t) return (
    <div role="status" aria-label="Loading today" className="rounded-3xl bg-[#102638] p-5 sm:p-6 space-y-4">
      <div className="space-y-2"><Skeleton className="h-2.5 w-40 opacity-20" /><Skeleton className="h-9 w-28 opacity-20" /></div>
      <div className="grid grid-cols-2 gap-2"><Skeleton className="h-16 rounded-2xl opacity-20" /><Skeleton className="h-16 rounded-2xl opacity-20" /></div>
      <Skeleton className="h-14 rounded-2xl opacity-20" />
      <Skeleton className="h-16 rounded-2xl opacity-20" />
    </div>
  );
  const att = t.attendance;
  const busy = clock.isPending || locating;
  const time = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' });
  const worked = att?.checkIn && !att?.checkOut ? (now.getTime() - new Date(att.checkIn).getTime()) / 3_600_000 : att?.hoursWorked ?? null;

  return (
    <div className="relative overflow-hidden rounded-3xl bg-[#102638] p-5 text-white shadow-[0_30px_60px_-30px_rgba(16,38,56,0.9)] sm:p-6">
      <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-[#C3A16A]/20 blur-3xl" />
      <div className="relative">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#C3A16A]">{fmtDate(t.date, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <p className="mt-1 font-mono text-4xl font-bold tracking-tight">{time}</p>
          </div>
          {t.holiday ? <Pill tone="alert"><Sun size={11} />{t.holiday}</Pill>
            : t.leave ? <Pill tone="alert">On {t.leave.leaveType.toLowerCase()} leave{t.leave.halfDay ? ' (½)' : ''}</Pill>
            : !t.isWorkDay ? <Pill tone="alert">Rest day</Pill> : null}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-2xl bg-white/[0.07] px-3 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-white/50">Shift</p>
            <p className="mt-0.5 font-semibold">{t.shift ? `${t.shift.startTime} – ${t.shift.endTime}` : 'Not set'}</p>
            {t.shift && <p className="truncate text-[11px] text-white/50">{t.shift.name}</p>}
          </div>
          <div className="rounded-2xl bg-white/[0.07] px-3 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-white/50">Site</p>
            <p className="mt-0.5 truncate font-semibold">{t.client?.name || 'Al Khadim'}</p>
            {t.client?.site && <p className="flex items-center gap-1 truncate text-[11px] text-white/50"><MapPin size={10} />{t.client.site}</p>}
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between rounded-2xl bg-white/[0.07] px-4 py-3 text-sm">
          <div><p className="text-[10px] font-semibold uppercase tracking-wide text-white/50">In</p><p className="font-mono font-semibold">{att?.inTime || '--:--'}</p></div>
          <div><p className="text-[10px] font-semibold uppercase tracking-wide text-white/50">Out</p><p className="font-mono font-semibold">{att?.outTime || '--:--'}</p></div>
          <div><p className="text-[10px] font-semibold uppercase tracking-wide text-white/50">Hours</p><p className="font-mono font-semibold">{worked != null ? worked.toFixed(1) : '--'}</p></div>
          {att?.status && <Pill tone="alert">{att.status.replace('_', ' ').toLowerCase()}</Pill>}
        </div>

        {t.canClockIn || t.canClockOut ? (
          <button disabled={busy} onClick={() => clock.mutate(t.canClockOut ? 'out' : 'in')}
            className={`mt-5 flex w-full items-center justify-center gap-3 rounded-2xl py-5 text-lg font-bold transition active:scale-[0.98] disabled:opacity-60 ${t.canClockOut ? 'bg-white text-[#102638]' : 'bg-[#C3A16A] text-[#102638] shadow-[0_18px_36px_-16px_rgba(195,161,106,0.9)]'}`}>
            {busy ? <Spinner size={22} /> : t.canClockOut ? <LogOut size={22} /> : <LogIn size={22} />}
            {locating ? 'Getting location…' : clock.isPending ? 'Saving…' : t.canClockOut ? 'Clock out' : 'Clock in'}
          </button>
        ) : (
          <p className="mt-5 rounded-2xl bg-white/[0.07] py-4 text-center text-sm text-white/70">
            {att?.checkOut ? 'Done for today — see you tomorrow.' : t.leave ? 'Enjoy your leave.' : 'Clocking is not available right now.'}
          </p>
        )}
        <p className="mt-2 text-center text-[11px] text-white/40">Your location is recorded with each clock-in/out when you allow it.</p>
      </div>
    </div>
  );
}

export default function EmployeeDashboard() {
  const year = new Date().getFullYear();
  const { data: me } = useQuery({ queryKey: ['ess-me'], queryFn: () => employeeApi().get('/api/employee-portal/me').then((r) => r.data) });
  const { data: balances } = useQuery({ queryKey: ['ess-balances', year], queryFn: () => employeeApi().get(`/api/employee-portal/leave/balances?year=${year}`).then((r) => r.data) });

  const pending: [string, number, string, any][] = me ? ([
    ['Leave requests awaiting approval', me.pending.leaves, '/employee/leave', CalendarDays],
    ['Timesheets ready to submit', me.pending.timesheetsToSubmit, '/employee/timesheets', ClipboardList],
    ['Timesheets returned for changes', me.pending.rejectedTimesheets, '/employee/timesheets', ClipboardList],
  ] as [string, number, string, any][]).filter(([, n]) => n > 0) : [];
  const c = me?.compliance;
  const docAlert = c && (c.expired > 0 || c.expiring > 0);

  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm text-[#102638]/55">Welcome back,</p>
        {me ? <h1 className="text-2xl font-bold tracking-tight text-[#102638]">{me.firstName}</h1> : <Skeleton className="mt-1 h-7 w-36" />}
        {me && <p className="mt-0.5 text-sm text-[#102638]/55">{me.designation}{me.assignment ? ` · ${me.assignment.clientName}` : ''}</p>}
      </div>

      <TodayCard />

      {docAlert && (
        <Link href="/employee/documents" className="flex items-center gap-3 rounded-3xl border border-[#C3A16A]/60 bg-[#C3A16A]/15 p-4">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#C3A16A] text-[#102638]"><AlertTriangle size={18} /></span>
          <div className="min-w-0 flex-1 text-sm text-[#102638]">
            <p className="font-bold">{c.expired > 0 ? `${c.expired} document${c.expired > 1 ? 's' : ''} expired` : `${c.expiring} document${c.expiring > 1 ? 's' : ''} expiring soon`}</p>
            {c.nextExpiry && <p className="text-xs text-[#102638]/65">{c.nextExpiry.label} {c.nextExpiry.daysLeft < 0 ? `expired ${fmtDate(c.nextExpiry.date)}` : `expires ${fmtDate(c.nextExpiry.date)}`} — upload the renewed copy.</p>}
          </div>
          <ArrowRight size={16} className="text-[#102638]/50" />
        </Link>
      )}

      <Card>
        <SectionTitle action={<Link href="/employee/leave" className="text-xs font-semibold text-[#102638] underline decoration-[#C3A16A] underline-offset-4">Request leave</Link>}>Leave balance {year}</SectionTitle>
        {!balances ? (
          <div aria-hidden className="-mx-1 flex gap-2 overflow-hidden px-1 pb-1">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-[68px] min-w-[112px] rounded-2xl" />)}
          </div>
        ) : (
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {balances.filter((b: any) => b.eligible || b.taken > 0).map((b: any) => (
              <div key={b.policyCode} className="min-w-[112px] rounded-2xl bg-[#F7F5F0] px-3 py-2.5">
                <p className="truncate text-[11px] font-semibold text-[#102638]/55">{b.name}</p>
                <p className="text-xl font-bold text-[#102638]">{b.unlimited ? '∞' : b.available}<span className="ml-1 text-[11px] font-medium text-[#102638]/45">{b.unlimited ? '' : 'days'}</span></p>
                {b.pending > 0 && <p className="text-[10px] font-semibold text-[#7a5f30]">{b.pending} pending</p>}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle>Needs your attention</SectionTitle>
        {!me ? <div aria-hidden className="space-y-2"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-4 w-1/2" /></div> : pending.length === 0 ? <p className="text-sm text-[#102638]/50">You&apos;re all caught up.</p> : (
          <div className="divide-y divide-[#102638]/[0.06]">
            {pending.map(([label, n, href, Icon]) => (
              <Link key={label} href={href} className="flex items-center gap-3 py-2.5 text-sm">
                <Icon size={16} className="text-[#C3A16A]" /><span className="flex-1 text-[#102638]">{label}</span><Pill tone="solid">{n}</Pill>
              </Link>
            ))}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {[['/employee/attendance', Timer, 'Attendance'], ['/employee/timesheets', ClipboardList, 'Work log'], ['/employee/leave', CalendarDays, 'Leave'], ['/employee/payslips', Receipt, 'Payslips'], ['/employee/documents', FileText, 'Documents'], ['/employee/profile', UserRound, 'Profile']].map(([href, Icon, label]: any) => (
          <Link key={href} href={href} className="flex flex-col items-center gap-2 rounded-2xl border border-[#102638]/[0.06] bg-white py-4 text-xs font-semibold text-[#102638]">
            <Icon size={20} className="text-[#C3A16A]" />{label}
          </Link>
        ))}
      </div>

      {me?.manager && (
        <Card className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-2xl bg-[#F7F5F0] text-[#C3A16A]"><Briefcase size={18} /></span>
          <div className="min-w-0 flex-1 text-sm">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#102638]/45">Your manager</p>
            <p className="font-semibold text-[#102638]">{me.manager.name}{me.manager.designation ? <span className="font-normal text-[#102638]/55"> · {me.manager.designation}</span> : null}</p>
          </div>
          {me.manager.phone && <a href={`tel:${me.manager.phone}`} className="rounded-full bg-[#102638] px-3 py-1.5 text-xs font-semibold text-white">Call</a>}
        </Card>
      )}
    </div>
  );
}
