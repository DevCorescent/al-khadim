'use client';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import toast from 'react-hot-toast';
import DataTable from '@/components/admin/DataTable';
import Modal from '@/components/admin/Modal';
import { Eye, Pencil, Trash2 } from 'lucide-react';
import { Spinner } from '@/components/ui/Loaders';

const fmtDate = (v?: string | null) =>
  v ? new Date(v).toLocaleString('en-AE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

interface EmailGroup {
  id: string;
  name: string;
  description: string | null;
  memberCount: number;
  isDynamic?: boolean;
  createdAt: string;
  updatedAt: string;
}

const columns = [
  { key: 'name', label: 'Name', primary: true },
  {
    key: 'isDynamic', label: 'Type', nowrap: true, exportValue: (r: any) => (r.isDynamic ? 'Dynamic segment' : 'Static list'),
    render: (v: boolean) => (
      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${v ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-600'}`}>
        {v ? 'Dynamic segment' : 'Static list'}
      </span>
    ),
  },
  { key: 'description', label: 'Description', hideBelow: 'lg', truncate: true, render: (v: string | null) => v || '—' },
  { key: 'memberCount', label: 'Members', nowrap: true, align: 'right' },
  { key: 'updatedAt', label: 'Updated At', hideBelow: 'xl', nowrap: true, render: (v: string) => fmtDate(v) },
];

export default function EmailGroupsListPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const can = useCan();
  const canCreate = can('emails', 'create');
  const canEdit = can('emails', 'edit');
  const canDelete = can('emails', 'delete');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<EmailGroup | null>(null);
  const [form, setForm] = useState({ name: '', description: '', isDynamic: false });
  const [deleteTarget, setDeleteTarget] = useState<EmailGroup | null>(null);

  const { data = [], isLoading } = useQuery<EmailGroup[]>({
    queryKey: ['email-groups'],
    queryFn: () => api.get('/emails/groups').then(r => r.data),
  });

  const create = useMutation({
    mutationFn: (payload: { name: string; description?: string; isDynamic?: boolean; recipientType?: string; filters?: object }) => api.post('/emails/groups', payload),
    onSuccess: ({ data: group }) => {
      toast.success('Group created');
      qc.invalidateQueries({ queryKey: ['email-groups'] });
      closeModal();
      router.push(`/admin/emails/groups/${group.id}`);
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to create group'),
  });

  const update = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: { name?: string; description?: string } }) =>
      api.put(`/emails/groups/${id}`, payload),
    onSuccess: () => {
      toast.success('Group updated');
      qc.invalidateQueries({ queryKey: ['email-groups'] });
      closeModal();
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to update group'),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/emails/groups/${id}`),
    onSuccess: () => {
      toast.success('Group deleted');
      qc.invalidateQueries({ queryKey: ['email-groups'] });
      setDeleteTarget(null);
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to delete group'),
  });

  function openCreate() {
    setEditing(null);
    setForm({ name: '', description: '', isDynamic: false });
    setModalOpen(true);
  }

  function openEdit(group: EmailGroup) {
    setEditing(group);
    setForm({ name: group.name, description: group.description || '', isDynamic: !!group.isDynamic });
    setModalOpen(true);
  }

  function closeModal() {
    setModalOpen(false);
    setEditing(null);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return toast.error('Name is required');
    const payload = { name: form.name.trim(), description: form.description.trim() || undefined };
    if (editing) update.mutate({ id: editing.id, payload });
    else create.mutate(form.isDynamic ? { ...payload, isDynamic: true, recipientType: 'CANDIDATES', filters: {} } : payload);
  }

  const saving = create.isPending || update.isPending;

  return (
    <>
      <DataTable
        title={`Groups (${data.length})`}
        columns={columns}
        data={data}
        isLoading={isLoading}
        onAdd={canCreate ? openCreate : undefined}
        addLabel="New Group"
        actions={(row: EmailGroup) => (
          <div data-tour="groups-row-actions" className="flex items-center gap-1">
            <button onClick={() => router.push(`/admin/emails/groups/${row.id}`)} title="View group"
              className="p-1.5 hover:bg-primary-50 rounded-lg text-primary-600 transition-colors">
              <Eye size={14} />
            </button>
            {canEdit && <button onClick={() => openEdit(row)} title="Rename"
              className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-500 transition-colors">
              <Pencil size={14} />
            </button>}
            {canDelete && <button onClick={() => setDeleteTarget(row)} title="Delete"
              className="p-1.5 hover:bg-red-50 rounded-lg text-red-500 transition-colors">
              <Trash2 size={14} />
            </button>}
          </div>
        )}
      />

      <Modal isOpen={modalOpen} onClose={closeModal} title={editing ? 'Rename Group' : 'New Group'} size="sm" busy={saving}>
        <form data-tour="group-form" onSubmit={submit} className="space-y-4">
          <div>
            <label className="label">Name *</label>
            <input className="input" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} autoFocus />
          </div>
          <div>
            <label className="label">Description</label>
            <textarea className="input" rows={3} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
          </div>
          {!editing && (
            <div data-tour="group-form-type" className="grid grid-cols-2 gap-2">
              {[
                { v: false, t: 'Static list', d: 'Pick people once; the list stays as is' },
                { v: true, t: 'Dynamic segment', d: 'Filters, re-evaluated at every send' },
              ].map(o => (
                <button key={String(o.v)} type="button" onClick={() => setForm(f => ({ ...f, isDynamic: o.v }))}
                  className={`text-left px-3 py-2.5 rounded-xl border text-xs ${form.isDynamic === o.v ? 'bg-primary-50 border-primary-300 text-primary-700' : 'border-gray-200 text-gray-600'}`}>
                  <span className="block font-bold">{o.t}</span>
                  <span className="block text-[11px] text-gray-400">{o.d}</span>
                </button>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={closeModal} className="text-sm font-semibold px-4 py-2 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-50">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="inline-flex items-center gap-2 btn-primary text-sm py-2 px-4 disabled:opacity-60">
              {saving && <Spinner size={13} onDark />}
              {saving ? 'Saving…' : editing ? 'Save' : 'Create Group'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={!!deleteTarget} onClose={() => setDeleteTarget(null)} title="Delete Group" size="sm" busy={remove.isPending}>
        <p className="text-sm text-gray-600 mb-4">
          This permanently deletes &ldquo;{deleteTarget?.name}&rdquo; and all its members. This cannot be undone.
        </p>
        <div className="flex justify-end gap-2">
          <button onClick={() => setDeleteTarget(null)} className="text-sm font-semibold px-4 py-2 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-50">
            Cancel
          </button>
          <button onClick={() => deleteTarget && remove.mutate(deleteTarget.id)} disabled={remove.isPending}
            className="inline-flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl bg-red-500 text-white hover:bg-red-600 disabled:opacity-60">
            {remove.isPending && <Spinner size={13} onDark />}
            {remove.isPending ? 'Deleting…' : 'Delete Group'}
          </button>
        </div>
      </Modal>
    </>
  );
}
