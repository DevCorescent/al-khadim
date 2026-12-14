'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { ChevronDown, ClipboardList, Send } from 'lucide-react';
import { apiError, employeeApi } from '@/lib/employeeAuth';
import { Skeleton, Spinner } from '@/components/ui/Loaders';
import { Card, Empty, PageHeader, Pill, RowsSkeleton, SectionTitle, StatusPill, btnGold, btnPrimary, fmtDate, input, label, todayKey } from '../_components/ui';

const api = () => employeeApi();

function WorkLogForm() {
  const qc = useQueryClient();
  const [f, setF] = useState({ date: todayKey(), hours: '8', overtimeHours: '', task: '', description: '', location: '' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const save = useMutation({
    mutationFn: () => api().post('/api/employee-portal/work-logs', f).then((r) => r.data),
    onSuccess: (ts) => {
      toast.success(`Saved — ${ts.totalHours}h on this timesheet`);
      qc.invalidateQueries({ queryKey: ['ess-timesheets'] });
      qc.setQueryData(['ess-timesheet', ts.id], ts);
      setF((p) => ({ ...p, task: '', description: '' }));
    },
    onError: (e) => toast.error(apiError(e)),
  });
  return (
    <Card>
      <SectionTitle>Log a work day</SectionTitle>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="col-span-2 sm:col-span-1"><label className={label}>Date</label><input type="date" max={todayKey()} required value={f.date} onChange={set('date')} className={input} /></div>
          <div><label className={label}>Hours</label><input type="number" inputMode="decimal" min={0} max={24} step={0.25} required value={f.hours} onChange={set('hours')} className={input} /></div>
          <div><label className={label}>Overtime</label><input type="number" inputMode="decimal" min={0} max={24} step={0.25} value={f.overtimeHours} onChange={set('overtimeHours')} placeholder="0" className={input} /></div>
        </div>
        <div><label className={label}>Task</label><input value={f.task} maxLength={200} onChange={set('task')} placeholder="e.g. Warehouse receiving" className={input} /></div>
        <div><label className={label}>Notes</label><textarea rows={2} value={f.description} maxLength={2000} onChange={set('description')} placeholder="What did you work on?" className={`${input} resize-none`} /></div>
        <div><label className={label}>Location</label><input value={f.location} maxLength={200} onChange={set('location')} placeholder="Site / area" className={input} /></div>
        <button disabled={save.isPending} className={`${btnPrimary} w-full`}>{save.isPending ? <><Spinner size={15} onDark /> Saving…</> : 'Save work log'}</button>
        <p className="text-center text-[11px] text-[#102638]/45">Saving the same date again updates that day.</p>
      </form>
    </Card>
  );
}

function TimesheetDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const { data: ts, isLoading } = useQuery({ queryKey: ['ess-timesheet', id], queryFn: () => api().get(`/api/employee-portal/timesheets/${id}`).then((r) => r.data) });
  const submit = useMutation({
    mutationFn: () => api().post(`/api/employee-portal/timesheets/${id}/submit`).then((r) => r.data),
    onSuccess: (d) => { qc.setQueryData(['ess-timesheet', id], d); qc.invalidateQueries({ queryKey: ['ess-timesheets'] }); qc.invalidateQueries({ queryKey: ['ess-me'] }); toast.success('Timesheet submitted for approval'); },
    onError: (e) => toast.error(apiError(e)),
  });
  if (isLoading || !ts) return (
    <div aria-busy className="space-y-1.5 border-t border-[#102638]/[0.06] px-4 pb-4 pt-3">
      {[0, 1, 2].map((i) => <Skeleton key={i} className="h-11 rounded-2xl" />)}
    </div>
  );
  const logged = ts.days.filter((d: any) => d.entry || d.attendance);
  return (
    <div className="border-t border-[#102638]/[0.06] px-4 pb-4 pt-3">
      {ts.rejectReason && <p className="mb-3 rounded-2xl bg-[#C3A16A]/15 px-3 py-2 text-xs text-[#102638]"><b>Returned:</b> {ts.rejectReason}</p>}
      {logged.length === 0 ? <p className="py-3 text-sm text-[#102638]/50">No days logged yet.</p> : (
        <ul className="space-y-1.5">
          {logged.map((d: any) => (
            <li key={d.date} className="flex items-start gap-3 rounded-2xl bg-[#F7F5F0] px-3 py-2 text-sm">
              <span className="w-16 shrink-0 text-xs font-semibold text-[#102638]/60">{fmtDate(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-[#102638]">{d.entry ? `${d.entry.hours}h${d.entry.overtimeHours ? ` + ${d.entry.overtimeHours}h OT` : ''}` : '—'}{d.entry?.task ? <span className="font-normal text-[#102638]/60"> · {d.entry.task}</span> : null}</p>
                {d.attendance && <p className="text-[11px] text-[#102638]/45">Clocked {d.attendance.inTime || '--'} → {d.attendance.outTime || '--'}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {ts.editable && (
        <button disabled={submit.isPending || ts.totalHours <= 0} onClick={() => submit.mutate()} className={`${btnGold} mt-3 w-full`}>
          {submit.isPending ? <Spinner size={15} /> : <Send size={15} />} {submit.isPending ? 'Submitting…' : `Submit ${ts.totalHours}h for approval`}
        </button>
      )}
    </div>
  );
}

export default function TimesheetsPage() {
  const [open, setOpen] = useState<string | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ['ess-timesheets'], queryFn: () => api().get('/api/employee-portal/timesheets').then((r) => r.data) });
  return (
    <div className="space-y-5">
      <PageHeader title="Work log" subtitle="Log your daily hours and submit your timesheet" />
      <WorkLogForm />
      <div>
        <SectionTitle>My timesheets</SectionTitle>
        {isLoading ? <RowsSkeleton rows={3} /> : !data?.data?.length ? (
          <Card><Empty icon={ClipboardList} title="No timesheets yet" hint="Your first work log creates this month's timesheet." /></Card>
        ) : (
          <div className="space-y-2">
            {data.data.map((t: any) => (
              <Card key={t.id} className="p-0 sm:p-0">
                <button onClick={() => setOpen(open === t.id ? null : t.id)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#102638]">{t.period}</p>
                    <p className="text-xs text-[#102638]/50">{t.totalHours}h{t.overtimeHours ? ` · ${t.overtimeHours}h OT` : ''}{t.clientName ? ` · ${t.clientName}` : ''}</p>
                  </div>
                  {t.status === 'REJECTED' ? <Pill tone="alert">Returned</Pill> : <StatusPill status={t.status} />}
                  <ChevronDown size={16} className={`text-[#102638]/40 transition ${open === t.id ? 'rotate-180' : ''}`} />
                </button>
                {open === t.id && <TimesheetDetail id={t.id} />}
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
