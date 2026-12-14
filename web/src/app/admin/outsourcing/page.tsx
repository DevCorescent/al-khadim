'use client';
import { useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import DataTable from '@/components/admin/DataTable';
import Modal from '@/components/admin/Modal';
import { Spinner } from '@/components/ui/Loaders';
import toast from 'react-hot-toast';
import { Pencil, Trash2, StopCircle } from 'lucide-react';
import { dateInput, fmtDate, money } from '@/components/admin/hr/EmployeeUi';

const PER: Record<string, string> = { HOURLY: 'hr', DAILY: 'day', MONTHLY: 'mo' };

const columns = [
  { key: 'employee', label: 'Employee', primary: true, render: (_: any, r: any) => r.employee
    ? <Link href={`/admin/employees/${r.employee.id}?tab=Assignments`} className="font-medium text-primary-500 hover:underline">{r.employee.firstName} {r.employee.lastName}</Link>
    : '—',
  exportValue: (r: any) => `${r.employee?.firstName || ''} ${r.employee?.lastName || ''}`.trim() },
  { key: 'clientName', label: 'Client', hideBelow: 'lg', render: (v: string, r: any) => (
    <div>
      {r.clientId ? <Link href={`/admin/crm/clients/${r.clientId}`} className="text-gray-900 hover:text-primary-500">{r.client?.companyName || v}</Link> : <span>{v}</span>}
      {r.siteLocation && <p className="text-[11px] text-gray-400">{r.siteLocation}</p>}
    </div>
  ), exportValue: (r: any) => r.client?.companyName || r.clientName },
  { key: 'designation', label: 'Designation', hideBelow: 'xl' },
  { key: 'startDate', label: 'Start', hideBelow: 'xl', nowrap: true, render: (v: string) => fmtDate(v) },
  { key: 'endDate', label: 'End', hideBelow: '2xl', nowrap: true, render: (v: string) => v ? fmtDate(v) : 'Ongoing' },
  { key: 'salary', label: 'Salary', hideBelow: '2xl', nowrap: true, render: (v: number, r: any) => money(v, r.currency) },
  { key: 'billingRate', label: 'Billing', nowrap: true, render: (v: number, r: any) => v ? `${money(v, r.currency)}/${PER[r.billingType] || 'mo'}` : '—',
    exportValue: (r: any) => r.billingRate ? `${r.billingRate} ${r.billingType}` : '' },
  { key: 'supervisorName', label: 'Supervisor', hideBelow: '2xl', render: (v: string, r: any) => v ? (
    <div><p>{v}</p>{r.supervisorEmail && <p className="text-[11px] text-gray-400">{r.supervisorEmail}</p>}</div>
  ) : '—' },
  { key: 'isActive', label: 'Status', nowrap: true, render: (v: boolean) => <span className={`badge ${v ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{v ? 'Active' : 'Ended'}</span> },
];

export default function OutsourcingPage() {
  const qc = useQueryClient();
  const can = useCan();
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [ending, setEnding] = useState<any>(null);
  const [search, setSearch] = useState('');

  const { data: records, isLoading, isFetching } = useQuery({
    queryKey: ['outsourcing', search],
    queryFn: () => api.get('/outsourcing', { params: search ? { search } : {} }).then(r => r.data),
    placeholderData: keepPreviousData,
  });
  const { data: employees } = useQuery({
    queryKey: ['employees-list-all'],
    queryFn: () => api.get('/employees', { params: { limit: 1000, sort: 'name', dir: 'asc' } }).then(r => r.data.data),
  });
  const { data: options } = useQuery({
    queryKey: ['employee-options'],
    queryFn: () => api.get('/employees/options').then(r => r.data),
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ['outsourcing'] });
  const save = useMutation({
    mutationFn: (d: any) => editing ? api.put(`/outsourcing/${editing.id}`, d) : api.post('/outsourcing', d),
    onSuccess: () => { invalidate(); toast.success('Saved'); setModal(false); setEditing(null); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Error'),
  });
  const end = useMutation({
    mutationFn: (v: { id: string; endDate: string; notes: string }) => api.post(`/outsourcing/${v.id}/end`, v),
    onSuccess: () => { invalidate(); toast.success('Assignment ended'); setEnding(null); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to end assignment'),
  });
  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/outsourcing/${id}`),
    onSuccess: () => { invalidate(); toast.success('Deleted'); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to delete'),
  });

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    save.mutate(Object.fromEntries(form.entries()));
  };

  const onClientChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const c = (options?.clients || []).find((x: any) => x.id === e.target.value);
    const nameInput = e.currentTarget.form?.elements.namedItem('clientName') as HTMLInputElement | null;
    if (c && nameInput) nameInput.value = c.companyName;
  };

  return (
    <>
      <DataTable
        title={`Assignments (${records?.length || 0})`}
        columns={columns}
        data={records || []}
        isLoading={isLoading}
        isFetching={isFetching}
        onSearch={setSearch}
        onAdd={can('employees', 'create') || can('employees', 'edit') ? () => { setEditing(null); setModal(true); } : undefined}
        addLabel="Add Assignment"
        exportFilename="assignments"
        actions={(row) => can('employees', 'edit') ? (
          <div className="flex gap-1.5">
            <button onClick={() => { setEditing(row); setModal(true); }} title="Edit" className="p-1.5 hover:bg-primary-50 rounded text-primary-500"><Pencil size={14} /></button>
            {row.isActive && (
              <button onClick={() => setEnding(row)} title="End assignment" className="p-1.5 hover:bg-amber-50 rounded text-amber-600"><StopCircle size={14} /></button>
            )}
            {can('employees', 'delete') && (
              <button disabled={del.isPending && del.variables === row.id} onClick={() => { if (confirm('Delete this assignment record?')) del.mutate(row.id); }} title="Delete" className="p-1.5 hover:bg-red-50 rounded text-red-500">{del.isPending && del.variables === row.id ? <Spinner size={14} /> : <Trash2 size={14} />}</button>
            )}
          </div>
        ) : null}
      />

      <Modal isOpen={modal} onClose={() => { setModal(false); setEditing(null); }} title={editing ? 'Edit Assignment' : 'New Assignment'} size="xl">
        <form data-tour="outsourcing-form" onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Employee *</label>
              <select name="employeeId" required defaultValue={editing?.employeeId} className="input">
                <option value="">Select Employee</option>
                {(employees || []).map((e: any) => <option key={e.id} value={e.id}>{e.firstName} {e.lastName} — {e.employeeId}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Designation *</label>
              <input name="designation" required defaultValue={editing?.designation} className="input" />
            </div>
            <div>
              <label className="label">Client (CRM)</label>
              <select name="clientId" defaultValue={editing?.clientId || ''} onChange={onClientChange} className="input">
                <option value="">— Not linked —</option>
                {(options?.clients || []).map((c: any) => <option key={c.id} value={c.id}>{c.companyName}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Client / Company Name *</label>
              <input name="clientName" required defaultValue={editing?.clientName} className="input" />
            </div>
            <div>
              <label className="label">Site Location</label>
              <input name="siteLocation" defaultValue={editing?.siteLocation || ''} className="input" placeholder="e.g. JAFZA warehouse 4" />
            </div>
            <div>
              <label className="label">Hours per Day</label>
              <input name="hoursPerDay" type="number" step="0.5" defaultValue={editing?.hoursPerDay ?? 8} className="input" />
            </div>
            <div>
              <label className="label">Start Date *</label>
              <input name="startDate" type="date" required defaultValue={dateInput(editing?.startDate)} className="input" />
            </div>
            <div>
              <label className="label">End Date</label>
              <input name="endDate" type="date" defaultValue={dateInput(editing?.endDate)} className="input" />
            </div>
            <div>
              <label className="label">Salary *</label>
              <input name="salary" type="number" required defaultValue={editing?.salary} className="input" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label">Billing Rate</label>
                <input name="billingRate" type="number" step="0.01" defaultValue={editing?.billingRate ?? ''} className="input" />
              </div>
              <div>
                <label className="label">Billing Type</label>
                <select name="billingType" defaultValue={editing?.billingType || 'MONTHLY'} className="input">
                  <option value="HOURLY">Hourly</option>
                  <option value="DAILY">Daily</option>
                  <option value="MONTHLY">Monthly</option>
                </select>
              </div>
            </div>
            <div>
              <label className="label">Overtime Rate (per hour)</label>
              <input name="overtimeRate" type="number" step="0.01" defaultValue={editing?.overtimeRate ?? ''} className="input" />
            </div>
            <div>
              <label className="label">Visa Status</label>
              <select name="visaStatus" defaultValue={editing?.visaStatus || 'COMPANY'} className="input">
                <option value="COMPANY">Company Visa</option>
                <option value="CLIENT">Client Visa</option>
                <option value="OWN">Own Visa</option>
                <option value="PENDING">Pending</option>
              </select>
            </div>
            <div>
              <label className="label">Supervisor Name</label>
              <input name="supervisorName" defaultValue={editing?.supervisorName || ''} className="input" />
            </div>
            <div>
              <label className="label">Supervisor Email</label>
              <input name="supervisorEmail" type="email" defaultValue={editing?.supervisorEmail || ''} className="input" />
            </div>
            <div>
              <label className="label">Accommodation</label>
              <input name="accommodation" defaultValue={editing?.accommodation || ''} className="input" />
            </div>
            <div>
              <label className="label">Status</label>
              <select name="isActive" defaultValue={String(editing?.isActive ?? true)} className="input">
                <option value="true">Active</option>
                <option value="false">Ended</option>
              </select>
            </div>
          </div>
          {!editing && <p className="text-xs text-gray-400">Starting a new active assignment automatically ends the employee&apos;s current one.</p>}
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setModal(false)} className="px-4 py-2 border border-gray-200 rounded-lg text-sm">Cancel</button>
            <button type="submit" disabled={save.isPending} className="btn-primary text-sm py-2 inline-flex items-center gap-2">{save.isPending && <Spinner size={14} onDark />}Save</button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={!!ending} onClose={() => setEnding(null)} title="End assignment" size="sm">
        {ending && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              end.mutate({ id: ending.id, endDate: String(fd.get('endDate') || ''), notes: String(fd.get('notes') || '') });
            }}
            className="space-y-3"
          >
            <p className="text-sm text-gray-600">{ending.employee?.firstName} {ending.employee?.lastName} at <span className="font-semibold">{ending.clientName}</span> since {fmtDate(ending.startDate)}.</p>
            <div>
              <label className="label">End Date</label>
              <input name="endDate" type="date" defaultValue={dateInput(new Date())} className="input" />
            </div>
            <div>
              <label className="label">Notes</label>
              <textarea name="notes" rows={2} className="input resize-none" />
            </div>
            <div className="flex justify-end gap-3 pt-1">
              <button type="button" onClick={() => setEnding(null)} className="px-4 py-2 border border-gray-200 rounded-lg text-sm">Cancel</button>
              <button type="submit" disabled={end.isPending} className="btn-primary text-sm py-2 inline-flex items-center gap-2">{end.isPending && <Spinner size={14} onDark />}{end.isPending ? 'Saving…' : 'End assignment'}</button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
