'use client';
import { useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { LoadingOverlay } from '@/components/ui/Loaders';
import { ChevronLeft, ChevronRight, MapPin, Timer } from 'lucide-react';
import { employeeApi } from '@/lib/employeeAuth';
import { Card, Empty, MONTHS, PageHeader, RowsSkeleton, StatusPill, TilesSkeleton, fmtDate } from '../_components/ui';

export default function AttendancePage() {
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() + 1 });
  const shift = (d: number) => setYm(({ y, m }) => {
    const t = m + d;
    return t < 1 ? { y: y - 1, m: 12 } : t > 12 ? { y: y + 1, m: 1 } : { y, m: t };
  });
  const isCurrent = ym.y === now.getFullYear() && ym.m === now.getMonth() + 1;
  const { data, isLoading, isPlaceholderData } = useQuery({
    queryKey: ['ess-attendance', ym.y, ym.m],
    queryFn: () => employeeApi().get(`/api/employee-portal/attendance?year=${ym.y}&month=${ym.m}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });

  return (
    <div>
      <PageHeader title="Attendance" subtitle="Your clock-ins, hours and overtime" />
      <div className="mb-4 flex items-center justify-between rounded-full border border-[#102638]/10 bg-white p-1">
        <button onClick={() => shift(-1)} className="grid h-9 w-9 place-items-center rounded-full text-[#102638] hover:bg-[#F7F5F0]"><ChevronLeft size={18} /></button>
        <p className="text-sm font-bold text-[#102638]">{MONTHS[ym.m - 1]} {ym.y}</p>
        <button disabled={isCurrent} onClick={() => shift(1)} className="grid h-9 w-9 place-items-center rounded-full text-[#102638] hover:bg-[#F7F5F0] disabled:opacity-30"><ChevronRight size={18} /></button>
      </div>

      {isLoading || !data ? (
        <>
          <TilesSkeleton count={6} className="mb-4 grid-cols-3 sm:grid-cols-6" />
          <RowsSkeleton rows={6} />
        </>
      ) : (
        <LoadingOverlay show={isPlaceholderData} label="Loading month…">
          <div className="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
            {[['Present', data.totals.present], ['Late', data.totals.late], ['Absent', data.totals.absent], ['Leave', data.totals.onLeave], ['Hours', data.totals.hours], ['Overtime', data.totals.overtime]].map(([l, v]) => (
              <div key={l} className="rounded-2xl border border-[#102638]/[0.06] bg-white px-3 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[#102638]/45">{l}</p>
                <p className="text-lg font-bold text-[#102638]">{v}</p>
              </div>
            ))}
          </div>
          <Card className="p-0 sm:p-0">
            {data.data.length === 0 ? <Empty icon={Timer} title="No attendance this month" hint="Clock in from the Home tab when you start work." /> : (
              <ul className="divide-y divide-[#102638]/[0.06]">
                {data.data.map((r: any) => (
                  <li key={r.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="w-12 shrink-0 text-center">
                      <p className="text-[10px] font-semibold uppercase text-[#102638]/45">{fmtDate(r.day, { weekday: 'short' })}</p>
                      <p className="text-lg font-bold leading-none text-[#102638]">{Number(r.day.slice(8, 10))}</p>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-sm font-semibold text-[#102638]">{r.inTime || '--:--'} → {r.outTime || '--:--'}</p>
                      <p className="flex items-center gap-1.5 text-[11px] text-[#102638]/50">
                        {r.hoursWorked ? `${r.hoursWorked}h` : ''}{r.overtime ? ` · OT ${r.overtime}h` : ''}{r.lateMinutes ? ` · ${r.lateMinutes}m late` : ''}
                        {r.checkInLat != null && <MapPin size={10} className="text-[#C3A16A]" />}
                      </p>
                    </div>
                    <StatusPill status={r.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {data.holidays.length > 0 && (
            <p className="mt-3 text-xs text-[#102638]/50">Public holidays: {data.holidays.map((h: any) => `${fmtDate(h.date, { day: 'numeric', month: 'short' })} ${h.name}`).join(' · ')}</p>
          )}
        </LoadingOverlay>
      )}
    </div>
  );
}
