'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Briefcase, Building2, MapPin, Pencil, Plus, Square, User } from 'lucide-react';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import Modal from '@/components/admin/Modal';
import { Spinner } from '@/components/ui/Loaders';
import { Empty, btn, dateInput, errMsg, fmtDate, inputSm, money } from './EmployeeUi';

const PER: Record<string, string> = { HOURLY: 'hr', DAILY: 'day', MONTHLY: 'month' };

export function EmployeeAssignmentModal({ employee, record, open, onClose }: { employee: any; record?: any; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: options } = useQuery({ queryKey: ['employee-options'], queryFn: () => api.get('/employees/options').then((r) => r.data), enabled: open });
  const [clientId, setClientId] = useState<string>(record?.clientId || '');
  const save = useMutation({
    mutationFn: (payload: any) => record ? api.put(`/outsourcing/${record.id}`, payload) : api.post('/outsourcing', payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employee', employee.id] });
      qc.invalidateQueries({ queryKey: ['employee-logs', employee.id] });
      toast.success(record ? 'Assignment updated' : 'Assignment started');
      onClose();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  if (!open) return null;
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const p: any = Object.fromEntries(new FormData(e.currentTarget).entries());
    p.employeeId = employee.id;
    p.insurance = p.insurance === 'on';
    if (!p.clientName && clientId) p.clientName = options?.clients?.find((c: any) => c.id === clientId)?.companyName;
    save.mutate(p);
  };
  const r = record || {};
  return (
    <Modal isOpen onClose={onClose} title={record ? 'Edit assignment' : 'Start new assignment'} size="lg">
      <form onSubmit={submit} className="space-y-4">
        {!record && employee.currentAssignment && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
            The current assignment at <b>{employee.currentAssignment.client?.companyName || employee.currentAssignment.clientName}</b> will be ended the day before the new start date.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label">Client</label>
            <select name="clientId" value={clientId} onChange={(e) => setClientId(e.target.value)} className={inputSm}>
              <option value="">— Not a CRM client —</option>
              {(options?.clients || []).map((c: any) => <option key={c.id} value={c.id}>{c.companyName}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Client name {clientId ? '' : '*'}</label>
            <input name="clientName" defaultValue={r.clientName || ''} required={!clientId} className={inputSm} placeholder={clientId ? 'From CRM' : 'Company name'} />
          </div>
          <div><label className="label">Site / location</label><input name="siteLocation" defaultValue={r.siteLocation || ''} className={inputSm} /></div>
          <div><label className="label">Designation *</label><input name="designation" required defaultValue={r.designation || employee.designation} className={inputSm} /></div>
          <div><label className="label">Start date *</label><input name="startDate" type="date" required defaultValue={dateInput(r.startDate) || dateInput(new Date())} className={inputSm} /></div>
          <div><label className="label">End date</label><input name="endDate" type="date" defaultValue={dateInput(r.endDate)} className={inputSm} /></div>
          <div><label className="label">Salary (paid to employee) *</label><input name="salary" type="number" step="0.01" min="0" required defaultValue={r.salary ?? employee.basicSalary} className={inputSm} /></div>
          <div><label className="label">Hours per day</label><input name="hoursPerDay" type="number" step="0.5" min="1" max="24" defaultValue={r.hoursPerDay ?? 8} className={inputSm} /></div>
          <div><label className="label">Billing rate (to client)</label><input name="billingRate" type="number" step="0.01" min="0" defaultValue={r.billingRate ?? ''} className={inputSm} /></div>
          <div>
            <label className="label">Billing type</label>
            <select name="billingType" defaultValue={r.billingType || 'MONTHLY'} className={inputSm}>
              <option value="MONTHLY">Monthly</option><option value="DAILY">Daily</option><option value="HOURLY">Hourly</option>
            </select>
          </div>
          <div><label className="label">Overtime rate</label><input name="overtimeRate" type="number" step="0.01" min="0" defaultValue={r.overtimeRate ?? ''} className={inputSm} /></div>
          <div><label className="label">Visa status</label><input name="visaStatus" defaultValue={r.visaStatus || ''} className={inputSm} placeholder="Company visa" /></div>
          <div><label className="label">Supervisor</label><input name="supervisorName" defaultValue={r.supervisorName || ''} className={inputSm} /></div>
          <div><label className="label">Supervisor email</label><input name="supervisorEmail" type="email" defaultValue={r.supervisorEmail || ''} className={inputSm} /></div>
          <div><label className="label">Accommodation</label><input name="accommodation" defaultValue={r.accommodation || ''} className={inputSm} /></div>
          <label className="flex items-center gap-2 pt-6 text-sm text-gray-700"><input type="checkbox" name="insurance" defaultChecked={!!r.insurance} /> Medical insurance provided</label>
          <div className="sm:col-span-2"><label className="label">Notes</label><textarea name="notes" rows={2} defaultValue={r.notes || ''} className={`${inputSm} resize-none`} /></div>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.ghost}>Cancel</button>
          <button disabled={save.isPending} className={btn.primary}>{save.isPending && <Spinner size={14} onDark />}{save.isPending ? 'Saving…' : record ? 'Save' : 'Start assignment'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function EmployeeAssignmentsTab({ employee }: { employee: any }) {
  const qc = useQueryClient();
  const can = useCan();
  const canEdit = can('employees', 'edit');
  const [editing, setEditing] = useState<any>(null);
  const [creating, setCreating] = useState(false);
  const end = useMutation({
    mutationFn: ({ id, endDate }: { id: string; endDate: string }) => api.post(`/outsourcing/${id}/end`, { endDate }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['employee', employee.id] }); qc.invalidateQueries({ queryKey: ['employee-logs', employee.id] }); toast.success('Assignment ended'); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const list: any[] = employee.outsourcings || [];
  const currentId = employee.currentAssignment?.id;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-gray-900">Client assignments</h3>
          <p className="text-xs text-gray-400">Where this employee has been deployed, with billing terms.</p>
        </div>
        {canEdit && <button data-tour="employee-new-assignment" onClick={() => setCreating(true)} className={btn.primary}><Plus size={14} /> New assignment</button>}
      </div>
      {list.length === 0 ? (
        <Empty icon={Briefcase} title="No assignments yet" hint="Deploy this employee to a client site to start tracking billing and timesheets." />
      ) : (
        <ol className="relative space-y-3 border-l-2 border-gray-100 pl-5">
          {list.map((a) => {
            const current = a.id === currentId;
            return (
              <li key={a.id} className="relative">
                <span className={`absolute -left-[27px] top-5 h-3 w-3 rounded-full ring-4 ring-gray-50 ${current ? 'bg-emerald-500' : a.isActive ? 'bg-amber-500' : 'bg-gray-300'}`} />
                <div className={`rounded-2xl border bg-white p-4 shadow-sm ${current ? 'border-emerald-200' : 'border-gray-100'}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Building2 size={14} className="text-amber-600" />
                        {a.clientId ? (
                          <Link href={`/admin/crm/clients/${a.clientId}`} className="text-sm font-bold text-gray-900 hover:text-primary-500 hover:underline">{a.client?.companyName || a.clientName}</Link>
                        ) : <span className="text-sm font-bold text-gray-900">{a.clientName}</span>}
                        {current && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">Current</span>}
                        {!a.isActive && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-500">Ended</span>}
                      </div>
                      <p className="mt-0.5 text-xs text-gray-500">{a.designation} · {fmtDate(a.startDate)} → {a.endDate ? fmtDate(a.endDate) : 'ongoing'}</p>
                    </div>
                    {canEdit && (
                      <div className="flex gap-1">
                        <button onClick={() => setEditing(a)} className={btn.icon} title="Edit"><Pencil size={14} /></button>
                        {a.isActive && (
                          <button title="End assignment" className={btn.icon} disabled={end.isPending && end.variables?.id === a.id}
                            onClick={() => {
                              const d = prompt('End date (YYYY-MM-DD)', new Date().toISOString().slice(0, 10));
                              if (d) end.mutate({ id: a.id, endDate: d });
                            }}>{end.isPending && end.variables?.id === a.id ? <Spinner size={14} /> : <Square size={14} />}</button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                    <div><p className="text-gray-400">Site</p><p className="flex items-center gap-1 font-semibold text-gray-700"><MapPin size={11} />{a.siteLocation || '—'}</p></div>
                    <div><p className="text-gray-400">Billing</p><p className="font-semibold text-gray-700">{a.billingRate ? `${money(a.billingRate, a.currency, 2)}/${PER[a.billingType] || 'month'}` : '—'}</p></div>
                    <div><p className="text-gray-400">Salary / OT rate</p><p className="font-semibold text-gray-700">{money(a.salary, a.currency)}{a.overtimeRate ? ` · OT ${a.overtimeRate}` : ''}</p></div>
                    <div><p className="text-gray-400">Supervisor</p><p className="flex items-center gap-1 truncate font-semibold text-gray-700"><User size={11} />{a.supervisorName || '—'}</p>{a.supervisorEmail && <p className="truncate text-gray-400">{a.supervisorEmail}</p>}</div>
                  </div>
                  {a.notes && <p className="mt-2 whitespace-pre-line text-xs text-gray-500">{a.notes}</p>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <EmployeeAssignmentModal employee={employee} open={creating} onClose={() => setCreating(false)} />
      {editing && <EmployeeAssignmentModal employee={employee} record={editing} open onClose={() => setEditing(null)} />}
    </div>
  );
}
