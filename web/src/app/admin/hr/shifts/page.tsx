'use client';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Clock, Moon, Plus, Pencil, Trash2, Star, Users, Sparkles, Search, CheckSquare, Square } from 'lucide-react';
import api from '@/lib/api';
import Modal from '@/components/admin/Modal';
import { CardGridSkeleton, InlineLoader, Spinner } from '@/components/ui/Loaders';
import {
  PageHeader, WEEKDAYS, apiError, btnGhost, btnPrimary, card, inputCls, selectCls, Empty, useEmployeeOptions,
} from '@/components/admin/time/ui';

interface Shift {
  id: string; name: string; startTime: string; endTime: string; breakMinutes: number; graceMinutes: number;
  workDays: number[]; overtimeAfterHours: number; isDefault: boolean; isActive: boolean; employeeCount: number; overnight: boolean;
}

const blank = { name: '', startTime: '09:00', endTime: '18:00', breakMinutes: 60, graceMinutes: 10, workDays: [1, 2, 3, 4, 5], overtimeAfterHours: 8, isDefault: false, isActive: true };

function hoursOf(s: Pick<Shift, 'startTime' | 'endTime' | 'breakMinutes'>) {
  const [h1, m1] = s.startTime.split(':').map(Number);
  const [h2, m2] = s.endTime.split(':').map(Number);
  let mins = h2 * 60 + m2 - (h1 * 60 + m1);
  if (mins <= 0) mins += 24 * 60;
  return Math.round(((mins - s.breakMinutes) / 60) * 100) / 100;
}

export default function ShiftsPage() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<any | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);

  const { data: shifts = [], isLoading } = useQuery<Shift[]>({
    queryKey: ['shifts', 'all'],
    queryFn: () => api.get('/shifts?includeInactive=true').then((r) => r.data),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['shifts'] });
    qc.invalidateQueries({ queryKey: ['time-lookups'] });
    qc.invalidateQueries({ queryKey: ['time-employees'] });
  };

  const save = useMutation({
    mutationFn: (s: any) => (s.id ? api.put(`/shifts/${s.id}`, s) : api.post('/shifts', s)),
    onSuccess: () => { toast.success('Shift saved'); setEditing(null); refresh(); },
    onError: (e) => toast.error(apiError(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/shifts/${id}`),
    onSuccess: () => { toast.success('Shift deleted'); refresh(); },
    onError: (e) => toast.error(apiError(e)),
  });
  const seed = useMutation({
    mutationFn: () => api.post('/shifts/seed'),
    onSuccess: (r) => { toast.success(r.data.created.length ? `Added ${r.data.created.length} standard shifts` : 'Standard shifts already exist'); refresh(); },
    onError: (e) => toast.error(apiError(e)),
  });
  const makeDefault = useMutation({
    mutationFn: (id: string) => api.put(`/shifts/${id}`, { isDefault: true }),
    onSuccess: () => { toast.success('Default shift updated'); refresh(); },
    onError: (e) => toast.error(apiError(e)),
  });

  return (
    <div className="p-1 sm:p-2">
      <PageHeader title="Shifts" subtitle="Working hours, breaks, grace period and work days used to compute attendance, lateness and overtime">
        <button data-tour="shifts-seed" onClick={() => seed.mutate()} className={btnGhost} disabled={seed.isPending}>{seed.isPending ? <Spinner size={14} /> : <Sparkles size={14} />} Add standard shifts</button>
        <button data-tour="shifts-assign" onClick={() => setAssignOpen(true)} className={btnGhost}><Users size={14} /> Assign employees</button>
        <button data-tour="shifts-new" onClick={() => setEditing({ ...blank })} className={btnPrimary}><Plus size={14} /> New shift</button>
      </PageHeader>

      {isLoading ? <CardGridSkeleton count={6} /> : !shifts.length ? (
        <Empty icon={Clock} title="No shifts yet" text="Add the standard UAE shifts (General 9–6, Site 7–4, Night 10pm–7am) or create your own.">
          <button onClick={() => seed.mutate()} disabled={seed.isPending} className={btnPrimary}>{seed.isPending ? <Spinner size={14} onDark /> : <Sparkles size={14} />} Add standard shifts</button>
        </Empty>
      ) : (
        <div data-tour="shifts-list" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shifts.map((s) => (
            <div key={s.id} className={`${card} p-5 ${s.isActive ? '' : 'opacity-60'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${s.overnight ? 'bg-primary-400 text-amber-300' : 'bg-amber-50 text-amber-600'}`}>
                    {s.overnight ? <Moon size={18} /> : <Clock size={18} />}
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 truncate">{s.name}</p>
                    <p className="text-xs text-gray-500">{s.startTime} – {s.endTime}{s.overnight ? ' (next day)' : ''} · {hoursOf(s)}h net</p>
                  </div>
                </div>
                {s.isDefault ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200"><Star size={10} /> Default</span>
                ) : !s.isActive ? <span className="text-[11px] font-semibold text-gray-400">Inactive</span> : null}
              </div>
              <div className="mt-4 flex gap-1">
                {WEEKDAYS.map((d, i) => (
                  <span key={d} className={`flex-1 text-center rounded-lg py-1 text-[11px] font-semibold ${s.workDays.includes(i) ? 'bg-primary-400 text-white' : 'bg-gray-50 text-gray-400'}`}>{d[0]}{d[1]}</span>
                ))}
              </div>
              <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-gray-50 py-2"><dt className="text-[10px] uppercase text-gray-400 font-semibold">Break</dt><dd className="text-sm font-bold text-gray-800">{s.breakMinutes}m</dd></div>
                <div className="rounded-xl bg-gray-50 py-2"><dt className="text-[10px] uppercase text-gray-400 font-semibold">Grace</dt><dd className="text-sm font-bold text-gray-800">{s.graceMinutes}m</dd></div>
                <div className="rounded-xl bg-gray-50 py-2"><dt className="text-[10px] uppercase text-gray-400 font-semibold">OT after</dt><dd className="text-sm font-bold text-gray-800">{s.overtimeAfterHours}h</dd></div>
              </dl>
              <div className="mt-4 flex items-center justify-between">
                <span className="text-xs text-gray-500"><Users size={12} className="inline mr-1" />{s.employeeCount} employee{s.employeeCount === 1 ? '' : 's'}</span>
                <div className="flex gap-1">
                  {!s.isDefault && s.isActive && (
                    <button disabled={makeDefault.isPending} onClick={() => makeDefault.mutate(s.id)} title="Make default" className="p-1.5 rounded-lg text-amber-500 hover:bg-amber-50 disabled:opacity-60">{makeDefault.isPending && makeDefault.variables === s.id ? <Spinner size={14} /> : <Star size={14} />}</button>
                  )}
                  <button onClick={() => setEditing({ ...s })} title="Edit" className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"><Pencil size={14} /></button>
                  <button disabled={remove.isPending && remove.variables === s.id} onClick={() => { if (confirm(`Delete "${s.name}"? ${s.employeeCount} employee(s) will fall back to the default shift.`)) remove.mutate(s.id); }}
                    title="Delete" className="p-1.5 rounded-lg text-red-400 hover:bg-red-50 disabled:opacity-60">{remove.isPending && remove.variables === s.id ? <Spinner size={14} /> : <Trash2 size={14} />}</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="mt-6 text-xs text-gray-500 max-w-3xl leading-relaxed">
        Hours worked = check-out − check-in − break (the break is deducted when the span is over 5 hours). An arrival after the grace period
        counts as late (minutes after the shift start). Hours beyond “OT after” are overtime; every hour worked on a non-work day or public holiday is overtime.
        Employees without a shift use the default shift.
      </p>

      {editing && <ShiftModal shift={editing} onClose={() => setEditing(null)} onSave={(s) => save.mutate(s)} saving={save.isPending} />}
      {assignOpen && <AssignModal shifts={shifts.filter((s) => s.isActive)} onClose={() => setAssignOpen(false)} onDone={refresh} />}
    </div>
  );
}

function ShiftModal({ shift, onClose, onSave, saving }: { shift: any; onClose: () => void; onSave: (s: any) => void; saving: boolean }) {
  const [s, setS] = useState<any>(shift);
  const set = (k: string, v: any) => setS((p: any) => ({ ...p, [k]: v }));
  const toggleDay = (d: number) => set('workDays', s.workDays.includes(d) ? s.workDays.filter((x: number) => x !== d) : [...s.workDays, d].sort());
  return (
    <Modal isOpen onClose={onClose} title={s.id ? 'Edit shift' : 'New shift'}>
      <form onSubmit={(e) => { e.preventDefault(); onSave({ ...s, breakMinutes: Number(s.breakMinutes), graceMinutes: Number(s.graceMinutes), overtimeAfterHours: Number(s.overtimeAfterHours) }); }} className="space-y-4">
        <div><label className="label">Name *</label><input className="input" required value={s.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Site 7–4 (Mon–Sat)" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Start</label><input type="time" className="input" required value={s.startTime} onChange={(e) => set('startTime', e.target.value)} /></div>
          <div><label className="label">End</label><input type="time" className="input" required value={s.endTime} onChange={(e) => set('endTime', e.target.value)} /></div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div><label className="label">Break (min)</label><input type="number" min={0} className="input" value={s.breakMinutes} onChange={(e) => set('breakMinutes', e.target.value)} /></div>
          <div><label className="label">Grace (min)</label><input type="number" min={0} className="input" value={s.graceMinutes} onChange={(e) => set('graceMinutes', e.target.value)} /></div>
          <div><label className="label">OT after (h)</label><input type="number" min={0} step="0.5" className="input" value={s.overtimeAfterHours} onChange={(e) => set('overtimeAfterHours', e.target.value)} /></div>
        </div>
        <div>
          <label className="label">Work days</label>
          <div className="flex gap-1.5">
            {WEEKDAYS.map((d, i) => (
              <button type="button" key={d} onClick={() => toggleDay(i)}
                className={`flex-1 rounded-lg py-2 text-xs font-semibold transition-colors ${s.workDays.includes(i) ? 'bg-primary-400 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}>{d}</button>
            ))}
          </div>
          <p className="text-[11px] text-gray-400 mt-1">UAE standard week is Monday–Friday; many client sites run Monday–Saturday.</p>
        </div>
        <div className="flex gap-5 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={s.isDefault} onChange={(e) => set('isDefault', e.target.checked)} /> Default shift</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={s.isActive} onChange={(e) => set('isActive', e.target.checked)} /> Active</label>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={btnGhost}>Cancel</button>
          <button type="submit" disabled={saving || !s.workDays.length} className={btnPrimary}>{saving && <Spinner size={14} onDark />}{saving ? 'Saving…' : 'Save shift'}</button>
        </div>
      </form>
    </Modal>
  );
}

function AssignModal({ shifts, onClose, onDone }: { shifts: Shift[]; onClose: () => void; onDone: () => void }) {
  const { data: employees = [], isLoading } = useEmployeeOptions();
  const [search, setSearch] = useState('');
  const [filterShift, setFilterShift] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState(shifts.find((s) => s.isDefault)?.id || shifts[0]?.id || '');
  const shown = useMemo(() => employees.filter((e) => {
    if (filterShift === 'none' ? e.shiftId : filterShift && e.shiftId !== filterShift) return false;
    const q = search.toLowerCase();
    return !q || `${e.firstName} ${e.lastName} ${e.employeeId} ${e.department || ''}`.toLowerCase().includes(q);
  }), [employees, search, filterShift]);
  const allOn = shown.length > 0 && shown.every((e) => selected.has(e.id));
  const assign = useMutation({
    mutationFn: () => api.post('/shifts/assign', { employeeIds: Array.from(selected), shiftId: target || null }),
    onSuccess: (r) => { toast.success(`${r.data.updated} employee(s) updated`); onDone(); onClose(); },
    onError: (e) => toast.error(apiError(e)),
  });
  return (
    <Modal isOpen onClose={onClose} title="Assign shift to employees" size="lg">
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input className={`${inputCls} w-full pl-8`} placeholder="Search employees" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select className={selectCls} value={filterShift} onChange={(e) => setFilterShift(e.target.value)}>
            <option value="">Any current shift</option>
            <option value="none">No shift (default)</option>
            {shifts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div className="max-h-[45vh] overflow-y-auto rounded-xl border border-gray-100 divide-y divide-gray-50">
          <button type="button" onClick={() => setSelected(allOn ? new Set() : new Set(shown.map((e) => e.id)))}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-gray-500 bg-gray-50 sticky top-0">
            {allOn ? <CheckSquare size={14} /> : <Square size={14} />} Select all shown ({shown.length})
          </button>
          {isLoading ? <InlineLoader label="Loading employees…" /> : shown.map((e) => (
            <label key={e.id} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-gray-50 cursor-pointer">
              <input type="checkbox" checked={selected.has(e.id)} onChange={() => setSelected((p) => { const n = new Set(p); n.has(e.id) ? n.delete(e.id) : n.add(e.id); return n; })} />
              <span className="flex-1 min-w-0"><span className="font-medium text-gray-900">{e.firstName} {e.lastName}</span> <span className="text-gray-400 text-xs">{e.employeeId} · {e.designation}</span></span>
              <span className="text-xs text-gray-500">{e.shift?.name || 'Default'}</span>
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <span className="text-sm text-gray-500 mr-auto">{selected.size} selected</span>
          <select className={selectCls} value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Clear (use default)</option>
            {shifts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button disabled={!selected.size || assign.isPending} onClick={() => assign.mutate()} className={btnPrimary}>{assign.isPending && <Spinner size={14} onDark />}Assign</button>
        </div>
      </div>
    </Modal>
  );
}
