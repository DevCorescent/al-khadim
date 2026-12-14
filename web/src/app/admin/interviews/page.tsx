'use client';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import DataTable from '@/components/admin/DataTable';
import Modal from '@/components/admin/Modal';
import { Spinner } from '@/components/ui/Loaders';
import toast from 'react-hot-toast';
import { KeyRound, Pencil, Trash2 } from 'lucide-react';
import { toLocalInput } from '@/components/admin/crm/crmMeta';
import InterviewCredentialsPanel from '@/components/admin/interview/InterviewCredentialsPanel';

const STATUS_COLORS: Record<string, string> = {
  SCHEDULED: 'bg-blue-100 text-blue-700',
  COMPLETED: 'bg-green-100 text-green-700',
  CANCELLED: 'bg-red-100 text-red-700',
  NO_SHOW: 'bg-gray-100 text-gray-600',
};

const columns = [
  { key: 'candidate', label: 'Candidate', primary: true, render: (_: any, r: any) => `${r.candidate?.firstName} ${r.candidate?.lastName}`, exportValue: (r: any) => `${r.candidate?.firstName || ''} ${r.candidate?.lastName || ''}`.trim() },
  { key: 'job', label: 'Position', hideBelow: 'lg', render: (_: any, r: any) => r.job?.title, exportValue: (r: any) => r.job?.title || '' },
  { key: 'job', label: 'Client', hideBelow: 'xl', render: (_: any, r: any) => r.job?.client?.companyName, exportValue: (r: any) => r.job?.client?.companyName || '' },
  { key: 'scheduledAt', label: 'Date & Time', nowrap: true, render: (v: string) => new Date(v).toLocaleString() },
  { key: 'type', label: 'Type', hideBelow: '2xl' },
  { key: 'status', label: 'Status', nowrap: true, render: (v: string) => <span className={`badge ${STATUS_COLORS[v] || 'bg-gray-100'}`}>{v}</span> },
  { key: 'rating', label: 'Rating', hideBelow: 'xl', nowrap: true, render: (v: number) => v ? `${v}/5 ★` : '—' },
];

export default function InterviewsPage() {
  const can = useCan();
  const qc = useQueryClient();
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [credentialsFor, setCredentialsFor] = useState<any>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['interviews'],
    queryFn: () => api.get('/interviews?limit=50').then(r => r.data),
  });
  const { data: candidates, isLoading: candidatesLoading } = useQuery({
    queryKey: ['candidates-list'],
    queryFn: () => api.get('/candidates?limit=200').then(r => r.data.data),
  });
  const { data: jobs, isLoading: jobsLoading } = useQuery({
    queryKey: ['jobs-list'],
    queryFn: () => api.get('/jobs?limit=200&status=OPEN').then(r => r.data.data),
  });

  const save = useMutation({
    mutationFn: (d: any) => editing ? api.put(`/interviews/${editing.id}`, d) : api.post('/interviews', d),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['interviews'] }); toast.success('Saved'); setModal(false); setEditing(null); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Error'),
  });
  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/interviews/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['interviews'] }); toast.success('Deleted'); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to delete interview'),
  });

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const d: Record<string, any> = Object.fromEntries(form.entries());
    // datetime-local is the browser's local time: send an absolute instant so the server's
    // time zone can't shift it (and re-saving an edit doesn't move the interview).
    if (d.scheduledAt) d.scheduledAt = new Date(d.scheduledAt).toISOString();
    save.mutate(d);
  };

  return (
    <>
      <DataTable
        title={`Interviews (${data?.total || data?.data?.length || 0})`}
        columns={columns}
        data={data?.data || []}
        isLoading={isLoading}
        onAdd={can('interviews', 'create') ? () => { setEditing(null); setModal(true); } : undefined}
        addLabel="Schedule Interview"
        actions={(row) => (
          <div className="flex gap-1.5">
            <button data-tour="interview-credentials" onClick={() => setCredentialsFor(row)} title="Interview login for the candidate" className="p-1.5 hover:bg-primary-50 rounded text-primary-500"><KeyRound size={14} /></button>
            {can('interviews', 'edit') && <button onClick={() => { setEditing(row); setModal(true); }} className="p-1.5 hover:bg-blue-50 rounded text-blue-600"><Pencil size={14} /></button>}
            {can('interviews', 'delete') && <button disabled={del.isPending && del.variables === row.id} onClick={() => { if (confirm('Delete?')) del.mutate(row.id); }} className="p-1.5 hover:bg-red-50 rounded text-red-500">{del.isPending && del.variables === row.id ? <Spinner size={14} /> : <Trash2 size={14} />}</button>}
          </div>
        )}
      />

      <Modal isOpen={!!credentialsFor} onClose={() => setCredentialsFor(null)} size="lg"
        title={credentialsFor ? `Interview login — ${credentialsFor.candidate?.firstName || ''} ${credentialsFor.candidate?.lastName || ''}` : ''}>
        {credentialsFor && (
          <InterviewCredentialsPanel key={credentialsFor.id} interviewId={credentialsFor.id} interviewAt={credentialsFor.scheduledAt} compact />
        )}
      </Modal>

      <Modal isOpen={modal} onClose={() => { setModal(false); setEditing(null); }} title={editing ? 'Update Interview' : 'Schedule Interview'} size="lg">
        <form data-tour="interview-form" onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="label">Candidate * {candidatesLoading && <Spinner size={11} className="ml-1 align-middle" />}</label>
            <select name="candidateId" required defaultValue={editing?.candidateId} className="input">
              <option value="">Select Candidate</option>
              {(candidates || []).map((c: any) => <option key={c.id} value={c.id}>{c.firstName} {c.lastName}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Job Position * {jobsLoading && <Spinner size={11} className="ml-1 align-middle" />}</label>
            <select name="jobId" required defaultValue={editing?.jobId} className="input">
              <option value="">Select Job</option>
              {(jobs || []).map((j: any) => <option key={j.id} value={j.id}>{j.title} — {j.client?.companyName}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Date & Time *</label>
              <input name="scheduledAt" type="datetime-local" required defaultValue={toLocalInput(editing?.scheduledAt)} className="input" />
            </div>
            <div>
              <label className="label">Interview Type</label>
              <select name="type" defaultValue={editing?.type || 'VIDEO'} className="input">
                <option value="VIDEO">Video</option>
                <option value="IN_PERSON">In Person</option>
                <option value="PHONE">Phone</option>
                <option value="TECHNICAL">Technical</option>
              </select>
            </div>
          </div>
          <div>
            <label className="label">Status</label>
            <select name="status" defaultValue={editing?.status || 'SCHEDULED'} className="input">
              {['SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'].map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          {editing && (
            <>
              <div>
                <label className="label">Rating (1–5)</label>
                <input name="rating" type="number" min="1" max="5" defaultValue={editing?.rating} className="input" />
              </div>
              <div>
                <label className="label">Feedback</label>
                <textarea name="feedback" defaultValue={editing?.feedback} rows={3} className="input resize-none" />
              </div>
            </>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setModal(false)} className="px-4 py-2 border border-gray-200 rounded-lg text-sm">Cancel</button>
            <button data-tour="interview-form-save" type="submit" disabled={save.isPending} className="btn-primary text-sm py-2 inline-flex items-center gap-2">{save.isPending && <Spinner size={14} onDark />}Save</button>
          </div>
        </form>
      </Modal>
    </>
  );
}
