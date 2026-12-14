'use client';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import Modal from '@/components/admin/Modal';
import { ShieldOff, Search, Plus, Upload, Trash2, ChevronLeft, ChevronRight } from 'lucide-react';
import { LoadingButton, Skeleton, Spinner, TableSkeleton } from '@/components/ui/Loaders';

const REASONS = ['UNSUBSCRIBED', 'BOUNCED', 'COMPLAINED', 'MANUAL'];
const REASON_COLORS: Record<string, string> = {
  UNSUBSCRIBED: 'bg-gray-100 text-gray-600',
  BOUNCED: 'bg-red-100 text-red-700',
  COMPLAINED: 'bg-red-100 text-red-700',
  MANUAL: 'bg-amber-100 text-amber-700',
};
const fmt = (v: string) => new Date(v).toLocaleString('en-AE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function sourceLabel(s?: string | null) {
  if (!s) return '—';
  if (s.startsWith('campaign:')) return 'Campaign email';
  if (s.startsWith('automation:')) return 'Automated email';
  if (s === 'unsubscribe-link') return 'Unsubscribe link';
  if (s.startsWith('import:')) return 'CSV import';
  if (s.startsWith('admin:')) return 'Added by staff';
  return s;
}

export default function SuppressionsPage() {
  const qc = useQueryClient();
  // Adding / importing needs emails.edit and removing needs emails.delete (see emailSuppressions.controller).
  const can = useCan();
  const canEdit = can('emails', 'edit'), canDelete = can('emails', 'delete');
  const fileRef = useRef<HTMLInputElement>(null);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [reason, setReason] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [form, setForm] = useState({ email: '', reason: 'MANUAL', scope: 'marketing' });
  const [csv, setCsv] = useState('');
  const [importOpts, setImportOpts] = useState({ reason: 'MANUAL', scope: 'marketing' });

  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const { data, isLoading, isFetching, isPlaceholderData } = useQuery({
    queryKey: ['suppressions', page, search, reason],
    queryFn: () => api.get('/emails/suppressions', { params: { page, limit: 25, search: search || undefined, reason: reason || undefined } }).then(r => r.data),
    placeholderData: (prev: any) => prev,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['suppressions'] });

  const add = useMutation({
    mutationFn: () => api.post('/emails/suppressions', form),
    onSuccess: () => { toast.success('Address blocked'); setAddOpen(false); setForm({ email: '', reason: 'MANUAL', scope: 'marketing' }); refresh(); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/emails/suppressions/${id}`),
    onSuccess: () => { toast.success('Removed — this address can receive email again'); refresh(); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed'),
  });
  const importCsv = useMutation({
    mutationFn: () => api.post('/emails/suppressions/import', { csv, ...importOpts }),
    onSuccess: (res) => {
      toast.success(`Imported ${res.data.added} new address${res.data.added === 1 ? '' : 'es'} (${res.data.skipped} already listed)`);
      setImportOpen(false); setCsv(''); refresh();
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Import failed'),
  });

  function readFile(f?: File | null) {
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) return toast.error('File is larger than 5 MB');
    f.text().then(setCsv);
  }

  const rows: any[] = data?.data || [];
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  const byReason: Record<string, number> = data?.byReason || {};

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gray-100 text-gray-600 flex items-center justify-center"><ShieldOff size={18} /></div>
          <div>
            <h1 className="text-lg font-bold text-gray-900">Unsubscribes &amp; suppression list</h1>
            <p className="text-xs text-gray-400">Addresses that won&apos;t receive campaigns or marketing automations. &ldquo;All mail&rdquo; also blocks automated service emails.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {canEdit && <button data-tour="suppressions-import" onClick={() => setImportOpen(true)} className="text-sm font-semibold px-3.5 py-2 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-50 flex items-center gap-1.5">
            <Upload size={13} /> Import CSV
          </button>}
          {canEdit && <button data-tour="suppressions-add" onClick={() => setAddOpen(true)} className="btn-primary text-sm py-2 px-4 flex items-center gap-1.5"><Plus size={14} /> Add address</button>}
        </div>
      </div>

      <div data-tour="suppressions-reasons" className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        {REASONS.map(r => (
          <button key={r} onClick={() => { setReason(reason === r ? '' : r); setPage(1); }}
            className={`text-left bg-white rounded-2xl border p-4 transition-colors ${reason === r ? 'border-primary-300 ring-2 ring-primary-100' : 'border-gray-200 hover:border-gray-300'}`}>
            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">{r.toLowerCase()}</p>
            {isLoading ? <Skeleton className="h-6 w-12 mt-0.5" /> : <p className="text-lg font-bold text-gray-900">{(byReason[r] || 0).toLocaleString()}</p>}
          </button>
        ))}
      </div>

      <div data-tour="suppressions-table" className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-3 border-b border-gray-100 flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-gray-900">{reason ? `${reason.toLowerCase()} addresses` : 'All addresses'} <span className="text-gray-400 font-normal">({data?.total ?? 0})</span>{isFetching && isPlaceholderData && <Spinner size={12} label="Updating" className="ml-2 align-middle" />}</h3>
          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input data-tour="suppressions-search" className="input text-sm py-1.5 pl-8 w-64" placeholder="Search email…" value={searchInput} onChange={e => setSearchInput(e.target.value)} />
          </div>
        </div>
        {isLoading ? (
          <TableSkeleton rows={6} cols={6} className="border-0 rounded-none" />
        ) : rows.length === 0 ? (
          <div className={`p-10 text-center text-gray-400 text-sm ${isFetching ? 'opacity-50' : ''}`}>No suppressed addresses{search ? ' match your search' : ''}</div>
        ) : (
          <div aria-busy={(isFetching && isPlaceholderData) || undefined} className={`overflow-x-auto transition-opacity duration-200 ${isFetching && isPlaceholderData ? 'opacity-50 pointer-events-none' : ''}`}>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] font-bold text-gray-400 uppercase tracking-wider bg-gray-50">
                  <th className="px-4 py-2">Email</th><th className="px-4 py-2">Reason</th><th className="px-4 py-2">Blocks</th>
                  <th className="px-4 py-2">Source</th><th className="px-4 py-2">Since</th><th className="px-4 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {rows.map(r => (
                  <tr key={r.id} className="hover:bg-gray-50">
                    <td className="px-4 py-2.5 text-gray-800 font-medium">{r.email}</td>
                    <td className="px-4 py-2.5"><span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${REASON_COLORS[r.reason] || 'bg-gray-100 text-gray-600'}`}>{r.reason}</span></td>
                    <td className="px-4 py-2.5 text-xs text-gray-600">{r.scope === 'all' ? 'All automated mail' : 'Marketing only'}</td>
                    <td className="px-4 py-2.5 text-xs text-gray-500">{sourceLabel(r.source)}</td>
                    <td className="px-4 py-2.5 text-xs text-gray-500">{fmt(r.createdAt)}</td>
                    <td className="px-4 py-2.5 text-right">
                      {canDelete && <button title="Remove (allow email again)" disabled={remove.isPending} onClick={() => { if (remove.isPending) return; if (confirm(`Allow email to ${r.email} again?`)) remove.mutate(r.id); }}
                        className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed">
                        {remove.isPending && remove.variables === r.id ? <Spinner size={13} label="Removing" /> : <Trash2 size={13} />}
                      </button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {totalPages > 1 && (
          <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-between text-xs text-gray-500">
            <span>Page {page} of {totalPages}</span>
            <div className="flex gap-2">
              <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page <= 1} className="p-1.5 rounded border border-gray-200 disabled:opacity-40"><ChevronLeft size={14} /></button>
              <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page >= totalPages} className="p-1.5 rounded border border-gray-200 disabled:opacity-40"><ChevronRight size={14} /></button>
            </div>
          </div>
        )}
      </div>

      <Modal isOpen={addOpen} onClose={() => setAddOpen(false)} title="Block an email address" size="sm" busy={add.isPending}>
        <form onSubmit={e => { e.preventDefault(); add.mutate(); }} className="space-y-4">
          <div><label className="label">Email *</label><input className="input" type="email" autoFocus value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} /></div>
          <ReasonScope value={form} onChange={v => setForm(f => ({ ...f, ...v }))} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAddOpen(false)} className="text-sm font-semibold px-4 py-2 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-50">Cancel</button>
            <LoadingButton type="submit" loading={add.isPending} loadingText="Saving…" className="btn-primary text-sm py-2 px-4 disabled:opacity-60">Block address</LoadingButton>
          </div>
        </form>
      </Modal>

      <Modal isOpen={importOpen} onClose={() => setImportOpen(false)} title="Import addresses" size="md" busy={importCsv.isPending}>
        <div className="space-y-4">
          <p className="text-xs text-gray-500">Upload a CSV (e.g. an unsubscribe export from another tool) or paste addresses. Every email address found in the file is added; existing entries are kept.</p>
          <div className="flex items-center gap-2">
            <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={e => readFile(e.target.files?.[0])} />
            <button type="button" onClick={() => fileRef.current?.click()} className="text-sm font-semibold px-3.5 py-2 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-50 flex items-center gap-1.5">
              <Upload size={13} /> Choose file
            </button>
            {csv && <span className="text-xs text-gray-500">{(csv.match(/@/g) || []).length} addresses detected</span>}
          </div>
          <textarea className="input font-mono text-xs" rows={6} value={csv} onChange={e => setCsv(e.target.value)} placeholder={'email\nsomeone@example.com\nother@example.com'} />
          <ReasonScope value={importOpts} onChange={v => setImportOpts(o => ({ ...o, ...v }))} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setImportOpen(false)} className="text-sm font-semibold px-4 py-2 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-50">Cancel</button>
            <button onClick={() => importCsv.mutate()} disabled={!csv.trim() || importCsv.isPending} className="inline-flex items-center gap-2 btn-primary text-sm py-2 px-4 disabled:opacity-60">
              {importCsv.isPending && <Spinner size={13} onDark />}
              {importCsv.isPending ? 'Importing…' : 'Import'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function ReasonScope({ value, onChange }: { value: { reason: string; scope: string }; onChange: (v: Partial<{ reason: string; scope: string }>) => void }) {
  return (
    <div className="grid sm:grid-cols-2 gap-3">
      <div>
        <label className="label">Reason</label>
        <select className="input" value={value.reason} onChange={e => onChange({ reason: e.target.value })}>
          {REASONS.map(r => <option key={r} value={r}>{r.charAt(0) + r.slice(1).toLowerCase()}</option>)}
        </select>
      </div>
      <div>
        <label className="label">Block</label>
        <select className="input" value={value.scope} onChange={e => onChange({ scope: e.target.value })}>
          <option value="marketing">Marketing only</option>
          <option value="all">All automated mail</option>
        </select>
      </div>
    </div>
  );
}
