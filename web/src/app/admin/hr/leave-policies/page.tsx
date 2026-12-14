'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { CalendarHeart, Plus, Pencil, Trash2, Sparkles, FileCheck2 } from 'lucide-react';
import api from '@/lib/api';
import Modal from '@/components/admin/Modal';
import { PageHeader, apiError, btnGhost, btnPrimary, card, Empty } from '@/components/admin/time/ui';
import { CardGridSkeleton, Spinner } from '@/components/ui/Loaders';

interface Policy {
  id: string; code: string; name: string; daysPerYear: number; paid: boolean; accrual: string; carryForwardMax: number;
  minServiceMonths: number; requiresDocument: boolean; gender: string | null; description: string | null; color: string | null; isActive: boolean;
}

const blank = { code: '', name: '', daysPerYear: 0, paid: true, accrual: 'YEARLY', carryForwardMax: 0, minServiceMonths: 0, requiresDocument: false, gender: '', description: '', color: '#102638', isActive: true };
const ACCRUAL: Record<string, string> = { MONTHLY: 'Accrues monthly', YEARLY: 'Granted yearly (pro-rated)', NONE: 'Per event' };

export default function LeavePoliciesPage() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<any | null>(null);
  const { data: policies = [], isLoading } = useQuery<Policy[]>({
    queryKey: ['leave-policies', 'all'],
    queryFn: () => api.get('/leave-policies?includeInactive=true').then((r) => r.data),
  });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['leave-policies'] }); qc.invalidateQueries({ queryKey: ['time-lookups'] }); qc.invalidateQueries({ queryKey: ['leave-balances'] }); };
  const save = useMutation({
    mutationFn: (p: any) => (p.id ? api.put(`/leave-policies/${p.id}`, p) : api.post('/leave-policies', p)),
    onSuccess: () => { toast.success('Policy saved'); setEditing(null); refresh(); },
    onError: (e) => toast.error(apiError(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/leave-policies/${id}`),
    onSuccess: (r) => { toast.success(r.data.message); refresh(); },
    onError: (e) => toast.error(apiError(e)),
  });
  const seed = useMutation({
    mutationFn: () => api.post('/leave-policies/seed'),
    onSuccess: (r) => { toast.success(r.data.created.length ? `Added ${r.data.created.length} UAE policies` : 'UAE policies already exist'); refresh(); },
    onError: (e) => toast.error(apiError(e)),
  });

  return (
    <div className="p-1 sm:p-2">
      <PageHeader title="Leave policies" subtitle="Leave types, entitlements and accrual rules (UAE Federal Decree-Law 33/2021 defaults)">
        <button data-tour="leave-policies-seed" onClick={() => seed.mutate()} disabled={seed.isPending} className={btnGhost}>{seed.isPending ? <Spinner size={14} /> : <Sparkles size={14} />} Add UAE statutory policies</button>
        <button data-tour="leave-policies-new" onClick={() => setEditing({ ...blank })} className={btnPrimary}><Plus size={14} /> New policy</button>
      </PageHeader>

      {isLoading ? <CardGridSkeleton count={6} /> : !policies.length ? (
        <Empty icon={CalendarHeart} title="No leave policies" text="Add the UAE statutory leave types: annual, sick, maternity, parental, bereavement, study, Hajj and unpaid.">
          <button onClick={() => seed.mutate()} disabled={seed.isPending} className={btnPrimary}>{seed.isPending ? <Spinner size={14} onDark /> : <Sparkles size={14} />} Add UAE policies</button>
        </Empty>
      ) : (
        <div data-tour="leave-policies-list" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {policies.map((p) => (
            <div key={p.id} className={`${card} p-5 flex flex-col ${p.isActive ? '' : 'opacity-60'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="w-3 h-10 rounded-full" style={{ background: p.color || '#102638' }} />
                  <div>
                    <p className="font-semibold text-gray-900">{p.name}</p>
                    <p className="text-[11px] font-mono text-gray-400">{p.code}</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-2xl font-bold text-gray-900 leading-none">{!p.paid && p.daysPerYear <= 0 ? '∞' : p.daysPerYear}</p>
                  <p className="text-[10px] uppercase font-semibold text-gray-400">days{p.accrual !== 'NONE' ? ' / yr' : ''}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                <span className={`rounded-full px-2 py-0.5 ring-1 ring-inset ${p.paid ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-gray-100 text-gray-600 ring-gray-200'}`}>{p.paid ? 'Paid' : 'Unpaid'}</span>
                <span className="rounded-full px-2 py-0.5 bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200">{ACCRUAL[p.accrual] || p.accrual}</span>
                {p.minServiceMonths > 0 && <span className="rounded-full px-2 py-0.5 bg-gray-50 text-gray-600 ring-1 ring-inset ring-gray-200">After {p.minServiceMonths} mo</span>}
                {p.carryForwardMax > 0 && <span className="rounded-full px-2 py-0.5 bg-gray-50 text-gray-600 ring-1 ring-inset ring-gray-200">Carry ≤ {p.carryForwardMax}</span>}
                {p.gender && <span className="rounded-full px-2 py-0.5 bg-gray-50 text-gray-600 ring-1 ring-inset ring-gray-200">{p.gender === 'FEMALE' ? 'Female' : 'Male'} only</span>}
                {p.requiresDocument && <span className="rounded-full px-2 py-0.5 bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200"><FileCheck2 size={10} className="inline" /> Document</span>}
                {!p.isActive && <span className="rounded-full px-2 py-0.5 bg-gray-100 text-gray-500">Inactive</span>}
              </div>
              {p.description && <p className="mt-3 text-xs text-gray-500 leading-relaxed flex-1">{p.description}</p>}
              <div className="mt-4 flex justify-end gap-1">
                <button onClick={() => setEditing({ ...p, gender: p.gender || '' })} className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100" title="Edit"><Pencil size={14} /></button>
                <button disabled={remove.isPending && remove.variables === p.id} onClick={() => { if (confirm(`Delete ${p.name}? Policies with leave history are deactivated instead.`)) remove.mutate(p.id); }} className="p-1.5 rounded-lg text-red-400 hover:bg-red-50 disabled:opacity-60" title="Delete">{remove.isPending && remove.variables === p.id ? <Spinner size={14} /> : <Trash2 size={14} />}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className={`${card} mt-6 p-5 text-xs text-gray-600 leading-relaxed max-w-4xl`}>
        <p className="font-semibold text-gray-800 mb-1">How balances are calculated</p>
        Annual leave: nothing before 6 months of service, 2 days per month of service from 6 to 12 months, then 2.5 days a month (30 a year); the balance shows what has accrued to date.
        Other monthly policies accrue daysPerYear ÷ 12 a month; yearly policies are granted at the start of the year, pro-rated for joiners. Per-event policies (maternity,
        parental, bereavement, Hajj) grant the fixed allowance; Hajj only once per employment. Unpaid leave has no limit and is deducted in payroll at basic ÷ 30 per day.
        Days count working days of the employee’s shift excluding public holidays (maternity counts calendar days). Unused days carry forward up to the policy limit.
      </div>

      {editing && <PolicyModal policy={editing} onClose={() => setEditing(null)} onSave={(p) => save.mutate(p)} saving={save.isPending} />}
    </div>
  );
}

function PolicyModal({ policy, onClose, onSave, saving }: { policy: any; onClose: () => void; onSave: (p: any) => void; saving: boolean }) {
  const [p, setP] = useState<any>(policy);
  const set = (k: string, v: any) => setP((x: any) => ({ ...x, [k]: v }));
  return (
    <Modal isOpen onClose={onClose} title={p.id ? `Edit ${p.name}` : 'New leave policy'} size="lg">
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault();
        onSave({ ...p, daysPerYear: Number(p.daysPerYear), carryForwardMax: Number(p.carryForwardMax), minServiceMonths: Number(p.minServiceMonths), gender: p.gender || null });
      }}>
        <div className="grid grid-cols-3 gap-3">
          <div><label className="label">Code *</label><input className="input uppercase" required value={p.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="ANNUAL" /></div>
          <div className="col-span-2"><label className="label">Name *</label><input className="input" required value={p.name} onChange={(e) => set('name', e.target.value)} /></div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div><label className="label">Days per year</label><input type="number" min={0} step="0.5" className="input" value={p.daysPerYear} onChange={(e) => set('daysPerYear', e.target.value)} /></div>
          <div><label className="label">Accrual</label>
            <select className="input" value={p.accrual} onChange={(e) => set('accrual', e.target.value)}>
              <option value="MONTHLY">Monthly</option><option value="YEARLY">Yearly</option><option value="NONE">Per event</option>
            </select>
          </div>
          <div><label className="label">Carry forward max</label><input type="number" min={0} className="input" value={p.carryForwardMax} onChange={(e) => set('carryForwardMax', e.target.value)} /></div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div><label className="label">Min service (months)</label><input type="number" min={0} className="input" value={p.minServiceMonths} onChange={(e) => set('minServiceMonths', e.target.value)} /></div>
          <div><label className="label">Gender</label>
            <select className="input" value={p.gender} onChange={(e) => set('gender', e.target.value)}>
              <option value="">All</option><option value="FEMALE">Female</option><option value="MALE">Male</option>
            </select>
          </div>
          <div><label className="label">Colour</label><input type="color" className="input h-10 p-1" value={p.color || '#102638'} onChange={(e) => set('color', e.target.value)} /></div>
        </div>
        <div className="flex flex-wrap gap-5 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={p.paid} onChange={(e) => set('paid', e.target.checked)} /> Paid</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={p.requiresDocument} onChange={(e) => set('requiresDocument', e.target.checked)} /> Requires a document</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={p.isActive} onChange={(e) => set('isActive', e.target.checked)} /> Active</label>
        </div>
        <p className="text-[11px] text-gray-400">Unpaid with 0 days per year = unlimited (no balance check).</p>
        <div><label className="label">Description</label><textarea rows={3} className="input" value={p.description || ''} onChange={(e) => set('description', e.target.value)} /></div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnGhost}>Cancel</button>
          <button type="submit" disabled={saving} className={btnPrimary}>{saving && <Spinner size={14} onDark />}{saving ? 'Saving…' : 'Save policy'}</button>
        </div>
      </form>
    </Modal>
  );
}
