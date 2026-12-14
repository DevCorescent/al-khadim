'use client';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { AlertTriangle, CalendarDays, CalendarPlus, X } from 'lucide-react';
import { apiError, employeeApi } from '@/lib/employeeAuth';
import { Spinner } from '@/components/ui/Loaders';
import { Card, Empty, PageHeader, RowsSkeleton, SectionTitle, StatusPill, TilesSkeleton, btnGhost, btnPrimary, fmtDate, input, label, todayKey } from '../_components/ui';

const api = () => employeeApi();

function RequestForm({ balances, onDone }: { balances: any[]; onDone: () => void }) {
  const qc = useQueryClient();
  const types = balances.filter((b) => b.eligible);
  const [f, setF] = useState({ leaveType: types[0]?.policyCode || '', startDate: todayKey(), endDate: todayKey(), halfDay: false, reason: '' });
  const [check, setCheck] = useState<any>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!f.leaveType || !f.startDate || (!f.halfDay && (!f.endDate || f.endDate < f.startDate))) { setCheck(null); return; }
    let cancelled = false;
    setChecking(true);
    const t = setTimeout(() => {
      api().post('/api/employee-portal/leave/check', f)
        .then((r) => { if (!cancelled) setCheck(r.data); })
        .catch((e) => { if (!cancelled) setCheck({ error: apiError(e) }); })
        .finally(() => { if (!cancelled) setChecking(false); });
    }, 350);
    return () => { cancelled = true; clearTimeout(t); };
  }, [f.leaveType, f.startDate, f.endDate, f.halfDay]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = useMutation({
    mutationFn: () => api().post('/api/employee-portal/leave', f),
    onSuccess: () => {
      toast.success('Leave request sent for approval');
      qc.invalidateQueries({ queryKey: ['ess-leaves'] });
      qc.invalidateQueries({ queryKey: ['ess-balances'] });
      qc.invalidateQueries({ queryKey: ['ess-me'] });
      onDone();
    },
    onError: (e) => toast.error(apiError(e)),
  });

  const blocked = !check || check.error || check.days <= 0 || check.overlaps?.length || check.insufficient || !check.eligible;
  return (
    <Card>
      <SectionTitle action={<button onClick={onDone} className="grid h-8 w-8 place-items-center rounded-full bg-[#F7F5F0] text-[#102638]"><X size={15} /></button>}>New leave request</SectionTitle>
      <form onSubmit={(e) => { e.preventDefault(); submit.mutate(); }} className="space-y-3">
        <div>
          <label className={label}>Leave type</label>
          <select value={f.leaveType} onChange={(e) => setF({ ...f, leaveType: e.target.value })} className={input}>
            {types.map((b) => <option key={b.policyCode} value={b.policyCode}>{b.name}{b.unlimited ? '' : ` — ${b.available} day(s) available`}</option>)}
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-[#102638]">
          <input type="checkbox" checked={f.halfDay} onChange={(e) => setF({ ...f, halfDay: e.target.checked, endDate: f.startDate })} className="h-4 w-4 accent-[#102638]" /> Half day
        </label>
        <div className="grid grid-cols-2 gap-3">
          <div><label className={label}>{f.halfDay ? 'Date' : 'From'}</label><input type="date" required value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value, endDate: f.endDate < e.target.value || f.halfDay ? e.target.value : f.endDate })} className={input} /></div>
          {!f.halfDay && <div><label className={label}>To</label><input type="date" required min={f.startDate} value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} className={input} /></div>}
        </div>
        <div><label className={label}>Reason</label><textarea rows={2} maxLength={2000} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} className={`${input} resize-none`} /></div>

        <div className="rounded-2xl bg-[#F7F5F0] px-4 py-3 text-sm text-[#102638]">
          {checking && !check ? <p className="flex items-center gap-2 text-[#102638]/50"><Spinner size={14} /> Checking…</p> : check?.error ? <p className="font-semibold">{check.error}</p> : check ? (
            <>
              <p><b className="text-lg">{check.days}</b> working day{check.days === 1 ? '' : 's'}{check.calendarDays !== check.days ? <span className="text-[#102638]/50"> ({check.calendarDays} calendar)</span> : null}
                {!check.policy.unlimited && <span className="text-[#102638]/60"> · {check.available} available</span>}</p>
              {check.warnings.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {check.warnings.map((w: string) => <li key={w} className="flex gap-2 text-xs text-[#7a5f30]"><AlertTriangle size={13} className="mt-0.5 shrink-0 text-[#C3A16A]" />{w}</li>)}
                </ul>
              )}
            </>
          ) : <p className="text-[#102638]/50">Pick your dates to see the days counted.</p>}
        </div>
        <button disabled={submit.isPending || checking || !!blocked} className={`${btnPrimary} w-full`}>{submit.isPending ? <><Spinner size={15} onDark /> Sending…</> : 'Send request'}</button>
      </form>
    </Card>
  );
}

export default function LeavePage() {
  const qc = useQueryClient();
  const year = new Date().getFullYear();
  const [form, setForm] = useState(false);
  const { data: balances } = useQuery({ queryKey: ['ess-balances', year], queryFn: () => api().get(`/api/employee-portal/leave/balances?year=${year}`).then((r) => r.data) });
  const { data: leaves, isLoading } = useQuery({ queryKey: ['ess-leaves'], queryFn: () => api().get('/api/employee-portal/leave').then((r) => r.data) });
  const cancel = useMutation({
    mutationFn: (id: string) => api().post(`/api/employee-portal/leave/${id}/cancel`, {}),
    onSuccess: () => { toast.success('Leave cancelled'); qc.invalidateQueries({ queryKey: ['ess-leaves'] }); qc.invalidateQueries({ queryKey: ['ess-balances'] }); qc.invalidateQueries({ queryKey: ['ess-me'] }); },
    onError: (e) => toast.error(apiError(e)),
  });
  const today = todayKey();

  return (
    <div className="space-y-5">
      <PageHeader title="Leave" subtitle={`Balances for ${year}`}
        action={!form && <button onClick={() => setForm(true)} className={btnPrimary}><CalendarPlus size={16} /> Request</button>} />

      {!balances ? <TilesSkeleton count={3} /> : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {balances.filter((b: any) => b.eligible || b.taken > 0).map((b: any) => (
            <div key={b.policyCode} className="rounded-2xl border border-[#102638]/[0.06] bg-white px-4 py-3">
              <p className="truncate text-xs font-semibold text-[#102638]/55">{b.name}</p>
              <p className="text-2xl font-bold text-[#102638]">{b.unlimited ? '∞' : b.available}</p>
              <p className="text-[10px] text-[#102638]/45">{b.unlimited ? 'unpaid, no limit' : `${b.taken} taken${b.pending ? ` · ${b.pending} pending` : ''} of ${b.entitled + b.carried + b.adjusted}`}</p>
            </div>
          ))}
        </div>
      )}

      {form && balances && <RequestForm balances={balances} onDone={() => setForm(false)} />}

      <div>
        <SectionTitle>My requests</SectionTitle>
        {isLoading ? <RowsSkeleton rows={3} /> : !leaves?.length ? <Card><Empty icon={CalendarDays} title="No leave requests yet" /></Card> : (
          <div className="space-y-2">
            {leaves.map((l: any) => {
              const cancellable = l.status === 'PENDING' || (l.status === 'APPROVED' && l.startDay > today);
              return (
                <Card key={l.id} className="flex items-center gap-3 py-3.5">
                  <span className="h-10 w-1.5 shrink-0 rounded-full" style={{ background: l.status === 'APPROVED' ? '#102638' : '#C3A16A' }} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#102638]">{l.policyName} <span className="font-medium text-[#102638]/50">· {l.effectiveDays} day{l.effectiveDays === 1 ? '' : 's'}</span></p>
                    <p className="text-xs text-[#102638]/55">{fmtDate(l.startDay)}{l.endDay !== l.startDay ? ` – ${fmtDate(l.endDay)}` : ''}{l.halfDay ? ' (half day)' : ''}</p>
                    {l.rejectReason && <p className="mt-0.5 text-xs text-[#7a5f30]">{l.rejectReason}</p>}
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <StatusPill status={l.status} />
                    {cancellable && (
                      <button disabled={cancel.isPending} onClick={() => { if (confirm('Cancel this leave request?')) cancel.mutate(l.id); }} className={`${btnGhost} px-3 py-1 text-xs`}>{cancel.isPending && cancel.variables === l.id ? <><Spinner size={12} /> Cancelling…</> : 'Cancel'}</button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
