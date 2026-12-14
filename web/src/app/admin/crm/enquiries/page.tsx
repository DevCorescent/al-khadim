'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { Spinner } from '@/components/ui/Loaders';
import DataTable from '@/components/admin/DataTable';
import toast from 'react-hot-toast';
import { ArrowRight, Trash2 } from 'lucide-react';

const STATUS_COLORS: Record<string, string> = {
  NEW: 'bg-blue-100 text-blue-700',
  IN_PROGRESS: 'bg-yellow-100 text-yellow-700',
  CONVERTED: 'bg-green-100 text-green-700',
  CLOSED: 'bg-gray-100 text-gray-600',
};
const STATUS_LABELS: Record<string, string> = {
  NEW: 'New', IN_PROGRESS: 'In progress', CONVERTED: 'Converted', CLOSED: 'Closed',
};
/** Statuses staff can pick; CONVERTED is only set by "Convert to Deal". */
const EDITABLE_STATUSES = ['NEW', 'IN_PROGRESS', 'CLOSED'];

const columns = [
  { key: 'companyName', label: 'Company', primary: true },
  { key: 'contactName', label: 'Contact', hideBelow: 'lg', render: (v: string, row: any) => (
    <div>
      <p>{v}</p>
      {row.designation && <p className="text-xs text-gray-400">{row.designation}</p>}
    </div>
  ), exportValue: (r: any) => r.designation ? `${r.contactName} (${r.designation})` : r.contactName },
  { key: 'email', label: 'Email', hideBelow: 'xl', truncate: true },
  { key: 'phone', label: 'Phone', hideBelow: '2xl', nowrap: true },
  { key: 'service', label: 'Service Required', hideBelow: 'xl' },
  { key: 'message', label: 'Message', hideBelow: '2xl', render: (v: string) => v ? v.slice(0, 60) + (v.length > 60 ? '...' : '') : '—' },
  { key: 'status', label: 'Status', nowrap: true, render: (v: string) => <span className={`badge ${STATUS_COLORS[v] || 'bg-gray-100'}`}>{STATUS_LABELS[v] || v}</span> },
  { key: 'createdAt', label: 'Date', hideBelow: 'lg', nowrap: true, render: (v: string) => new Date(v).toLocaleDateString() },
];

export default function EnquiriesPage() {
  const qc = useQueryClient();
  const can = useCan();
  const canEdit = can('enquiries', 'edit');
  // Converting also creates a client and a deal, so the server checks clients.create too.
  const canConvert = canEdit && can('clients', 'create');
  const canDelete = can('enquiries', 'delete');
  const [deleting, setDeleting] = useState<any | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ['enquiries'],
    queryFn: () => api.get('/enquiries').then(r => r.data),
  });

  const update = useMutation({
    mutationFn: ({ id, status }: { id: string, status: string }) => api.put(`/enquiries/${id}`, { status }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['enquiries'] }); toast.success('Status updated'); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to update enquiry'),
  });

  const convert = useMutation({
    mutationFn: (id: string) => api.post(`/enquiries/${id}/convert`).then(r => r.data),
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['enquiries'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      toast.success(`Converted — deal "${result.deal?.title}" created and a call-back task added`);
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to convert enquiry'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/enquiries/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['enquiries'] });
      toast.success('Enquiry deleted');
      setDeleting(null);
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to delete enquiry'),
  });

  return (
    <>
    <DataTable
      title={`Client Enquiries (${data?.length || 0})`}
      columns={columns}
      data={data || []}
      isLoading={isLoading}
      actions={(row) => {
        // Older rows could be marked CONVERTED from the dropdown without a deal; those can still be converted.
        const converted = !!row.deal;
        return (
          <div className="flex items-center gap-2" data-tour="crm-enquiries-row-actions">
            {converted ? (
              <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 rounded-lg px-2 py-1">Converted</span>
            ) : !canEdit ? null : (
              <select
                data-tour="crm-enquiries-status"
                value={row.status}
                onChange={e => update.mutate({ id: row.id, status: e.target.value })}
                disabled={update.isPending && update.variables?.id === row.id}
                className="text-xs border border-gray-200 rounded-lg px-2 py-1 focus:outline-none disabled:opacity-50"
              >
                {row.status === 'CONVERTED' && <option value="CONVERTED" disabled>Converted (no deal)</option>}
                {EDITABLE_STATUSES.map(s => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
              </select>
            )}
            {update.isPending && update.variables?.id === row.id && <Spinner size={13} />}
            {converted ? (
              row.deal ? (
                <Link href={`/admin/crm/deals/${row.deal.id}`}
                  className="text-xs font-bold text-primary-500 border border-primary-200 rounded-lg px-2 py-1 hover:bg-primary-50 flex items-center gap-1">
                  Open deal <ArrowRight size={11} />
                </Link>
              ) : null
            ) : !canConvert ? null : (
              <button
                data-tour="crm-enquiries-convert"
                onClick={() => convert.mutate(row.id)}
                disabled={convert.isPending}
                className="text-xs font-bold text-primary-500 border border-primary-200 rounded-lg px-2 py-1 hover:bg-primary-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
              >
                {convert.isPending && convert.variables === row.id && <Spinner size={11} />}
                Convert to Deal
              </button>
            )}
            {canDelete && (
              <button
                data-tour="crm-enquiries-delete"
                onClick={() => setDeleting(row)}
                disabled={remove.isPending && remove.variables === row.id}
                title="Delete enquiry"
                aria-label={`Delete enquiry from ${row.companyName || row.contactName || 'this sender'}`}
                className="p-1.5 rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-500 transition-colors disabled:opacity-50"
              >
                {remove.isPending && remove.variables === row.id ? <Spinner size={13} /> : <Trash2 size={13} />}
              </button>
            )}
          </div>
        );
      }}
    />
    <ConfirmDialog
      open={!!deleting}
      title="Delete this enquiry?"
      tone="danger"
      confirmLabel="Delete"
      busy={remove.isPending}
      busyLabel="Deleting…"
      onConfirm={() => deleting && remove.mutate(deleting.id)}
      onCancel={() => setDeleting(null)}
    >
      <p>
        The enquiry from <strong>{deleting?.companyName || deleting?.contactName || 'this sender'}</strong> will be removed permanently.
      </p>
    </ConfirmDialog>
    </>
  );
}
