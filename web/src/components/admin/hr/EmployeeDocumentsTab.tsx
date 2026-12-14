'use client';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { CheckCircle2, Download, Eye, FileText, History, RefreshCw, Trash2, Upload, XCircle, Hourglass } from 'lucide-react';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import Modal from '@/components/admin/Modal';
import { Skeleton, Spinner } from '@/components/ui/Loaders';
import {
  DOC_TYPES, DocStateChip, DocStatusPill, Empty, btn, downloadAuthed, errMsg, expiryState, fmtDate, humanize, inputSm, previewDocument,
} from './EmployeeUi';

export interface UploadTarget { mode: 'new' | 'renew'; type?: string; doc?: any }

/** Upload a new document for the employee, or a renewal of an existing one. */
export function EmployeeDocumentModal({ employeeId, target, onClose }: { employeeId: string; target: UploadTarget | null; onClose: () => void }) {
  const qc = useQueryClient();
  const renewing = target?.mode === 'renew' && target.doc;
  const save = useMutation({
    mutationFn: (fd: FormData) => renewing
      ? api.post(`/documents/${target!.doc.id}/renew`, fd, { headers: { 'Content-Type': 'multipart/form-data' } })
      : api.post('/documents', fd, { headers: { 'Content-Type': 'multipart/form-data' } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employee', employeeId] });
      qc.invalidateQueries({ queryKey: ['employee-logs', employeeId] });
      toast.success(renewing ? 'Renewal uploaded' : 'Document uploaded');
      onClose();
    },
    onError: (e) => toast.error(errMsg(e, 'Upload failed')),
  });
  if (!target) return null;
  const d = target.doc;
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.set('employeeId', employeeId);
    if (!(fd.get('file') as File)?.size) { toast.error('Choose a file'); return; }
    save.mutate(fd);
  };
  return (
    <Modal isOpen onClose={onClose} title={renewing ? `Renew — ${d.title}` : 'Upload document'} size="lg">
      <form onSubmit={submit} className="space-y-4">
        {renewing && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
            The current copy {d.expiryDate ? `(valid until ${fmtDate(d.expiryDate)})` : ''} will be marked <b>superseded</b> once this renewal is saved as valid. Its history is kept.
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label">Type *</label>
            <select name="type" defaultValue={d?.type || target.type || 'PASSPORT'} className={inputSm} disabled={!!renewing}>
              {DOC_TYPES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}
            </select>
            {renewing && <input type="hidden" name="type" value={d.type} />}
          </div>
          <div>
            <label className="label">Title *</label>
            <input name="title" required defaultValue={d?.title || (target.type ? humanize(target.type) : '')} className={inputSm} placeholder="e.g. Passport — Ravi Kumar" />
          </div>
          <div>
            <label className="label">Document no.</label>
            <input name="documentNo" className={inputSm} />
          </div>
          <div>
            <label className="label">Issuing authority</label>
            <input name="issuingAuthority" defaultValue={d?.issuingAuthority || ''} className={inputSm} placeholder="GDRFA, MOHRE, ICP …" />
          </div>
          <div>
            <label className="label">Issue date</label>
            <input name="issueDate" type="date" className={inputSm} />
          </div>
          <div>
            <label className="label">Expiry date</label>
            <input name="expiryDate" type="date" className={inputSm} />
          </div>
          <div>
            <label className="label">Status</label>
            <select name="status" defaultValue="VALID" className={inputSm}>
              <option value="VALID">Valid (verified)</option>
              <option value="PENDING_VERIFICATION">Pending verification</option>
            </select>
          </div>
          <div>
            <label className="label">File * (PDF, JPG, PNG, DOC — max 10 MB)</label>
            <input name="file" type="file" required accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx" className={inputSm} />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Notes</label>
            <textarea name="notes" rows={2} className={`${inputSm} resize-none`} />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={btn.ghost}>Cancel</button>
          <button type="submit" disabled={save.isPending} className={btn.primary}>{save.isPending ? <Spinner size={14} onDark /> : <Upload size={14} />} {save.isPending ? 'Uploading…' : renewing ? 'Save renewal' : 'Upload'}</button>
        </div>
      </form>
    </Modal>
  );
}

function HistoryModal({ docId, onClose }: { docId: string | null; onClose: () => void }) {
  const { data = [], isLoading } = useQuery({
    queryKey: ['doc-history', docId], enabled: !!docId,
    queryFn: () => api.get(`/documents/${docId}/history`).then((r) => r.data),
  });
  const [busy, setBusy] = useState('');
  const run = (key: string, fn: () => Promise<unknown>) => { setBusy(key); fn().finally(() => setBusy('')); };
  if (!docId) return null;
  return (
    <Modal isOpen onClose={onClose} title="Version history" size="lg">
      {isLoading ? (
        <div className="space-y-4 border-l border-gray-200 pl-5" aria-busy>
          {Array.from({ length: 3 }, (_, i) => <div key={i} className="space-y-2"><Skeleton className="h-3.5 w-1/2" /><Skeleton className="h-2.5 w-3/4" /></div>)}
        </div>
      ) : (
        <ol className="relative space-y-4 border-l border-gray-200 pl-5">
          {data.map((d: any, i: number) => (
            <li key={d.id} className="relative">
              <span className={`absolute -left-[27px] top-1 h-3 w-3 rounded-full ring-4 ring-white ${i === 0 ? 'bg-amber-500' : 'bg-gray-300'}`} />
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-gray-800">{d.title}</span>
                <DocStatusPill status={d.status} />
                {i === 0 && <span className="text-[10px] font-bold uppercase text-amber-600">Latest</span>}
              </div>
              <p className="mt-0.5 text-xs text-gray-500">
                {d.documentNo && <>No. {d.documentNo} · </>}Issued {fmtDate(d.issueDate)} · Expires {fmtDate(d.expiryDate)} · Uploaded {fmtDate(d.createdAt)}{d.uploadedBy && ` by ${d.uploadedBy}`}
              </p>
              {d.filePath && (
                <div className="mt-1 flex gap-3 text-xs">
                  <button disabled={busy === `${d.id}:pv`} onClick={() => run(`${d.id}:pv`, () => previewDocument(d.id))} className="inline-flex items-center gap-1 font-semibold text-primary-500 hover:underline disabled:opacity-60">{busy === `${d.id}:pv` && <Spinner size={11} />}Preview</button>
                  <button disabled={busy === `${d.id}:dl`} onClick={() => run(`${d.id}:dl`, () => downloadAuthed(`/documents/${d.id}/download`, d.title))} className="inline-flex items-center gap-1 font-semibold text-primary-500 hover:underline disabled:opacity-60">{busy === `${d.id}:dl` && <Spinner size={11} />}Download</button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
}

export default function EmployeeDocumentsTab({ employee, onUpload }: { employee: any; onUpload: (t: UploadTarget) => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const canUpload = can('documents', 'upload');
  const canDelete = can('documents', 'delete');
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [showOld, setShowOld] = useState(false);
  const [busy, setBusy] = useState('');
  const run = (key: string, fn: () => Promise<unknown>) => { setBusy(key); fn().finally(() => setBusy('')); };
  const statusBusy = (id: string, status?: string) => setStatus.isPending && setStatus.variables?.id === id && (!status || setStatus.variables?.status === status);
  const expiringDays = employee.settings?.expiringDays ?? 30;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['employee', employee.id] });
    qc.invalidateQueries({ queryKey: ['employee-logs', employee.id] });
  };

  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.post(`/documents/${id}/status`, { status }),
    onSuccess: () => { refresh(); toast.success('Document updated'); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/documents/${id}`),
    onSuccess: () => { refresh(); toast.success('Document deleted'); },
    onError: (e) => toast.error(errMsg(e)),
  });

  const docs: any[] = employee.documents || [];
  const visible = showOld ? docs : docs.filter((d) => d.status !== 'SUPERSEDED');
  const groups = useMemo(() => {
    const m = new Map<string, any[]>();
    for (const d of visible) m.set(d.type, [...(m.get(d.type) || []), d]);
    return [...m.entries()].sort((a, b) => DOC_TYPES.indexOf(a[0]) - DOC_TYPES.indexOf(b[0]));
  }, [visible]);
  const items: any[] = employee.compliance?.items || [];
  const superseded = docs.filter((d) => d.status === 'SUPERSEDED').length;

  return (
    <div className="space-y-5">
      {/* Key documents checklist */}
      <div data-tour="employee-key-documents" className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-gray-900">Key documents</h3>
            <p className="text-xs text-gray-400">
              {employee.compliance.validCount}/{employee.compliance.mandatoryCount} mandatory documents valid for {humanize(employee.employmentType)} staff · expiring = within {expiringDays} days
            </p>
          </div>
          {canUpload && <button onClick={() => onUpload({ mode: 'new' })} className={btn.primary}><Upload size={14} /> Upload document</button>}
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {items.map((i) => {
            const doc = docs.find((d) => d.id === i.docId);
            return (
              <div key={i.key} className={`rounded-xl border p-3 ${i.mandatory ? 'border-gray-100' : 'border-dashed border-gray-200 opacity-80'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-gray-800">{i.label}</p>
                    <p className="text-[11px] text-gray-400">{i.mandatory ? 'Mandatory' : 'Optional'}{i.number && <> · <span className="font-mono">{i.number}</span></>}</p>
                  </div>
                  <DocStateChip state={i.state} daysLeft={i.daysLeft} />
                </div>
                <p className="mt-2 text-xs text-gray-500">{i.expiry ? `Expires ${fmtDate(i.expiry)}` : i.state === 'missing' ? 'Not on file' : 'No expiry date'}</p>
                {canUpload && (
                  <div className="mt-2 flex gap-3 text-xs font-semibold">
                    {doc && doc.status !== 'PENDING_VERIFICATION'
                      ? <button onClick={() => onUpload({ mode: 'renew', doc })} className="text-primary-500 hover:underline">Renew</button>
                      : <button onClick={() => onUpload({ mode: 'new', type: i.key })} className="text-primary-500 hover:underline">Upload</button>}
                    {doc?.status === 'PENDING_VERIFICATION' && (
                      <button disabled={statusBusy(doc.id)} onClick={() => setStatus.mutate({ id: doc.id, status: 'VALID' })} className="inline-flex items-center gap-1 text-emerald-600 hover:underline disabled:opacity-60">{statusBusy(doc.id) && <Spinner size={11} />}Verify</button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* All documents grouped by type */}
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-gray-900">All documents ({visible.length})</h3>
        {superseded > 0 && (
          <label className="flex items-center gap-2 text-xs text-gray-500">
            <input type="checkbox" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} /> Show superseded ({superseded})
          </label>
        )}
      </div>
      {groups.length === 0 ? (
        <Empty icon={FileText} title="No documents uploaded yet" hint="Upload passport, visa, Emirates ID and contract copies to build the compliance record."
          action={canUpload && <button onClick={() => onUpload({ mode: 'new' })} className={btn.primary}><Upload size={14} /> Upload document</button>} />
      ) : groups.map(([type, list]) => (
        <div key={type} className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
          <div className="flex items-center justify-between bg-gray-50/70 px-5 py-2.5">
            <span className="text-xs font-bold uppercase tracking-wide text-gray-500">{humanize(type)}</span>
            <span className="text-[11px] text-gray-400">{list.length} file{list.length === 1 ? '' : 's'}</span>
          </div>
          <div className="divide-y divide-gray-50">
            {list.map((d) => {
              const st = d.status === 'SUPERSEDED' ? null : expiryState(d.expiryDate, expiringDays);
              return (
                <div key={d.id} className={`flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center ${d.status === 'SUPERSEDED' ? 'opacity-60' : ''}`}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-gray-800">{d.title}</span>
                      <DocStatusPill status={d.status} />
                      {st && <DocStateChip state={st} daysLeft={Math.ceil((new Date(d.expiryDate).getTime() - Date.now()) / 86400000)} />}
                      {d.source === 'PORTAL' && <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">Portal</span>}
                      {d.replacesId && <span className="text-[10px] font-semibold text-amber-600">Renewal</span>}
                    </div>
                    <p className="mt-0.5 text-xs text-gray-400">
                      {d.documentNo && <><span className="font-mono text-gray-500">{d.documentNo}</span> · </>}
                      {d.issuingAuthority && <>{d.issuingAuthority} · </>}
                      Issued {fmtDate(d.issueDate)} · Expires {fmtDate(d.expiryDate)} · Uploaded {fmtDate(d.createdAt)}{d.uploadedBy ? ` by ${d.uploadedBy}` : ''}
                      {!d.filePath && ' · no file attached'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {d.filePath && <button title="Preview" disabled={busy === `${d.id}:pv`} onClick={() => run(`${d.id}:pv`, () => previewDocument(d.id))} className={btn.icon}>{busy === `${d.id}:pv` ? <Spinner size={14} /> : <Eye size={15} />}</button>}
                    {d.filePath && <button title="Download" disabled={busy === `${d.id}:dl`} onClick={() => run(`${d.id}:dl`, () => downloadAuthed(`/documents/${d.id}/download`, d.title))} className={btn.icon}>{busy === `${d.id}:dl` ? <Spinner size={14} /> : <Download size={15} />}</button>}
                    <button title="Version history" onClick={() => setHistoryId(d.id)} className={btn.icon}><History size={15} /></button>
                    {canUpload && d.status === 'PENDING_VERIFICATION' && (
                      <>
                        <button title="Verify" disabled={statusBusy(d.id)} onClick={() => setStatus.mutate({ id: d.id, status: 'VALID' })} className={`${btn.icon} hover:!text-emerald-600`}>{statusBusy(d.id, 'VALID') ? <Spinner size={14} /> : <CheckCircle2 size={15} />}</button>
                        <button title="Reject" disabled={statusBusy(d.id)} onClick={() => setStatus.mutate({ id: d.id, status: 'REJECTED' })} className={`${btn.icon} hover:!text-red-600`}>{statusBusy(d.id, 'REJECTED') ? <Spinner size={14} /> : <XCircle size={15} />}</button>
                      </>
                    )}
                    {canUpload && d.status === 'VALID' && (
                      <button title="Mark renewal in progress" disabled={statusBusy(d.id)} onClick={() => setStatus.mutate({ id: d.id, status: 'RENEWAL_IN_PROGRESS' })} className={btn.icon}>{statusBusy(d.id) ? <Spinner size={14} /> : <Hourglass size={15} />}</button>
                    )}
                    {canUpload && d.status !== 'SUPERSEDED' && d.status !== 'REJECTED' && (
                      <button title="Upload renewal" onClick={() => onUpload({ mode: 'renew', doc: d })} className={btn.icon}><RefreshCw size={15} /></button>
                    )}
                    {canDelete && (
                      <button title="Delete" disabled={del.isPending && del.variables === d.id} onClick={() => { if (confirm(`Delete "${d.title}"?`)) del.mutate(d.id); }} className={`${btn.icon} hover:!text-red-600`}>{del.isPending && del.variables === d.id ? <Spinner size={14} /> : <Trash2 size={15} />}</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <HistoryModal docId={historyId} onClose={() => setHistoryId(null)} />
    </div>
  );
}

