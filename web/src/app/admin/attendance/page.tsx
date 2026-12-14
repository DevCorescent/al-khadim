'use client';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  CalendarDays, ClipboardList, Upload, Users, UserCheck, Clock3, UserX, Plane, HelpCircle, Timer, ChevronLeft, ChevronRight,
  CheckCheck, Download, Search, FileWarning, ShieldCheck, Save, X,
} from 'lucide-react';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import Modal from '@/components/admin/Modal';
import { LoadingOverlay, PageSkeleton, Skeleton, Spinner, StatSkeleton, TableSkeleton } from '@/components/ui/Loaders';
import {
  ATT_STATUS, Kpi, MonthPicker, PageHeader, Pill, Tabs, WEEKDAYS, addDaysKey, apiError, btnGhost, btnPrimary, card,
  downloadFrom, fmtDay, fmtHours, inputCls, selectCls, todayLocal, useTimeLookups,
} from '@/components/admin/time/ui';

type Tab = 'register' | 'monthly' | 'import';
const EDIT_STATUSES = ['PRESENT', 'LATE', 'HALF_DAY', 'REMOTE', 'ABSENT', 'ON_LEAVE', 'HOLIDAY', 'WEEKEND'];

export default function AttendancePage() {
  return <Suspense fallback={<PageSkeleton variant="list" />}><AttendanceInner /></Suspense>;
}

function AttendanceInner() {
  const params = useSearchParams();
  const deepEmployee = params.get('employeeId') || '';
  const [tab, setTab] = useState<Tab>(deepEmployee ? 'monthly' : 'register');
  const canImport = useCan()('attendance', 'create');
  return (
    <div className="p-1 sm:p-2">
      <PageHeader title="Attendance" subtitle="Daily register, monthly grid, regularization and biometric import" />
      <Tabs<Tab> tour="attendance-tabs" value={tab} onChange={setTab} tabs={[
        { key: 'register', label: 'Daily register', icon: ClipboardList },
        { key: 'monthly', label: 'Monthly grid', icon: CalendarDays },
        ...(canImport ? [{ key: 'import' as Tab, label: 'Import CSV', icon: Upload }] : []),
      ]} />
      {tab === 'register' && <Register initialDate={params.get('date') || undefined} />}
      {tab === 'monthly' && <Monthly employeeId={deepEmployee} />}
      {tab === 'import' && canImport && <ImportTab />}
    </div>
  );
}

/* ─── Filters ─────────────────────────────────────────────────── */

function Filters({ f, set, extra }: { f: Record<string, string>; set: (k: string, v: string) => void; extra?: React.ReactNode }) {
  const { data: lk } = useTimeLookups();
  return (
    <div data-tour="attendance-filters" className="flex flex-wrap items-center gap-2 mb-4">
      <div className="relative min-w-[180px] flex-1 max-w-xs">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input className={`${inputCls} w-full pl-8`} placeholder="Search employee" value={f.search || ''} onChange={(e) => set('search', e.target.value)} />
      </div>
      <select className={selectCls} value={f.clientId || ''} onChange={(e) => set('clientId', e.target.value)}>
        <option value="">All clients / sites</option>
        {lk?.clients.map((c) => <option key={c.id} value={c.id}>{c.companyName}</option>)}
      </select>
      <select className={selectCls} value={f.department || ''} onChange={(e) => set('department', e.target.value)}>
        <option value="">All departments</option>
        {lk?.departments.map((d) => <option key={d} value={d}>{d}</option>)}
      </select>
      <select className={selectCls} value={f.shiftId || ''} onChange={(e) => set('shiftId', e.target.value)}>
        <option value="">All shifts</option>
        {lk?.shifts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      {extra}
    </div>
  );
}

const qs = (o: Record<string, any>) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null) as any).toString();

/* ─── Daily register ──────────────────────────────────────────── */

function Register({ initialDate }: { initialDate?: string }) {
  const qc = useQueryClient();
  const [date, setDate] = useState(initialDate || todayLocal());
  const [f, setF] = useState<Record<string, string>>({});
  const [status, setStatus] = useState('');
  const [regularize, setRegularize] = useState<any | null>(null);
  const can = useCan();
  const canMark = can('attendance', 'create'); // record / mark attendance
  const canEdit = can('attendance', 'edit');   // regularize / remove a record
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const { data, isLoading, isPlaceholderData } = useQuery<any>({
    queryKey: ['att-register', date, f],
    queryFn: () => api.get(`/attendance/register?${qs({ date, ...f })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: ['att-register'] });
  const markAll = useMutation({
    mutationFn: () => api.post('/attendance/register/mark-all', { date, ...f }),
    onSuccess: (r) => { toast.success(`${r.data.marked} employee(s) marked present`); invalidate(); },
    onError: (e) => toast.error(apiError(e)),
  });
  const rows: any[] = (data?.rows || []).filter((r: any) => !status || (status === 'PRESENT' ? ['PRESENT', 'LATE', 'HALF_DAY', 'REMOTE'].includes(r.status) : r.status === status));
  const k = data?.kpis;
  const isFuture = date > todayLocal();

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div data-tour="attendance-date" className="inline-flex items-center rounded-xl border border-gray-200 bg-white">
          <button onClick={() => setDate(addDaysKey(date, -1))} className="px-2 py-2 text-gray-500 hover:text-gray-900"><ChevronLeft size={16} /></button>
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="text-sm font-semibold text-gray-800 bg-transparent py-1.5 focus:outline-none" />
          <button onClick={() => setDate(addDaysKey(date, 1))} className="px-2 py-2 text-gray-500 hover:text-gray-900"><ChevronRight size={16} /></button>
        </div>
        <span className="text-sm text-gray-500">{WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]}{data?.holiday ? ` · ${data.holiday}` : ''}</span>
        {date !== todayLocal() && <button onClick={() => setDate(todayLocal())} className="text-xs font-semibold text-primary-500 hover:underline">Today</button>}
        <div className="flex-1" />
        {canMark && <button data-tour="attendance-mark-all" disabled={isFuture || markAll.isPending || !k?.notMarked}
          onClick={() => { if (confirm(`Mark ${k?.notMarked} unmarked employee(s) present for their full shift${f.shiftId ? ' (selected shift)' : ''}?`)) markAll.mutate(); }}
          className={btnPrimary}>{markAll.isPending ? <Spinner size={14} onDark /> : <CheckCheck size={14} />} Mark all present{f.shiftId ? ' (shift)' : ''}</button>}
      </div>

      <div data-tour="attendance-kpis" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
        <Kpi label="Employees" value={k?.total ?? '–'} icon={Users} active={!status} onClick={() => setStatus('')} />
        <Kpi label="Present" value={k?.present ?? '–'} icon={UserCheck} tone="#1F8A57" active={status === 'PRESENT'} onClick={() => setStatus('PRESENT')} />
        <Kpi label="Late" value={k?.late ?? '–'} icon={Clock3} tone="#C3A16A" active={status === 'LATE'} onClick={() => setStatus('LATE')} />
        <Kpi label="Absent" value={k?.absent ?? '–'} icon={UserX} tone="#DC2626" active={status === 'ABSENT'} onClick={() => setStatus('ABSENT')} />
        <Kpi label="On leave" value={k?.onLeave ?? '–'} icon={Plane} tone="#7C3AED" active={status === 'ON_LEAVE'} onClick={() => setStatus('ON_LEAVE')} />
        <Kpi label="Not marked" value={k?.notMarked ?? '–'} icon={HelpCircle} tone="#5F7891" active={status === 'NOT_MARKED'} onClick={() => setStatus('NOT_MARKED')} />
      </div>

      <Filters f={f} set={set} />

      {isLoading ? <TableSkeleton rows={8} cols={7} /> : (
        <LoadingOverlay show={isPlaceholderData}>
        <div data-tour="attendance-register-table" className={`${card} overflow-hidden`}>
          <table className="block md:table w-full text-sm">
            <thead className="hidden md:table-header-group">
              <tr className="text-left text-[11px] uppercase tracking-wide text-gray-400 border-b border-gray-100">
                <th className="px-4 py-3">Employee</th><th className="hidden xl:table-cell px-3 py-3">Client / site</th><th className="hidden 2xl:table-cell px-3 py-3">Shift</th>
                <th className="px-2 py-3">In</th><th className="px-2 py-3">Out</th><th className="px-2 py-3">Status</th>
                <th className="px-3 py-3 text-right">Hours</th><th className="hidden xl:table-cell px-3 py-3 text-right">OT</th><th className="hidden xl:table-cell px-3 py-3 text-right">Late</th><th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody className="block md:table-row-group">
              {rows.map((r) => <RegisterRow key={r.employee.id} row={r} date={date} disabled={isFuture || !canMark} canRegularize={canEdit} onSaved={invalidate} onRegularize={() => setRegularize(r)} />)}
              {!rows.length && <tr className="block md:table-row"><td colSpan={10} className="block md:table-cell text-center text-gray-400 py-12">No employees match these filters</td></tr>}
            </tbody>
          </table>
        </div>
        </LoadingOverlay>
      )}
      {regularize && <RegularizeModal row={regularize} date={date} onClose={() => setRegularize(null)} onSaved={() => { setRegularize(null); invalidate(); }} />}
    </div>
  );
}

function RegisterRow({ row, date, disabled, canRegularize, onSaved, onRegularize }: { row: any; date: string; disabled: boolean; canRegularize: boolean; onSaved: () => void; onRegularize: () => void }) {
  const a = row.attendance;
  const [inT, setIn] = useState(a?.inTime || '');
  const [outT, setOut] = useState(a?.outTime || '');
  const [st, setSt] = useState(a?.status || '');
  useEffect(() => { setIn(a?.inTime || ''); setOut(a?.outTime || ''); setSt(a?.status || ''); }, [a?.inTime, a?.outTime, a?.status]);
  const dirty = (inT || '') !== (a?.inTime || '') || (outT || '') !== (a?.outTime || '') || (st || '') !== (a?.status || '');
  const save = useMutation({
    mutationFn: () => api.post('/attendance', {
      employeeId: row.employee.id, date,
      checkIn: inT || null, checkOut: outT || null,
      ...(st && (!inT || ['REMOTE', 'HALF_DAY'].includes(st)) ? { status: st } : {}),
    }),
    onSuccess: () => { toast.success(`${row.employee.name} saved`); onSaved(); },
    onError: (e) => toast.error(apiError(e)),
  });
  const [quickBusy, setQuickBusy] = useState(false);
  const quick = (status: string) => {
    setQuickBusy(true);
    return api.post('/attendance', { employeeId: row.employee.id, date, status, checkIn: null, checkOut: null }).then(onSaved).catch((e) => toast.error(apiError(e))).finally(() => setQuickBusy(false));
  };
  return (
    <tr className="flex flex-wrap items-center gap-x-1 gap-y-1 px-1 py-2 md:p-0 md:table-row border-b border-gray-50 hover:bg-gray-50/60">
      <td className="basis-full md:basis-auto px-3 md:px-4 py-1 md:py-2.5 w-full md:max-w-0">
        <a href={`/admin/attendance?employeeId=${row.employee.id}`} className="block truncate font-semibold text-gray-900 hover:text-primary-500" title={row.employee.name}>{row.employee.name}</a>
        <div className="text-[11px] text-gray-400 truncate">{row.employee.employeeId} · {row.employee.designation}</div>
        {(row.client?.name || row.shift) && (
          <div className="2xl:hidden text-[11px] text-gray-500 truncate">
            <span className="xl:hidden">{row.client?.name || '—'}{row.client?.site ? ` · ${row.client.site}` : ''}</span>
            {row.shift && <span><span className="xl:hidden"> · </span>{row.shift.startTime}–{row.shift.endTime}</span>}
          </div>
        )}
      </td>
      <td className="hidden xl:table-cell px-3 py-2.5 text-xs text-gray-600 max-w-[180px]"><div className="truncate" title={row.client?.name || ''}>{row.client?.name || '—'}</div>{row.client?.site ? <div className="text-gray-400 truncate">{row.client.site}</div> : null}</td>
      <td className="hidden 2xl:table-cell px-3 py-2.5 text-xs text-gray-600 whitespace-nowrap">{row.shift ? `${row.shift.startTime}–${row.shift.endTime}` : '—'}</td>
      <td className="px-2 py-1 md:py-2"><span className="md:hidden block text-[10px] uppercase text-gray-400">In</span><input type="time" disabled={disabled} value={inT} onChange={(e) => setIn(e.target.value)} className="w-[88px] text-sm border border-gray-200 rounded-lg px-1 py-1" /></td>
      <td className="px-2 py-1 md:py-2"><span className="md:hidden block text-[10px] uppercase text-gray-400">Out</span><input type="time" disabled={disabled || !inT} value={outT} onChange={(e) => setOut(e.target.value)} className="w-[88px] text-sm border border-gray-200 rounded-lg px-1 py-1" /></td>
      <td className="px-2 py-1 md:py-2"><span className="md:hidden block text-[10px] uppercase text-gray-400">Status</span>
        {a || dirty ? (
          <select disabled={disabled} value={st} onChange={(e) => setSt(e.target.value)} className="text-xs border border-gray-200 rounded-lg px-1.5 py-1 bg-white">
            <option value="">Auto</option>
            {EDIT_STATUSES.map((s) => <option key={s} value={s}>{ATT_STATUS[s].label}</option>)}
          </select>
        ) : <Pill map={ATT_STATUS} value={row.status} />}
        {a?.regularized && <span title={a.regularizeReason || 'Regularized'} className="ml-1 inline-block align-middle text-amber-500"><ShieldCheck size={13} /></span>}
        {row.leave?.halfDay && <div className="text-[10px] text-violet-600">Half-day {row.leave.leaveType.toLowerCase()}</div>}
      </td>
      <td className="px-2 md:px-3 py-1 md:py-2.5 md:text-right tabular-nums whitespace-nowrap">
        <span className="md:hidden block text-[10px] uppercase text-gray-400">Hours</span>
        {fmtHours(a?.hoursWorked)}
        {(a?.overtime || a?.lateMinutes) ? (
          <div className="xl:hidden text-[11px] text-gray-500">
            {a?.overtime ? `OT ${fmtHours(a.overtime)}` : ''}{a?.overtime && a?.lateMinutes ? ' · ' : ''}{a?.lateMinutes ? <span className="text-amber-700">late {a.lateMinutes}m</span> : null}
          </div>
        ) : null}
      </td>
      <td className="hidden xl:table-cell px-3 py-2.5 text-right tabular-nums">{a?.overtime ? fmtHours(a.overtime) : '—'}</td>
      <td className="hidden xl:table-cell px-3 py-2.5 text-right tabular-nums text-amber-700">{a?.lateMinutes ? `${a.lateMinutes}m` : '—'}</td>
      <td className="ml-auto px-3 py-1 md:py-2 whitespace-nowrap text-right">
        {dirty ? (
          <button onClick={() => save.mutate()} disabled={save.isPending} className="inline-flex items-center gap-1 rounded-lg bg-primary-400 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-60">{save.isPending ? <Spinner size={12} onDark /> : <Save size={12} />} Save</button>
        ) : a && canRegularize ? (
          <button onClick={onRegularize} disabled={disabled && !canRegularize} className="text-xs font-semibold text-primary-500 hover:underline">Regularize</button>
        ) : !disabled && row.status === 'NOT_MARKED' ? (
          <span className="inline-flex gap-1">
            <button onClick={() => quick('ABSENT')} disabled={quickBusy} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2 py-0.5 text-[11px] font-semibold text-red-600 hover:bg-red-50 disabled:opacity-60">{quickBusy && <Spinner size={10} />}Absent</button>
          </span>
        ) : null}
      </td>
    </tr>
  );
}

function RegularizeModal({ row, date, onClose, onSaved }: { row: any; date: string; onClose: () => void; onSaved: () => void }) {
  const a = row.attendance;
  const [v, setV] = useState({ checkIn: a?.inTime || '', checkOut: a?.outTime || '', status: a?.status || '', notes: a?.notes || '', reason: '' });
  const save = useMutation({
    mutationFn: () => api.post(`/attendance/${a.id}/regularize`, {
      checkIn: v.checkIn || null, checkOut: v.checkOut || null, notes: v.notes, reason: v.reason,
      ...(v.status && (!v.checkIn || ['REMOTE', 'HALF_DAY'].includes(v.status)) ? { status: v.status } : {}),
    }),
    onSuccess: () => { toast.success('Attendance regularized'); onSaved(); },
    onError: (e) => toast.error(apiError(e)),
  });
  const del = useMutation({
    mutationFn: () => api.delete(`/attendance/${a.id}`),
    onSuccess: () => { toast.success('Attendance removed'); onSaved(); },
    onError: (e) => toast.error(apiError(e)),
  });
  return (
    <Modal isOpen onClose={onClose} title={`Regularize — ${row.employee.name}, ${fmtDay(date)}`}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Check-in</label><input type="time" className="input" value={v.checkIn} onChange={(e) => setV({ ...v, checkIn: e.target.value })} /></div>
          <div><label className="label">Check-out</label><input type="time" className="input" value={v.checkOut} onChange={(e) => setV({ ...v, checkOut: e.target.value })} /></div>
        </div>
        <div><label className="label">Status</label>
          <select className="input" value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}>
            <option value="">Auto (from times)</option>
            {EDIT_STATUSES.map((s) => <option key={s} value={s}>{ATT_STATUS[s].label}</option>)}
          </select>
        </div>
        <div><label className="label">Notes</label><input className="input" value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></div>
        <div><label className="label">Reason for regularization *</label><textarea required rows={2} className="input" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} placeholder="e.g. Biometric device offline; supervisor confirmed 07:02 arrival" /></div>
        {a?.regularized && <p className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2">Previously regularized: {a.regularizeReason}</p>}
        <div className="flex justify-between gap-2">
          <button type="button" disabled={del.isPending || save.isPending} onClick={() => { if (confirm('Remove this attendance record?')) del.mutate(); }} className="inline-flex items-center gap-1.5 text-sm font-semibold text-red-500 hover:underline disabled:opacity-60">{del.isPending && <Spinner size={13} />}Remove record</button>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className={btnGhost}>Cancel</button>
            <button type="submit" disabled={save.isPending || del.isPending || !v.reason.trim()} className={btnPrimary}>{save.isPending && <Spinner size={14} onDark />}Save</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/* ─── Monthly grid ────────────────────────────────────────────── */

function Monthly({ employeeId }: { employeeId: string }) {
  const today = todayLocal();
  const [month, setMonth] = useState(Number(today.slice(5, 7)));
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [f, setF] = useState<Record<string, string>>(employeeId ? { employeeId } : {});
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const { data, isLoading, isPlaceholderData } = useQuery<any>({
    queryKey: ['att-grid', month, year, f],
    queryFn: () => api.get(`/attendance/grid?${qs({ month, year, ...f })}`).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const [exporting, setExporting] = useState(false);
  const exportCsv = () => {
    setExporting(true);
    downloadFrom(`/attendance/grid?${qs({ month, year, ...f, format: 'csv' })}`, `attendance-${year}-${month}.csv`).catch((e) => toast.error(apiError(e))).finally(() => setExporting(false));
  };
  const codeCls = (status: string) => ATT_STATUS[status]?.cell || 'bg-white';
  const totals = useMemo(() => (data?.rows || []).reduce((t: any, r: any) => ({
    present: t.present + r.totals.present, late: t.late + r.totals.late, overtime: t.overtime + r.totals.overtime, absent: t.absent + r.totals.absent + r.totals.unmarked,
  }), { present: 0, late: 0, overtime: 0, absent: 0 }), [data]);

  return (
    <div>
      <Filters f={f} set={set} extra={<>
        <MonthPicker month={month} year={year} onChange={(m, y) => { setMonth(m); setYear(y); }} />
        {f.employeeId && <button onClick={() => set('employeeId', '')} className={btnGhost}><X size={13} /> One employee</button>}
        <button data-tour="attendance-grid-export" onClick={exportCsv} disabled={exporting} className={btnGhost}>{exporting ? <Spinner size={14} /> : <Download size={14} />} CSV</button>
      </>} />
      {isLoading ? <StatSkeleton className="mb-4" /> : <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Kpi label="Days present" value={Math.round(totals.present * 10) / 10} icon={UserCheck} tone="#1F8A57" />
        <Kpi label="Late arrivals" value={totals.late} icon={Clock3} tone="#C3A16A" />
        <Kpi label="Overtime hours" value={Math.round(totals.overtime * 10) / 10} icon={Timer} tone="#102638" />
        <Kpi label="Absent / unmarked" value={totals.absent} icon={UserX} tone="#DC2626" />
      </div>}
      {isLoading ? (
        <div className={`${card} p-4 space-y-2 overflow-hidden`} aria-busy>
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex items-center gap-2">
              <Skeleton className="h-7 w-36 shrink-0 rounded-md" />
              <div className="flex flex-1 gap-1 overflow-hidden">{Array.from({ length: 31 }, (_, j) => <Skeleton key={j} className="h-7 w-7 shrink-0 rounded-md" />)}</div>
            </div>
          ))}
        </div>
      ) : (
        <LoadingOverlay show={isPlaceholderData}>
        <div data-tour="attendance-grid" className={`${card} overflow-hidden`}>
          {/* Phones: one compact card per employee with the month wrapped into a mini calendar strip */}
          <ul className="md:hidden divide-y divide-gray-50">
            {data?.rows.map((r: any) => (
              <li key={r.employee.id} className="px-3 py-3">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-gray-800 truncate">{r.employee.name}</div>
                    <div className="text-[10px] text-gray-400 truncate">{r.employee.employeeId}{r.client?.name ? ` · ${r.client.name}` : ''}</div>
                  </div>
                  <div className="shrink-0 text-[11px] tabular-nums text-gray-500 whitespace-nowrap">
                    <span className="font-semibold text-emerald-700">{r.totals.present}P</span> · <span className="text-red-600">{r.totals.absent}{r.totals.unmarked ? `+${r.totals.unmarked}` : ''}A</span> · {r.totals.hours}h{r.totals.overtime ? ` · OT ${r.totals.overtime}` : ''}
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(24px,1fr))] gap-0.5">
                  {data.days.map((d: any) => {
                    const c = r.cells[d.key];
                    return (
                      <div key={d.key} title={`${d.day}${c ? ` · ${ATT_STATUS[c.status]?.label || c.status}${c.hours ? ` · ${c.hours}h` : ''}${c.overtime ? ` · OT ${c.overtime}h` : ''}${c.lateMinutes ? ` · late ${c.lateMinutes}m` : ''}${c.regularized ? ' · regularized' : ''}` : ''}`}
                        className={`h-6 rounded flex items-center justify-center text-[9px] font-bold ${c?.code ? codeCls(c.status) : 'text-gray-300'} ${c?.regularized ? 'ring-1 ring-amber-400' : ''} ${c?.status === 'NOT_MARKED' ? 'border border-dashed border-gray-200' : ''}`}>
                        {c?.code || d.day}
                      </div>
                    );
                  })}
                </div>
              </li>
            ))}
            {!data?.rows.length && <li className="text-center text-gray-400 py-12">No employees</li>}
          </ul>
          <table className="hidden md:table w-full table-fixed text-xs border-separate border-spacing-0">
            <thead>
              <tr>
                <th className="w-28 lg:w-32 xl:w-40 bg-white text-left px-2 xl:px-3 py-2 border-b border-gray-100 text-[11px] uppercase text-gray-400">Employee</th>
                {data?.days.map((d: any) => (
                  <th key={d.key} title={d.holiday || ''} className={`px-0 py-2 border-b border-gray-100 font-semibold text-[10px] xl:text-xs ${d.holiday ? 'text-primary-500' : d.weekday === 0 || d.weekday === 6 ? 'text-gray-300' : 'text-gray-500'}`}>
                    <div className="text-[9px]">{WEEKDAYS[d.weekday][0]}</div>{d.day}
                  </th>
                ))}
                {['Pres', 'Late', 'Abs', 'Lv', 'Hrs', 'OT'].map((h) => <th key={h} className={`${['Late', 'Lv', 'Hrs'].includes(h) ? 'hidden 2xl:table-cell' : ''} w-8 xl:w-9 px-0.5 py-2 border-b border-gray-100 text-[10px] uppercase text-gray-400`}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {data?.rows.map((r: any) => (
                <tr key={r.employee.id}>
                  <td className="bg-white px-2 xl:px-3 py-1.5 border-b border-gray-50">
                    <div className="font-semibold text-gray-800 truncate" title={r.employee.name}>{r.employee.name}</div>
                    <div className="text-[10px] text-gray-400 truncate">{r.employee.employeeId}{r.client?.name ? ` · ${r.client.name}` : ''}</div>
                    <div className="2xl:hidden text-[10px] text-gray-500 truncate tabular-nums" title={`${r.totals.late} late · ${r.totals.leave} leave · ${r.totals.hours} hours`}>
                      <span className="text-amber-700">{r.totals.late}L</span> · <span className="text-violet-700">{r.totals.leave}Lv</span> · {r.totals.hours}h
                    </div>
                  </td>
                  {data.days.map((d: any) => {
                    const c = r.cells[d.key];
                    return (
                      <td key={d.key} className="p-px xl:p-0.5 border-b border-gray-50">
                        <div title={c ? `${ATT_STATUS[c.status]?.label || c.status}${c.hours ? ` · ${c.hours}h` : ''}${c.overtime ? ` · OT ${c.overtime}h` : ''}${c.lateMinutes ? ` · late ${c.lateMinutes}m` : ''}${c.regularized ? ' · regularized' : ''}` : ''}
                          className={`w-full max-w-[28px] mx-auto h-6 xl:h-7 rounded md:rounded-md flex items-center justify-center text-[9px] xl:text-[10px] font-bold leading-none ${c ? codeCls(c.status) : 'bg-transparent'} ${c?.regularized ? 'ring-1 ring-amber-400' : ''} ${c?.status === 'NOT_MARKED' ? 'border border-dashed border-gray-200' : ''}`}>
                          {c?.code || ''}
                        </div>
                      </td>
                    );
                  })}
                  <td className="px-0.5 text-center font-semibold text-emerald-700 border-b border-gray-50 tabular-nums">{r.totals.present}</td>
                  <td className="hidden 2xl:table-cell px-0.5 text-center text-amber-700 border-b border-gray-50 tabular-nums">{r.totals.late}</td>
                  <td className="px-0.5 text-center text-red-600 border-b border-gray-50 tabular-nums" title={`${r.totals.unmarked} unmarked`}>{r.totals.absent}{r.totals.unmarked ? <span className="block text-[9px] leading-none text-gray-400">+{r.totals.unmarked}</span> : ''}</td>
                  <td className="hidden 2xl:table-cell px-0.5 text-center text-violet-700 border-b border-gray-50 tabular-nums">{r.totals.leave}</td>
                  <td className="hidden 2xl:table-cell px-0.5 text-center tabular-nums border-b border-gray-50">{r.totals.hours}</td>
                  <td className="px-0.5 text-center tabular-nums font-semibold border-b border-gray-50">{r.totals.overtime}</td>
                </tr>
              ))}
              {!data?.rows.length && <tr><td colSpan={40} className="text-center text-gray-400 py-12">No employees</td></tr>}
            </tbody>
          </table>
        </div>
        </LoadingOverlay>
      )}
      <div className="flex flex-wrap gap-3 mt-3 text-[11px] text-gray-500">
        {Object.entries({ P: 'PRESENT', L: 'LATE', H: 'HALF_DAY', R: 'REMOTE', A: 'ABSENT', LV: 'ON_LEAVE', HO: 'HOLIDAY', W: 'WEEKEND' }).map(([code, s]) => (
          <span key={code} className="inline-flex items-center gap-1"><span className={`w-5 h-5 rounded flex items-center justify-center font-bold text-[9px] ${ATT_STATUS[s].cell}`}>{code}</span>{ATT_STATUS[s].label}</span>
        ))}
        <span className="inline-flex items-center gap-1"><span className="w-5 h-5 rounded border border-dashed border-gray-300" /> Not marked</span>
        <span className="inline-flex items-center gap-1"><span className="w-5 h-5 rounded ring-1 ring-amber-400" /> Regularized</span>
      </div>
    </div>
  );
}

/* ─── Import ──────────────────────────────────────────────────── */

function ImportTab() {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [source, setSource] = useState('BIOMETRIC');
  const [result, setResult] = useState<any | null>(null);
  const [onlyErrors, setOnlyErrors] = useState(false);
  const run = useMutation({
    mutationFn: (commit: boolean) => api.post('/attendance/import', { csv, commit, source }).then((r) => r.data),
    onSuccess: (d) => {
      setResult(d);
      if (d.committed) { toast.success(`Imported ${d.imported} day(s)`); qc.invalidateQueries({ queryKey: ['att-register'] }); qc.invalidateQueries({ queryKey: ['att-grid'] }); }
    },
    onError: (e) => toast.error(apiError(e)),
  });
  const load = (file: File) => {
    setFileName(file.name);
    setResult(null);
    file.text().then(setCsv);
  };
  const rows = (result?.rows || []).filter((r: any) => !onlyErrors || !r.ok);
  return (
    <div className="space-y-4">
      <div data-tour="attendance-import-panel" className={`${card} p-5`}>
        <div className="flex flex-col lg:flex-row gap-5">
          <div className="flex-1">
            <p className="font-semibold text-gray-900">Biometric / CSV export</p>
            <p className="text-sm text-gray-500 mt-1">Columns: <code className="text-xs bg-gray-100 rounded px-1">employeeCode,date,checkIn,checkOut</code> (optional <code className="text-xs bg-gray-100 rounded px-1">status</code>, <code className="text-xs bg-gray-100 rounded px-1">notes</code>).
              Dates as YYYY-MM-DD or DD/MM/YYYY; times as HH:MM (24h) or 8:05 AM. Several punches for the same employee and day are merged (earliest in, latest out).
              Hours, lateness and overtime are computed from each employee’s shift.</p>
            <button onClick={() => { const blob = new Blob(['employeeCode,date,checkIn,checkOut\nEMP001,2026-12-01,08:58,18:05\n'], { type: 'text/csv' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'attendance-template.csv'; a.click(); }}
              className="mt-2 text-xs font-semibold text-primary-500 hover:underline">Download template</button>
          </div>
          <div className="flex flex-col gap-2 lg:w-80">
            <input ref={fileRef} type="file" accept=".csv,text/csv,.txt" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) load(f); e.target.value = ''; }} />
            <button onClick={() => fileRef.current?.click()} className={`${btnGhost} justify-center`}><Upload size={14} /> {fileName || 'Choose CSV file'}</button>
            <select className={selectCls} value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="BIOMETRIC">Source: biometric device</option>
              <option value="IMPORT">Source: spreadsheet import</option>
            </select>
            <button data-tour="attendance-import-preview" disabled={!csv || run.isPending} onClick={() => run.mutate(false)} className={`${btnPrimary} justify-center`}>{run.isPending && !run.variables && <Spinner size={14} onDark />}Preview</button>
          </div>
        </div>
      </div>

      {result && (
        <div className={`${card} p-5`}>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <span className="text-sm"><b>{result.total}</b> rows · <b className="text-emerald-700">{result.valid}</b> valid · <b className="text-red-600">{result.errors}</b> errors{result.merged ? <> · {result.merged} merged</> : null}</span>
            {result.committed && <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">Imported {result.imported}{result.failures?.length ? `, ${result.failures.length} failed` : ''}</span>}
            <label className="flex items-center gap-1.5 text-xs text-gray-500"><input type="checkbox" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} /> Only problems</label>
            <div className="flex-1" />
            {!result.committed && <button disabled={!result.valid || run.isPending} onClick={() => run.mutate(true)} className={btnPrimary}>{run.isPending && run.variables ? <Spinner size={14} onDark /> : <Upload size={14} />} Import {result.valid} valid row(s)</button>}
          </div>
          <div className="overflow-y-auto max-h-[60vh]">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-white"><tr className="text-left text-gray-400 uppercase text-[10px] border-b border-gray-100">
                <th className="hidden sm:table-cell py-2 pr-3">Line</th><th className="hidden md:table-cell pr-3">Code</th><th className="py-2 pr-3">Employee</th><th className="pr-3">Date</th><th className="hidden lg:table-cell pr-3">In</th><th className="hidden lg:table-cell pr-3">Out</th><th className="pr-3">Result</th>
              </tr></thead>
              <tbody>
                {rows.map((r: any) => (
                  <tr key={r.line} className={`border-b border-gray-50 ${r.ok ? '' : r.error?.startsWith('Merged') ? 'text-gray-400' : 'bg-red-50/50'}`}>
                    <td className="hidden sm:table-cell py-1.5 pr-3 text-gray-400 tabular-nums">{r.line}</td><td className="hidden md:table-cell pr-3 font-mono whitespace-nowrap">{r.employeeCode}</td>
                    <td className="py-1.5 pr-3 max-w-0 w-[30%]"><div className="truncate" title={r.employeeName || ''}>{r.employeeName || '—'}</div><div className="md:hidden text-[10px] text-gray-400 truncate"><span className="sm:hidden">#{r.line} · </span><span className="font-mono">{r.employeeCode}</span></div></td>
                    <td className="pr-3 whitespace-nowrap tabular-nums">{r.date}<div className="lg:hidden text-[10px] text-gray-400">{r.checkIn || '—'}–{r.checkOut || '—'}</div></td><td className="hidden lg:table-cell pr-3 tabular-nums">{r.checkIn || '—'}</td><td className="hidden lg:table-cell pr-3 tabular-nums">{r.checkOut || '—'}</td>
                    <td className="pr-3">{r.ok ? (
                      <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5"><Pill map={ATT_STATUS} value={r.computed?.status || 'PRESENT'} />{r.computed?.hoursWorked != null && <span>{r.computed.hoursWorked}h{r.computed.overtime ? ` · OT ${r.computed.overtime}h` : ''}{r.computed.lateMinutes ? ` · late ${r.computed.lateMinutes}m` : ''}</span>}</span>
                    ) : <span className="inline-flex items-start gap-1 text-red-600 break-words"><FileWarning size={12} className="shrink-0 mt-px" /> {r.error}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
