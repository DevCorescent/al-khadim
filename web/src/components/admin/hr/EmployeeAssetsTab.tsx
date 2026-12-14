'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Package, Plus, RotateCcw, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import Modal from '@/components/admin/Modal';
import { Spinner } from '@/components/ui/Loaders';
import { ASSET_TYPES, Empty, Kpi, btn, dateInput, errMsg, fmtDate, humanize, inputSm, money } from './EmployeeUi';

export function EmployeeAssetModal({ employeeId, open, onClose }: { employeeId: string; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (p: any) => api.post(`/employees/${employeeId}/assets`, p),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employee', employeeId] });
      qc.invalidateQueries({ queryKey: ['employee-logs', employeeId] });
      toast.success('Asset issued'); onClose();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  if (!open) return null;
  return (
    <Modal isOpen onClose={onClose} title="Issue asset">
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(Object.fromEntries(new FormData(e.currentTarget).entries())); }} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className="label">Type *</label><select name="type" className={inputSm}>{ASSET_TYPES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}</select></div>
          <div><label className="label">Name *</label><input name="name" required className={inputSm} placeholder="Dell Latitude 5440" /></div>
          <div><label className="label">Serial / ID no.</label><input name="serialNo" className={inputSm} /></div>
          <div><label className="label">Value (AED)</label><input name="value" type="number" min="0" step="0.01" className={inputSm} /></div>
          <div><label className="label">Issued on</label><input name="assignedAt" type="date" defaultValue={dateInput(new Date())} className={inputSm} /></div>
          <div><label className="label">Condition</label><input name="condition" className={inputSm} placeholder="New / Good / Used" /></div>
          <div className="sm:col-span-2"><label className="label">Notes</label><textarea name="notes" rows={2} className={`${inputSm} resize-none`} /></div>
        </div>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={btn.ghost}>Cancel</button><button disabled={save.isPending} className={btn.primary}>{save.isPending && <Spinner size={14} onDark />}Issue</button></div>
      </form>
    </Modal>
  );
}

export default function EmployeeAssetsTab({ employee, onIssue }: { employee: any; onIssue: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const canEdit = can('employees', 'edit');
  const refresh = () => { qc.invalidateQueries({ queryKey: ['employee', employee.id] }); qc.invalidateQueries({ queryKey: ['employee-logs', employee.id] }); };
  const ret = useMutation({
    mutationFn: ({ id, condition }: { id: string; condition?: string }) => api.post(`/hr/assets/${id}/return`, { condition }),
    onSuccess: () => { refresh(); toast.success('Marked returned'); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/hr/assets/${id}`),
    onSuccess: () => { refresh(); toast.success('Asset record deleted'); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const assets: any[] = employee.assets || [];
  const out = assets.filter((a) => !a.returnedAt);
  const exited = employee.status === 'TERMINATED' || employee.status === 'RESIGNED';

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Currently issued" value={out.length} icon={Package} tone="navy" />
        <Kpi label="Value issued" value={money(out.reduce((s, a) => s + (a.value || 0), 0))} tone="gold" />
        <Kpi label="Returned" value={assets.length - out.length} tone="slate" />
        <Kpi label="Lifetime value" value={money(assets.reduce((s, a) => s + (a.value || 0), 0))} tone="slate" />
      </div>
      {exited && out.length > 0 && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">This employee has exited but still holds {out.length} asset{out.length === 1 ? '' : 's'} — recover them or deduct from the final settlement.</p>
      )}
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-gray-900">Assets</h3>
        {canEdit && <button data-tour="employee-issue-asset" onClick={onIssue} className={btn.primary}><Plus size={14} /> Issue asset</button>}
      </div>
      {assets.length === 0 ? <Empty icon={Package} title="No assets issued" hint="Laptops, SIM cards, PPE, uniforms, vehicles and accommodation keys can be tracked here." /> : (
        <div className="overflow-x-auto rounded-2xl border border-gray-100 bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead className="bg-gray-50/70 text-left text-[11px] uppercase tracking-wide text-gray-400">
              <tr><th className="px-5 py-2">Asset</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Serial</th><th className="px-3 py-2 text-right">Value</th><th className="px-3 py-2">Issued</th><th className="px-3 py-2">Returned</th><th className="px-3 py-2" /></tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {assets.map((a) => (
                <tr key={a.id} className={a.returnedAt ? 'text-gray-400' : ''}>
                  <td className="px-5 py-2.5"><p className="font-semibold text-gray-800">{a.name}</p>{a.condition && <p className="text-xs text-gray-400">{a.condition}</p>}</td>
                  <td className="px-3 py-2.5">{humanize(a.type)}</td>
                  <td className="px-3 py-2.5 font-mono text-xs">{a.serialNo || '—'}</td>
                  <td className="px-3 py-2.5 text-right">{a.value ? money(a.value) : '—'}</td>
                  <td className="px-3 py-2.5">{fmtDate(a.assignedAt)}</td>
                  <td className="px-3 py-2.5">{a.returnedAt ? fmtDate(a.returnedAt) : <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${exited ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'}`}>{exited ? 'Overdue' : 'With employee'}</span>}</td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    {canEdit && !a.returnedAt && (
                      <button title="Mark returned" disabled={ret.isPending && ret.variables?.id === a.id} className={btn.icon} onClick={() => { const c = prompt('Condition on return (optional)', a.condition || 'Good'); if (c !== null) ret.mutate({ id: a.id, condition: c }); }}>{ret.isPending && ret.variables?.id === a.id ? <Spinner size={14} /> : <RotateCcw size={14} />}</button>
                    )}
                    {canEdit && <button title="Delete" disabled={del.isPending && del.variables === a.id} className={`${btn.icon} hover:!text-red-600`} onClick={() => { if (confirm(`Delete asset record "${a.name}"?`)) del.mutate(a.id); }}>{del.isPending && del.variables === a.id ? <Spinner size={14} /> : <Trash2 size={14} />}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
