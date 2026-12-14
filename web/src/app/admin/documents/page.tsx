'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { keepPreviousData, useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import DataTable from '@/components/admin/DataTable';
import Modal from '@/components/admin/Modal';
import { PageSkeleton, Spinner } from '@/components/ui/Loaders';
import toast from 'react-hot-toast';
import { Trash2, Download, Eye, BadgeCheck } from 'lucide-react';
import {
  DOC_STATUSES, DOC_TYPES, DocStateChip, DocStatusPill, downloadAuthed, errMsg, expiryState, fmtDate, humanize, inputSm, previewDocument,
} from '@/components/admin/hr/EmployeeUi';

const columns = [
  { key: 'title', label: 'Document', primary: true, render: (v: string, r: any) => (
    <div>
      <p className="font-medium text-gray-900">{v}</p>
      {r.documentNo && <p className="font-mono text-[11px] text-gray-400">{r.documentNo}</p>}
    </div>
  ) },
  { key: 'type', label: 'Type', hideBelow: 'lg', render: (v: string) => <span className="badge bg-primary-50 text-primary-600">{humanize(v)}</span>, exportValue: (r: any) => r.type },
  { key: 'employee', label: 'Owner', hideBelow: 'xl', render: (_: any, r: any) => r.employee
    ? <Link href={`/admin/employees/${r.employee.id}?tab=Documents`} className="text-primary-500 hover:underline">{r.employee.firstName} {r.employee.lastName}</Link>
    : r.candidate ? <span className="text-gray-600">{r.candidate.firstName} {r.candidate.lastName} <span className="text-[10px] text-gray-400">(candidate)</span></span> : '—',
  exportValue: (r: any) => r.employee ? `${r.employee.firstName} ${r.employee.lastName}` : r.candidate ? `${r.candidate.firstName} ${r.candidate.lastName}` : '' },
  { key: 'status', label: 'Status', nowrap: true, render: (v: string) => <DocStatusPill status={v || 'VALID'} /> },
  { key: 'expiryDate', label: 'Expiry', nowrap: true, render: (v: string, r: any) => {
    if (!v) return '—';
    const st = r.status === 'SUPERSEDED' ? null : expiryState(v);
    const left = Math.ceil((new Date(v).getTime() - Date.now()) / 86_400_000);
    return (
      <div className="flex items-center gap-1.5 whitespace-nowrap">
        <span>{fmtDate(v)}</span>
        {st && st !== 'valid' && <DocStateChip state={st} daysLeft={left} />}
      </div>
    );
  }, exportValue: (r: any) => (r.expiryDate ? String(r.expiryDate).slice(0, 10) : '') },
  { key: 'uploadedBy', label: 'Uploaded By', hideBelow: '2xl' },
  { key: 'createdAt', label: 'Date', hideBelow: '2xl', nowrap: true, render: (v: string) => fmtDate(v) },
];

export default function DocumentsPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="list" />}>
      <DocumentsInner />
    </Suspense>
  );
}

function DocumentsInner() {
  const qc = useQueryClient();
  const can = useCan();
  const sp = useSearchParams();
  const [modal, setModal] = useState(false);
  const [busy, setBusy] = useState('');
  const run = (key: string, fn: () => Promise<unknown>) => { setBusy(key); fn().finally(() => setBusy('')); };
  const [filters, setFilters] = useState({
    employeeId: sp.get('employeeId') || '', type: '', status: '', expiry: '', search: '',
  });
  const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));

  const { data: docs, isLoading, isFetching } = useQuery({
    queryKey: ['documents', params],
    queryFn: () => api.get('/documents', { params }).then(r => r.data),
    placeholderData: keepPreviousData,
  });
  const { data: employees } = useQuery({
    queryKey: ['employees-list-all'],
    queryFn: () => api.get('/employees', { params: { limit: 1000, sort: 'name', dir: 'asc' } }).then(r => r.data.data),
    // Roles with documents access but no employees access (e.g. Recruiter) would get a 403 + error toast.
    enabled: can('employees', 'view'),
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ['documents'] });
  const upload = useMutation({
    mutationFn: (d: FormData) => api.post('/documents', d, { headers: { 'Content-Type': 'multipart/form-data' } }),
    onSuccess: () => { invalidate(); toast.success('Document uploaded'); setModal(false); },
    onError: (e: any) => toast.error(errMsg(e, 'Error')),
  });
  const verify = useMutation({
    mutationFn: (id: string) => api.post(`/documents/${id}/status`, { status: 'VALID' }),
    onSuccess: () => { invalidate(); toast.success('Document verified'); },
    onError: (e: any) => toast.error(errMsg(e, 'Could not verify')),
  });
  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/documents/${id}`),
    onSuccess: () => { invalidate(); toast.success('Deleted'); },
    onError: (e: any) => toast.error(errMsg(e, 'Could not delete')),
  });

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    upload.mutate(new FormData(e.currentTarget));
  };

  const set = (k: keyof typeof filters) => (e: React.ChangeEvent<HTMLSelectElement>) => setFilters(f => ({ ...f, [k]: e.target.value }));

  return (
    <>
      <DataTable
        title={`Documents (${docs?.length || 0})`}
        columns={columns}
        data={docs || []}
        isLoading={isLoading}
        isFetching={isFetching}
        onSearch={(q) => setFilters(f => ({ ...f, search: q }))}
        onAdd={can('documents', 'upload') ? () => setModal(true) : undefined}
        addLabel="Upload Document"
        exportFilename="documents"
        extraActions={(
          <div data-tour="documents-filters" className="flex flex-wrap items-center gap-2">
            <select value={filters.employeeId} onChange={set('employeeId')} className={`${inputSm} w-44`}>
              <option value="">All employees</option>
              {(employees || []).map((e: any) => <option key={e.id} value={e.id}>{e.firstName} {e.lastName} ({e.employeeId})</option>)}
            </select>
            <select value={filters.type} onChange={set('type')} className={`${inputSm} w-36`}>
              <option value="">All types</option>
              {DOC_TYPES.map(t => <option key={t} value={t}>{humanize(t)}</option>)}
            </select>
            <select value={filters.status} onChange={set('status')} className={`${inputSm} w-36`}>
              <option value="">All statuses</option>
              {DOC_STATUSES.map(s => <option key={s} value={s}>{s === 'PENDING_VERIFICATION' ? 'To verify' : humanize(s)}</option>)}
            </select>
            <select value={filters.expiry} onChange={set('expiry')} className={`${inputSm} w-36`}>
              <option value="">Any expiry</option>
              <option value="expired">Expired</option>
              <option value="expiring">Expiring ≤ 30d</option>
            </select>
          </div>
        )}
        actions={(row) => (
          <div className="flex gap-1.5">
            {row.filePath && (
              <>
                <button disabled={busy === `${row.id}:pv`} onClick={() => run(`${row.id}:pv`, () => previewDocument(row.id))} title="Preview" className="p-1.5 hover:bg-gray-100 rounded text-gray-500">{busy === `${row.id}:pv` ? <Spinner size={14} /> : <Eye size={14} />}</button>
                <button disabled={busy === `${row.id}:dl`} onClick={() => run(`${row.id}:dl`, () => downloadAuthed(`/documents/${row.id}/download`, row.title || 'document'))} title="Download" className="p-1.5 hover:bg-primary-50 rounded text-primary-500">{busy === `${row.id}:dl` ? <Spinner size={14} /> : <Download size={14} />}</button>
              </>
            )}
            {row.status === 'PENDING_VERIFICATION' && can('documents', 'upload') && (
              <button disabled={verify.isPending && verify.variables === row.id} onClick={() => verify.mutate(row.id)} title="Verify" className="p-1.5 hover:bg-emerald-50 rounded text-emerald-600">{verify.isPending && verify.variables === row.id ? <Spinner size={14} /> : <BadgeCheck size={14} />}</button>
            )}
            {can('documents', 'delete') && (
              <button disabled={del.isPending && del.variables === row.id} onClick={() => { if (confirm('Delete this document?')) del.mutate(row.id); }} title="Delete" className="p-1.5 hover:bg-red-50 rounded text-red-500">
                {del.isPending && del.variables === row.id ? <Spinner size={14} /> : <Trash2 size={14} />}
              </button>
            )}
          </div>
        )}
      />

      <Modal isOpen={modal} onClose={() => setModal(false)} title="Upload Document" size="lg">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label">Document Title *</label>
              <input name="title" required className="input" placeholder="e.g. Passport — John Smith" />
            </div>
            <div>
              <label className="label">Document Type *</label>
              <select name="type" required className="input">
                {DOC_TYPES.map(t => <option key={t} value={t}>{humanize(t)}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Employee (if applicable)</label>
              <select name="employeeId" className="input" defaultValue={filters.employeeId}>
                <option value="">None</option>
                {(employees || []).map((e: any) => <option key={e.id} value={e.id}>{e.firstName} {e.lastName} ({e.employeeId})</option>)}
              </select>
            </div>
            <div>
              <label className="label">Document No.</label>
              <input name="documentNo" className="input" />
            </div>
            <div>
              <label className="label">Issuing Authority</label>
              <input name="issuingAuthority" className="input" placeholder="e.g. GDRFA Dubai" />
            </div>
            <div>
              <label className="label">Issue Date</label>
              <input name="issueDate" type="date" className="input" />
            </div>
            <div>
              <label className="label">Expiry Date</label>
              <input name="expiryDate" type="date" className="input" />
            </div>
            <div className="sm:col-span-2">
              <label className="label">File *</label>
              <input name="file" type="file" required className="input" />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Notes</label>
              <textarea name="notes" rows={2} className="input resize-none" />
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setModal(false)} className="px-4 py-2 border border-gray-200 rounded-lg text-sm">Cancel</button>
            <button type="submit" disabled={upload.isPending} className="btn-primary text-sm py-2 inline-flex items-center gap-2">
              {upload.isPending && <Spinner size={14} onDark />}{upload.isPending ? 'Uploading...' : 'Upload'}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
