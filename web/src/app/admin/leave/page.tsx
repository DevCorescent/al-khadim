'use client';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  Inbox, CalendarRange, Scale, Plus, Check, X, Ban, AlertTriangle, Users, Search, PartyPopper, Trash2, SlidersHorizontal, Paperclip,
} from 'lucide-react';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import Modal from '@/components/admin/Modal';
import { InlineLoader, LoadingOverlay, PageSkeleton, Skeleton, Spinner, TableSkeleton } from '@/components/ui/Loaders';
import {
  Kpi, LEAVE_STATUS, MonthPicker, PageHeader, Pill, Tabs, WEEKDAYS, apiError, btnGhost, btnPrimary, card, fmtDay, inputCls,
  selectCls, todayLocal, useEmployeeOptions, useTimeLookups, Empty,
} from '@/components/admin/time/ui';

type Tab = 'requests' | 'calendar' | 'balances';
const qs = (o: Record<string, any>) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null) as any).toString();

export default function LeavePage() {
  return <Suspense fallback={<PageSkeleton variant="list" />}><LeaveInner /></Suspense>;
}

function LeaveInner() {
  const params = useSearchParams();
  const employeeId = params.get('employeeId') || '';
  const [tab, setTab] = useState<Tab>('requests');
  const [newOpen, setNewOpen] = useState(false);
  const [holidaysOpen, setHolidaysOpen] = useState(false);
  const can = useCan();
  // Recording leave for an employee needs leave.approve (or employees.edit), as on the server.
  const canCreate = can('leave', 'approve') || can('employees', 'edit');
  const { data: pending = [] } = useQuery<any[]>({ queryKey: ['leave', 'pending-count'], queryFn: () => api.get('/leave?status=PENDING').then((r) => r.data) });
  return (
    <div className="p-1 sm:p-2">
      <PageHeader title="Leave" subtitle="Requests and approvals, team calendar and balances">
        <button data-tour="leave-holidays" onClick={() => setHolidaysOpen(true)} className={btnGhost}><PartyPopper size={14} /> Public holidays</button>
        {canCreate && <button data-tour="leave-new" onClick={() => setNewOpen(true)} className={btnPrimary}><Plus size={14} /> New leave</button>}
      </PageHeader>
      <Tabs<Tab> tour="leave-tabs" value={tab} onChange={setTab} tabs={[
        { key: 'requests', label: 'Requests', icon: Inbox, count: pending.length },
        { key: 'calendar', label: 'Calendar', icon: CalendarRange },
        { key: 'balances', label: 'Balances', icon: Scale },
      ]} />
      {tab === 'requests' && <Requests employeeId={employeeId} />}
      {tab === 'calendar' && <Calendar />}
      {tab === 'balances' && <Balances employeeId={employeeId} />}
      {newOpen && <NewLeaveModal employeeId={employeeId} onClose={() => setNewOpen(false)} />}
      {holidaysOpen && <HolidaysModal onClose={() => setHolidaysOpen(false)} />}
    </div>
  );
}

/* ─── Requests ───────────────────────────────────────────────── */

function Requests({ employeeId }: { employeeId: string }) {
  const qc = useQueryClient();
  const { data: lk } = useTimeLookups();
  const [f, setF] = useState<Record<string, string>>({ status: 'PENDING', employeeId });
  const [deciding, setDeciding] = useState<{ leave: any; action: 'approve' | 'reject' | 'cancel' } | null>(null);
  const can = useCan();
  const canApprove = can('leave', 'approve');
  const canReject = can('leave', 'reject');
  const { data = [], isLoading, isPlaceholderData } = useQuery<any[]>({ queryKey: ['leave', f], queryFn: () => api.get(`/leave?${qs(f)}`).then((r) => r.data), placeholderData: keepPreviousData });
  const { data: all = [], isLoading: countsLoading } = useQuery<any[]>({ queryKey: ['leave', 'all-counts', employeeId], queryFn: () => api.get(`/leave?${qs({ employeeId })}`).then((r) => r.data) });
  const count = (s: string): number | string => (countsLoading ? '–' : all.filter((l) => l.status === s).length);
  const today = todayLocal();
  const outToday = countsLoading ? '–' : all.filter((l) => l.status === 'APPROVED' && l.startDay <= today && l.endDay >= today).length;
  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/leave/${id}`),
    onSuccess: () => { toast.success('Request deleted'); qc.invalidateQueries({ queryKey: ['leave'] }); },
    onError: (e) => toast.error(apiError(e)),
  });
  return (
    <div>
      <div data-tour="leave-kpis" className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Kpi label="Pending" value={count('PENDING')} icon={Inbox} tone="#C3A16A" active={f.status === 'PENDING'} onClick={() => setF({ ...f, status: 'PENDING' })} />
        <Kpi label="Approved" value={count('APPROVED')} icon={Check} tone="#1F8A57" active={f.status === 'APPROVED'} onClick={() => setF({ ...f, status: 'APPROVED' })} />
        <Kpi label="Rejected / cancelled" value={countsLoading ? '–' : (count('REJECTED') as number) + (count('CANCELLED') as number)} icon={X} tone="#DC2626" active={f.status === 'REJECTED,CANCELLED'} onClick={() => setF({ ...f, status: 'REJECTED,CANCELLED' })} />
        <Kpi label="Out today" value={outToday} icon={Users} tone="#102638" active={!f.status} onClick={() => setF({ ...f, status: '' })} hint="Click for all requests" />
      </div>
      <div data-tour="leave-filters" className="flex flex-wrap gap-2 mb-4">
        <div className="relative min-w-[180px] flex-1 max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input className={`${inputCls} w-full pl-8`} placeholder="Search employee" value={f.search || ''} onChange={(e) => setF({ ...f, search: e.target.value })} />
        </div>
        <select className={selectCls} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
          <option value="">All statuses</option>
          {Object.entries(LEAVE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          <option value="REJECTED,CANCELLED">Rejected or cancelled</option>
        </select>
        <select className={selectCls} value={f.leaveType || ''} onChange={(e) => setF({ ...f, leaveType: e.target.value })}>
          <option value="">All leave types</option>
          {lk?.policies.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
        </select>
        <select className={selectCls} value={f.department || ''} onChange={(e) => setF({ ...f, department: e.target.value })}>
          <option value="">All departments</option>
          {lk?.departments.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <input type="date" className={selectCls} value={f.from || ''} onChange={(e) => setF({ ...f, from: e.target.value })} title="From" />
        <input type="date" className={selectCls} value={f.to || ''} onChange={(e) => setF({ ...f, to: e.target.value })} title="To" />
        {f.employeeId && <button onClick={() => setF({ ...f, employeeId: '' })} className={btnGhost}><X size={13} /> One employee</button>}
      </div>
      {isLoading ? <TableSkeleton rows={6} cols={4} header={false} /> : !data.length ? <Empty icon={Inbox} title="No leave requests" text="Nothing matches these filters." /> : (
        <LoadingOverlay show={isPlaceholderData}>
        <div data-tour="leave-requests-list" className={`${card} divide-y divide-gray-50`}>
          {data.map((l) => (
            <div key={l.id} className="flex flex-col md:flex-row md:items-center gap-3 px-4 py-3">
              <span className="hidden md:block w-1.5 self-stretch rounded-full" style={{ background: l.color || '#102638' }} />
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <a href={`/admin/leave?employeeId=${l.employee.id}`} className="font-semibold text-gray-900 hover:text-primary-500">{l.employee.firstName} {l.employee.lastName}</a>
                  <span className="text-xs text-gray-400">{l.employee.employeeId}{l.employee.department ? ` · ${l.employee.department}` : ''}</span>
                  <Pill map={LEAVE_STATUS} value={l.status} />
                  {l.source === 'PORTAL' && <span className="text-[10px] font-semibold text-sky-600 bg-sky-50 rounded-full px-1.5">Portal</span>}
                </div>
                <div className="text-sm text-gray-700 mt-0.5">
                  <b>{l.policyName}</b>{!l.paid && <span className="text-xs text-gray-400"> (unpaid)</span>} · {fmtDay(l.startDay)}{l.endDay !== l.startDay ? ` – ${fmtDay(l.endDay)}` : ''} · <b>{l.effectiveDays}</b> day{l.effectiveDays === 1 ? '' : 's'}{l.halfDay ? ' (half day)' : ''}
                </div>
                {(l.reason || l.rejectReason) && <p className="text-xs text-gray-500 mt-0.5 truncate">{l.rejectReason ? <span className="text-red-600">Rejected: {l.rejectReason}</span> : l.reason}</p>}
                {l.attachment && <a href={l.attachment.startsWith('http') ? l.attachment : `/${l.attachment}`} target="_blank" className="text-xs text-primary-500 inline-flex items-center gap-1 mt-0.5"><Paperclip size={11} /> Attachment</a>}
              </div>
              <div className="flex gap-1.5 shrink-0">
                {l.status === 'PENDING' && <>
                  {canApprove && <button onClick={() => setDeciding({ leave: l, action: 'approve' })} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white"><Check size={13} /> Approve</button>}
                  {canReject && <button onClick={() => setDeciding({ leave: l, action: 'reject' })} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"><X size={13} /> Reject</button>}
                </>}
                {canApprove && (l.status === 'APPROVED' || l.status === 'PENDING') && <button onClick={() => setDeciding({ leave: l, action: 'cancel' })} title="Cancel" className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100"><Ban size={14} /></button>}
                {canApprove && l.status !== 'APPROVED' && <button disabled={del.isPending && del.variables === l.id} onClick={() => { if (confirm('Delete this request?')) del.mutate(l.id); }} title="Delete" className="p-1.5 rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-500 disabled:opacity-60">{del.isPending && del.variables === l.id ? <Spinner size={14} /> : <Trash2 size={14} />}</button>}
              </div>
            </div>
          ))}
        </div>
        </LoadingOverlay>
      )}
      {deciding && <DecideModal {...deciding} onClose={() => setDeciding(null)} />}
    </div>
  );
}

function CheckPanel({ check }: { check: any }) {
  if (!check) return null;
  const b = check.balance;
  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50/70 p-3 text-sm space-y-2">
      <div className="flex flex-wrap gap-x-6 gap-y-1">
        <span><b>{check.days}</b> working day{check.days === 1 ? '' : 's'}{check.calendarDays !== check.days ? <span className="text-gray-400"> ({check.calendarDays} calendar)</span> : null}</span>
        {check.policy.unlimited ? <span className="text-gray-500">No balance limit</span> : b ? (
          <span>Available <b className={check.insufficient ? 'text-red-600' : 'text-emerald-700'}>{check.available}</b> <span className="text-gray-400">of {Math.round((b.entitled + b.carried + b.adjusted) * 100) / 100} ({b.taken} taken{b.pending ? `, ${b.pending} pending` : ''})</span></span>
        ) : null}
      </div>
      {check.warnings.map((w: string) => <p key={w} className="flex items-start gap-1.5 text-xs text-amber-700"><AlertTriangle size={13} className="shrink-0 mt-0.5" /> {w}</p>)}
      {check.teamOff.length > 0 && (
        <div className="text-xs text-gray-600">
          <p className="font-semibold mb-0.5">Colleagues off:</p>
          {check.teamOff.slice(0, 6).map((t: any) => <p key={t.leaveId}>{t.name} — {t.leaveType.toLowerCase()} {fmtDay(t.startDate, { day: 'numeric', month: 'short' })}–{fmtDay(t.endDate, { day: 'numeric', month: 'short' })} ({t.status.toLowerCase()})</p>)}
        </div>
      )}
    </div>
  );
}

function DecideModal({ leave, action, onClose }: { leave: any; action: 'approve' | 'reject' | 'cancel'; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const [override, setOverride] = useState(false);
  const { data: check } = useQuery<any>({
    queryKey: ['leave-check', leave.id],
    queryFn: () => api.post('/leave/check', { employeeId: leave.employeeId, leaveType: leave.leaveType, startDate: leave.startDay, endDate: leave.endDay, halfDay: leave.halfDay, attachment: leave.attachment, excludeId: leave.id }).then((r) => r.data),
    enabled: action === 'approve',
  });
  const go = useMutation({
    mutationFn: () => api.post(`/leave/${leave.id}/${action}`, { reason, override }),
    onSuccess: () => {
      toast.success(action === 'approve' ? 'Leave approved' : action === 'reject' ? 'Leave rejected' : 'Leave cancelled');
      qc.invalidateQueries({ queryKey: ['leave'] }); qc.invalidateQueries({ queryKey: ['leave-balances'] }); qc.invalidateQueries({ queryKey: ['leave-calendar'] });
      onClose();
    },
    onError: (e) => toast.error(apiError(e)),
  });
  const title = { approve: 'Approve leave', reject: 'Reject leave', cancel: 'Cancel leave' }[action];
  return (
    <Modal isOpen onClose={onClose} title={`${title} — ${leave.employee.firstName} ${leave.employee.lastName}`}>
      <div className="space-y-4">
        <p className="text-sm text-gray-700"><b>{leave.policyName}</b> · {fmtDay(leave.startDay)}{leave.endDay !== leave.startDay ? ` – ${fmtDay(leave.endDay)}` : ''} · {leave.effectiveDays} day(s)</p>
        {action === 'approve' && (check ? <CheckPanel check={check} /> : <InlineLoader label="Checking balance…" className="py-4" />)}
        {action === 'approve' && check?.insufficient && (
          <label className="flex items-center gap-2 text-sm text-amber-800"><input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} /> Approve anyway (override the balance check)</label>
        )}
        {action !== 'approve' && (
          <div><label className="label">Reason{action === 'reject' ? ' *' : ''}</label><textarea rows={3} className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        )}
        {action === 'cancel' && leave.status === 'APPROVED' && <p className="text-xs text-gray-500">The days are returned to the balance and the ON LEAVE attendance entries are removed.</p>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className={btnGhost}>Close</button>
          <button disabled={go.isPending || (action === 'reject' && !reason.trim()) || (action === 'approve' && (!check || (check.insufficient && !override)))}
            onClick={() => go.mutate()} className={action === 'approve' ? btnPrimary : 'inline-flex items-center gap-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-semibold text-sm px-4 py-2 rounded-xl'}>{go.isPending && <Spinner size={14} onDark />}{title}</button>
        </div>
      </div>
    </Modal>
  );
}

function NewLeaveModal({ employeeId, onClose }: { employeeId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: lk } = useTimeLookups();
  const { data: employees = [] } = useEmployeeOptions();
  const [v, setV] = useState({ employeeId, leaveType: 'ANNUAL', startDate: todayLocal(), endDate: todayLocal(), halfDay: false, reason: '', attachment: '', autoApprove: false, override: false });
  const set = (k: string, val: any) => setV((p) => ({ ...p, [k]: val }));
  const ready = v.employeeId && v.leaveType && v.startDate && (v.halfDay || v.endDate >= v.startDate);
  const { data: check, isFetching } = useQuery<any>({
    queryKey: ['leave-check', 'new', v.employeeId, v.leaveType, v.startDate, v.endDate, v.halfDay, v.attachment],
    queryFn: () => api.post('/leave/check', { ...v, endDate: v.halfDay ? v.startDate : v.endDate }).then((r) => r.data),
    enabled: !!ready,
    retry: false,
  });
  const save = useMutation({
    mutationFn: () => api.post('/leave', { ...v, endDate: v.halfDay ? v.startDate : v.endDate, attachment: v.attachment || null }),
    onSuccess: () => { toast.success(v.autoApprove ? 'Leave recorded and approved' : 'Leave request created'); qc.invalidateQueries({ queryKey: ['leave'] }); qc.invalidateQueries({ queryKey: ['leave-balances'] }); qc.invalidateQueries({ queryKey: ['leave-calendar'] }); onClose(); },
    onError: (e) => toast.error(apiError(e)),
  });
  return (
    <Modal isOpen onClose={onClose} title="New leave" size="lg">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="grid sm:grid-cols-2 gap-3">
          <div><label className="label">Employee *</label>
            <select className="input" required value={v.employeeId} onChange={(e) => set('employeeId', e.target.value)}>
              <option value="">Select employee</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.firstName} {e.lastName} — {e.employeeId}</option>)}
            </select>
          </div>
          <div><label className="label">Leave type *</label>
            <select className="input" value={v.leaveType} onChange={(e) => set('leaveType', e.target.value)}>
              {lk?.policies.map((p) => <option key={p.code} value={p.code}>{p.name}{!p.paid ? ' (unpaid)' : ''}</option>)}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 items-end">
          <div><label className="label">{v.halfDay ? 'Date' : 'From'} *</label><input type="date" className="input" required value={v.startDate} onChange={(e) => { set('startDate', e.target.value); if (e.target.value > v.endDate) set('endDate', e.target.value); }} /></div>
          {!v.halfDay && <div><label className="label">To *</label><input type="date" className="input" required min={v.startDate} value={v.endDate} onChange={(e) => set('endDate', e.target.value)} /></div>}
          <label className="flex items-center gap-2 text-sm pb-2.5"><input type="checkbox" checked={v.halfDay} onChange={(e) => set('halfDay', e.target.checked)} /> Half day</label>
        </div>
        <div><label className="label">Reason</label><textarea rows={2} className="input" value={v.reason} onChange={(e) => set('reason', e.target.value)} /></div>
        <div><label className="label">Attachment (document link / uploaded path)</label><input className="input" value={v.attachment} onChange={(e) => set('attachment', e.target.value)} placeholder="e.g. medical certificate URL" /></div>
        {ready && (isFetching && !check ? <InlineLoader label="Checking balance…" className="py-4" /> : <CheckPanel check={check} />)}
        <div className="flex flex-wrap gap-5 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={v.autoApprove} onChange={(e) => set('autoApprove', e.target.checked)} /> Approve now</label>
          {check?.insufficient || (check && !check.eligible) ? <label className="flex items-center gap-2 text-amber-800"><input type="checkbox" checked={v.override} onChange={(e) => set('override', e.target.checked)} /> Override balance / eligibility</label> : null}
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnGhost}>Cancel</button>
          <button type="submit" disabled={!ready || save.isPending || !!check?.overlaps?.length || ((check?.insufficient || (check && !check.eligible)) && !v.override)} className={btnPrimary}>{save.isPending && <Spinner size={14} onDark />}Save</button>
        </div>
      </form>
    </Modal>
  );
}

/* ─── Calendar ───────────────────────────────────────────────── */

function Calendar() {
  const { data: lk } = useTimeLookups();
  const t = todayLocal();
  const [month, setMonth] = useState(Number(t.slice(5, 7)));
  const [year, setYear] = useState(Number(t.slice(0, 4)));
  const [department, setDepartment] = useState('');
  const [includePending, setIncludePending] = useState(true);
  const { data, isLoading, isPlaceholderData } = useQuery<any>({
    queryKey: ['leave-calendar', month, year, department, includePending],
    queryFn: () => api.get(`/leave/calendar?${qs({ month, year, department, includePending })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const weeks = useMemo(() => {
    if (!data) return [];
    const first = new Date(`${data.from}T00:00:00Z`).getUTCDay();
    const offset = (first + 6) % 7; // Monday first
    const cells: (string | null)[] = [...Array(offset).fill(null), ...data.days];
    while (cells.length % 7) cells.push(null);
    const out = [];
    for (let i = 0; i < cells.length; i += 7) out.push(cells.slice(i, i + 7));
    return out;
  }, [data]);
  const holidays = new Map<string, string>((data?.holidays || []).map((h: any) => [h.date, h.name]));
  const on = (k: string) => (data?.leaves || []).filter((l: any) => l.startDate <= k && l.endDate >= k);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <MonthPicker month={month} year={year} onChange={(m, y) => { setMonth(m); setYear(y); }} />
        <select className={selectCls} value={department} onChange={(e) => setDepartment(e.target.value)}>
          <option value="">All departments</option>
          {lk?.departments.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-gray-600"><input type="checkbox" checked={includePending} onChange={(e) => setIncludePending(e.target.checked)} /> Show pending</label>
        <div className="flex-1" />
        <div className="flex flex-wrap gap-2 text-[11px]">
          {lk?.policies.map((p) => <span key={p.code} className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full" style={{ background: p.color || '#102638' }} />{p.name}</span>)}
        </div>
      </div>
      {isLoading ? (
        <div className={`${card} overflow-hidden p-2`} aria-busy>
          <div className="grid grid-cols-7 gap-1.5">
            {Array.from({ length: 35 }, (_, i) => <Skeleton key={i} className="h-16 sm:h-24 rounded-lg" />)}
          </div>
        </div>
      ) : (
        <LoadingOverlay show={isPlaceholderData}>
        <div data-tour="leave-calendar" className={`${card} overflow-hidden`}>
          <div className="grid grid-cols-7 bg-gray-50 text-[11px] font-semibold uppercase text-gray-400">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="px-2 py-2">{d}</div>)}
          </div>
          {weeks.map((w, i) => (
            <div key={i} className="grid grid-cols-7 border-t border-gray-100">
              {w.map((k, j) => {
                const items = k ? on(k) : [];
                return (
                  <div key={j} className={`min-h-[96px] p-1.5 border-l border-gray-50 first:border-l-0 ${!k ? 'bg-gray-50/50' : holidays.has(k) ? 'bg-amber-50/60' : ''} ${k === t ? 'ring-2 ring-inset ring-primary-200' : ''}`}>
                    {k && <>
                      <div className="flex justify-between text-[11px]"><span className="font-semibold text-gray-600">{Number(k.slice(8))}</span>{holidays.has(k) && <span className="text-amber-700 truncate ml-1">{holidays.get(k)}</span>}</div>
                      <div className="mt-1 space-y-0.5">
                        {items.slice(0, 4).map((l: any) => (
                          <div key={l.id} title={`${l.name} — ${l.policyName} (${l.status.toLowerCase()})`}
                            className={`truncate rounded px-1.5 py-0.5 text-[10px] font-semibold text-white ${l.status === 'PENDING' ? 'opacity-50 border border-dashed border-white' : ''}`}
                            style={{ background: l.color || '#102638' }}>{l.name}{l.halfDay ? ' ½' : ''}</div>
                        ))}
                        {items.length > 4 && <div className="text-[10px] text-gray-500">+{items.length - 4} more</div>}
                      </div>
                    </>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        </LoadingOverlay>
      )}
    </div>
  );
}

/* ─── Balances ───────────────────────────────────────────────── */

function Balances({ employeeId }: { employeeId: string }) {
  const { data: lk } = useTimeLookups();
  const [year, setYear] = useState(Number(todayLocal().slice(0, 4)));
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [adjustState, setAdjustState] = useState<any | null>(null);
  const canAdjust = useCan()('leave', 'approve');
  const adjust = adjustState;
  // Balance cells open the adjust dialog only for users who may adjust balances.
  const setAdjust = (v: any | null) => setAdjustState(v && canAdjust ? v : null);
  const { data, isLoading, isPlaceholderData } = useQuery<any>({
    queryKey: ['leave-balances', year, search, department, employeeId],
    queryFn: () => api.get(`/leave/balances?${qs({ year, search, department, employeeId, detail: 'table' })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const policies = (data?.policies || []).filter((p: any) => !p.unlimited);
  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-4">
        <select className={selectCls} value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {[year - 1, year, year + 1].map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <div className="relative min-w-[180px] flex-1 max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input className={`${inputCls} w-full pl-8`} placeholder="Search employee" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className={selectCls} value={department} onChange={(e) => setDepartment(e.target.value)}>
          <option value="">All departments</option>
          {lk?.departments.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      </div>
      {isLoading ? <TableSkeleton rows={7} cols={6} /> : !data?.rows.length ? <Empty icon={Scale} title="No balances" text="Add leave policies and active employees to see balances." /> : (
        <LoadingOverlay show={isPlaceholderData}>
        <div data-tour="leave-balances-table" className={`${card} overflow-hidden`}>
          {/* Phones: one card per employee with the balances as a wrapping chip grid */}
          <ul className="md:hidden divide-y divide-gray-50">
            {data.rows.map((r: any) => (
              <li key={r.employee.id} className="px-3 py-3">
                <div className="font-semibold text-gray-900 truncate">{r.employee.name}</div>
                <div className="text-[11px] text-gray-400 truncate">{r.employee.employeeId} · joined {fmtDay(r.employee.joiningDate)}</div>
                <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {policies.map((p: any) => {
                    const b = r.balances[p.code];
                    return (
                      <button key={p.code} disabled={!b} onClick={() => b && setAdjust({ employee: r.employee, policy: p, b })}
                        className="min-w-0 rounded-lg border border-gray-100 px-2 py-1.5 text-left hover:bg-gray-50 disabled:opacity-60"
                        title={b ? `Entitled ${b.entitled} + carried ${b.carried} + adjusted ${b.adjusted} − taken ${b.taken}${b.pending ? ` (pending ${b.pending})` : ''}` : ''}>
                        <div className="flex items-center gap-1 text-[10px] uppercase text-gray-400 truncate"><span className="inline-block w-2 h-2 shrink-0 rounded-full" style={{ background: p.color || '#102638' }} />{p.name.replace(' leave', '')}</div>
                        {b ? <div className="flex items-baseline gap-1.5"><span className={`text-base font-bold tabular-nums ${b.remaining < 0 ? 'text-red-600' : 'text-gray-900'}`}>{b.remaining}</span><span className="text-[10px] text-gray-400 truncate">{b.taken} used / {Math.round((b.entitled + b.carried + b.adjusted) * 100) / 100}{b.pending ? ` · ${b.pending}p` : ''}</span></div> : <div className="text-gray-300">—</div>}
                      </button>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
          <table className="hidden md:table w-full table-fixed text-sm">
            <thead>
              <tr className="text-[10px] xl:text-[11px] uppercase text-gray-400 border-b border-gray-100">
                <th className="w-36 lg:w-44 xl:w-52 text-left px-3 xl:px-4 py-3 bg-white">Employee</th>
                {policies.map((p: any) => <th key={p.code} className="px-1 py-3 text-center leading-tight break-words" title={p.name}><span className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: p.color || '#102638' }} />{p.name.replace(' leave', '')}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r: any) => (
                <tr key={r.employee.id} className="border-b border-gray-50">
                  <td className="px-3 xl:px-4 py-2.5 bg-white">
                    <div className="font-semibold text-gray-900 truncate" title={r.employee.name}>{r.employee.name}</div>
                    <div className="text-[11px] text-gray-400 truncate">{r.employee.employeeId} · joined {fmtDay(r.employee.joiningDate)}</div>
                  </td>
                  {policies.map((p: any) => {
                    const b = r.balances[p.code];
                    return (
                      <td key={p.code} className="px-0.5 py-2 text-center">
                        {b ? (
                          <button onClick={() => setAdjust({ employee: r.employee, policy: p, b })} className="group w-full rounded-lg px-1 py-1 hover:bg-gray-50"
                            title={`Entitled ${b.entitled} + carried ${b.carried} + adjusted ${b.adjusted} − taken ${b.taken}${b.pending ? ` (pending ${b.pending})` : ''}`}>
                            <div className={`text-base font-bold tabular-nums ${b.remaining < 0 ? 'text-red-600' : 'text-gray-900'}`}>{b.remaining}</div>
                            <div className="text-[10px] leading-tight text-gray-400 tabular-nums">{b.taken} used / {Math.round((b.entitled + b.carried + b.adjusted) * 100) / 100}{b.pending ? ` · ${b.pending}p` : ''}</div>
                          </button>
                        ) : <span className="text-gray-300">—</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </LoadingOverlay>
      )}
      <p className="text-xs text-gray-500 mt-3"><SlidersHorizontal size={12} className="inline mr-1" />Click a balance to see its breakdown or make a manual adjustment (logged on the employee’s timeline).</p>
      {adjust && <AdjustModal {...adjust} year={year} onClose={() => setAdjust(null)} />}
    </div>
  );
}

function AdjustModal({ employee, policy, b, year, onClose }: { employee: any; policy: any; b: any; year: number; onClose: () => void }) {
  const qc = useQueryClient();
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => api.post('/leave/balances/adjust', { employeeId: employee.id, year, policyCode: policy.code, delta: Number(delta), reason }),
    onSuccess: () => { toast.success('Balance adjusted'); qc.invalidateQueries({ queryKey: ['leave-balances'] }); onClose(); },
    onError: (e) => toast.error(apiError(e)),
  });
  const rows = [['Entitled', b.entitled], ['Carried forward', b.carried], ['Adjustments', b.adjusted], ['Taken', -b.taken], ['Remaining', b.remaining], ['Pending requests', b.pending]];
  return (
    <Modal isOpen onClose={onClose} title={`${policy.name} ${year} — ${employee.name}`}>
      <div className="space-y-4">
        <dl className="rounded-xl bg-gray-50 divide-y divide-gray-100 text-sm">
          {rows.map(([k, v]) => <div key={k as string} className="flex justify-between px-3 py-2"><dt className="text-gray-500">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>)}
        </dl>
        <div className="grid grid-cols-3 gap-3">
          <div><label className="label">Adjust by (days)</label><input type="number" step="0.5" className="input" value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="+2 or -1" /></div>
          <div className="col-span-2"><label className="label">Reason *</label><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Compensatory days for Eid site work" /></div>
        </div>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className={btnGhost}>Close</button>
          <button disabled={!Number(delta) || !reason.trim() || save.isPending} onClick={() => save.mutate()} className={btnPrimary}>{save.isPending && <Spinner size={14} onDark />}Save adjustment</button>
        </div>
      </div>
    </Modal>
  );
}

/* ─── Holidays ───────────────────────────────────────────────── */

function HolidaysModal({ onClose }: { onClose: () => void }) {
  const can = useCan();
  const canSave = can('leave', 'approve') || can('attendance', 'edit');
  const qc = useQueryClient();
  const { data, isLoading } = useQuery<{ date: string; name: string }[]>({ queryKey: ['hr-holidays'], queryFn: () => api.get('/leave/holidays').then((r) => r.data) });
  const [list, setList] = useState<{ date: string; name: string }[]>([]);
  useEffect(() => { if (data) setList(data); }, [data]);
  const save = useMutation({
    mutationFn: () => api.put('/leave/holidays', { holidays: list.filter((h) => h.date) }),
    onSuccess: () => { toast.success('Holidays saved'); qc.invalidateQueries({ queryKey: ['hr-holidays'] }); qc.invalidateQueries({ queryKey: ['leave-calendar'] }); onClose(); },
    onError: (e) => toast.error(apiError(e)),
  });
  return (
    <Modal isOpen onClose={onClose} title="Public holidays" size="lg">
      <div className="space-y-3">
        <p className="text-xs text-gray-500">Holidays are excluded from leave day counts, shown in the attendance register and calendar, and work on them is paid at the rest-day overtime rate. Islamic holidays move every year — add them once the dates are announced.</p>
        {isLoading ? (
          <div className="space-y-1.5" aria-busy>{Array.from({ length: 6 }, (_, i) => <div key={i} className="flex gap-2"><Skeleton className="h-9 w-44 rounded-xl" /><Skeleton className="h-9 flex-1 rounded-xl" /></div>)}</div>
        ) : (
          <div className="max-h-[50vh] overflow-y-auto space-y-1.5">
            {list.map((h, i) => (
              <div key={i} className="flex gap-2 items-center">
                <input type="date" disabled={!canSave} className={`${inputCls} w-36 sm:w-44 shrink-0`} value={h.date} onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))} />
                <span className="hidden sm:inline w-10 text-xs text-gray-400">{h.date ? WEEKDAYS[new Date(`${h.date}T00:00:00Z`).getUTCDay()] : ''}</span>
                <input disabled={!canSave} className={`${inputCls} flex-1 min-w-0`} value={h.name} onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                {canSave && <button onClick={() => setList(list.filter((_, j) => j !== i))} className="p-1.5 rounded-lg text-gray-400 hover:text-red-500"><Trash2 size={14} /></button>}
              </div>
            ))}
          </div>
        )}
        <div className="flex justify-between">
          {canSave ? <button onClick={() => setList([...list, { date: '', name: '' }])} className={btnGhost}><Plus size={14} /> Add holiday</button> : <span />}
          <div className="flex gap-2">
            <button onClick={onClose} className={btnGhost}>{canSave ? 'Cancel' : 'Close'}</button>
            {canSave && <button onClick={() => save.mutate()} disabled={save.isPending || isLoading} className={btnPrimary}>{save.isPending && <Spinner size={14} onDark />}Save</button>}
          </div>
        </div>
      </div>
    </Modal>
  );
}
