'use client';
/**
 * Upload a renewed (or first) copy of a key document for an employee.
 * With `docId` it posts to /documents/:docId/renew (the old document is superseded);
 * without, it creates a new document of `type` for the employee.
 */
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import Modal from '@/components/admin/Modal';
import { Spinner } from '@/components/ui/Loaders';
import { btn, errMsg, fmtDate, inputSm } from './EmployeeUi';

export interface RenewalTarget {
  employeeId: string;
  name: string;
  key: string;          // DocumentType
  label: string;
  docId?: string | null;
  expiry?: string | null;
  number?: string | null;
}

export default function HrRenewalModal({ target, onClose, onDone }: { target: RenewalTarget | null; onClose: () => void; onDone?: () => void }) {
  const [file, setFile] = useState<File | null>(null);

  const save = useMutation({
    mutationFn: (fd: FormData) => target?.docId
      ? api.post(`/documents/${target.docId}/renew`, fd, { headers: { 'Content-Type': 'multipart/form-data' } })
      : api.post('/documents', fd, { headers: { 'Content-Type': 'multipart/form-data' } }),
    onSuccess: () => { toast.success('Renewed document uploaded'); setFile(null); onDone?.(); onClose(); },
    onError: (e: any) => toast.error(errMsg(e, 'Upload failed')),
  });

  if (!target) return null;

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!file) { toast.error('Choose a file'); return; }
    const fd = new FormData(e.currentTarget);
    fd.set('file', file);
    if (!target.docId) {
      fd.set('type', target.key);
      fd.set('employeeId', target.employeeId);
      if (!fd.get('title')) fd.set('title', target.label);
    }
    save.mutate(fd);
  };

  return (
    <Modal isOpen={!!target} onClose={onClose} title={`Upload renewed ${target.label}`} size="md">
      <form onSubmit={submit} className="space-y-3">
        <div className="rounded-xl bg-gray-50 px-3 py-2.5 text-xs text-gray-600">
          <span className="font-semibold text-gray-900">{target.name}</span> · {target.label}
          {target.expiry && <> · current expiry <span className="font-semibold">{fmtDate(target.expiry)}</span></>}
          {target.docId && <p className="mt-1 text-gray-400">The current document will be marked superseded and kept in the version history.</p>}
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-gray-600">Title</label>
          <input name="title" defaultValue={target.label} className={inputSm} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-gray-600">Document no.</label>
            <input name="documentNo" defaultValue={target.number || ''} className={inputSm} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-gray-600">Issuing authority</label>
            <input name="issuingAuthority" placeholder="e.g. GDRFA Dubai" className={inputSm} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-gray-600">Issue date</label>
            <input name="issueDate" type="date" className={inputSm} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-gray-600">New expiry date *</label>
            <input name="expiryDate" type="date" required className={inputSm} />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-gray-600">File * (PDF, JPG, PNG, Word — max 10 MB)</label>
          <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx" onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="block w-full text-sm text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-primary-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-primary-600" />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-gray-600">Notes</label>
          <textarea name="notes" rows={2} className={`${inputSm} resize-none`} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={btn.ghost}>Cancel</button>
          <button type="submit" disabled={save.isPending} className={btn.primary}>{save.isPending && <Spinner size={14} onDark />}{save.isPending ? 'Uploading…' : 'Upload'}</button>
        </div>
      </form>
    </Modal>
  );
}
