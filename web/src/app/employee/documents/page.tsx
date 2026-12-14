'use client';
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { AlertTriangle, CheckCircle2, Clock, Eye, FileText, Upload, X } from 'lucide-react';
import { apiError, employeeApi } from '@/lib/employeeAuth';
import { Skeleton, Spinner } from '@/components/ui/Loaders';
import { blobFromResponse, isViewableMime, mimeFromResponse, saveResponseAsFile } from '@/lib/fileDownload';
import { Card, Empty, PageHeader, Pill, RowsSkeleton, SectionTitle, StatusPill, btnPrimary, fmtDate, input, label } from '../_components/ui';

const api = () => employeeApi();

function ExpiryBadge({ expiry, daysLeft }: { expiry: string; daysLeft: number | null }) {
  if (expiry === 'expired') return <Pill tone="alert"><AlertTriangle size={11} />Expired</Pill>;
  if (expiry === 'expiring') return <Pill tone="gold"><Clock size={11} />{daysLeft}d left</Pill>;
  if (expiry === 'valid') return <Pill tone="navy"><CheckCircle2 size={11} />Valid</Pill>;
  return null;
}

function UploadForm({ types, onDone }: { types: { value: string; label: string }[]; onDone: () => void }) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [f, setF] = useState({ type: 'PASSPORT', title: '', documentNo: '', issueDate: '', expiryDate: '' });
  const [file, setFile] = useState<File | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      Object.entries(f).forEach(([k, v]) => v && fd.append(k, v));
      fd.append('file', file!);
      return api().post('/api/employee-portal/documents', fd);
    },
    onSuccess: () => { toast.success('Uploaded — HR will verify it shortly'); qc.invalidateQueries({ queryKey: ['ess-documents'] }); qc.invalidateQueries({ queryKey: ['ess-me'] }); onDone(); },
    onError: (e) => toast.error(apiError(e)),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Card>
      <SectionTitle action={<button onClick={onDone} className="grid h-8 w-8 place-items-center rounded-full bg-[#F7F5F0] text-[#102638]"><X size={15} /></button>}>Upload a document</SectionTitle>
      <form onSubmit={(e) => { e.preventDefault(); if (!file) return toast.error('Choose a file'); save.mutate(); }} className="space-y-3">
        <div><label className={label}>Type</label><select value={f.type} onChange={set('type')} className={input}>{types.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></div>
        <div><label className={label}>Title (optional)</label><input value={f.title} maxLength={200} onChange={set('title')} placeholder="e.g. Passport — renewed" className={input} /></div>
        <div><label className={label}>Document number</label><input value={f.documentNo} maxLength={100} onChange={set('documentNo')} className={input} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className={label}>Issue date</label><input type="date" value={f.issueDate} onChange={set('issueDate')} className={input} /></div>
          <div><label className={label}>Expiry date</label><input type="date" value={f.expiryDate} onChange={set('expiryDate')} className={input} /></div>
        </div>
        <button type="button" onClick={() => fileRef.current?.click()} className="flex w-full flex-col items-center gap-1 rounded-2xl border-2 border-dashed border-[#102638]/15 bg-[#F7F5F0] py-6 text-sm text-[#102638]">
          <Upload size={20} className="text-[#C3A16A]" />
          <span className="font-semibold">{file ? file.name : 'Take a photo or choose a file'}</span>
          <span className="text-[11px] text-[#102638]/45">PDF, JPG, PNG or Word · up to 10 MB</span>
        </button>
        <input ref={fileRef} type="file" accept="image/*,application/pdf,.doc,.docx" className="hidden" onChange={(e) => setFile(e.target.files?.[0] || null)} />
        <button disabled={save.isPending || !file} className={`${btnPrimary} w-full`}>{save.isPending ? <><Spinner size={15} onDark /> Uploading…</> : 'Upload'}</button>
      </form>
    </Card>
  );
}

export default function DocumentsPage() {
  const [form, setForm] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: ['ess-documents'], queryFn: () => api().get('/api/employee-portal/documents').then((r) => r.data) });

  const [opening, setOpening] = useState<string | null>(null);
  const open = async (d: any) => {
    if (opening) return;
    setOpening(d.id);
    try {
      const res = await api().get(`/api/employee-portal/documents/${d.id}/download?inline=1`, { responseType: 'blob' });
      if (isViewableMime(mimeFromResponse(res))) window.open(URL.createObjectURL(blobFromResponse(res)), '_blank');
      else saveResponseAsFile(res, d.title);
    } catch (e) {
      toast.error(apiError(e, 'Could not open the file'));
    } finally {
      setOpening(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Documents" subtitle="Keep your visa, ID and certificates up to date"
        action={!form && <button onClick={() => setForm(true)} disabled={!data} className={btnPrimary}><Upload size={16} /> Upload</button>} />
      {form && data && <UploadForm types={data.types} onDone={() => setForm(false)} />}
      {isLoading || !data ? (
        <>
          <Card>
            <div className="mb-3 flex items-center justify-between"><Skeleton className="h-3 w-28" /><Skeleton className="h-3 w-20" /></div>
            <div aria-hidden className="divide-y divide-[#102638]/[0.06]">
              {[0, 1, 2, 3].map((i) => <div key={i} className="flex items-center gap-3 py-2.5"><Skeleton className="h-3.5 flex-1" /><Skeleton className="h-5 w-16 rounded-full" /></div>)}
            </div>
          </Card>
          <RowsSkeleton rows={3} />
        </>
      ) : (
        <>
          <Card>
            <SectionTitle action={<span className="text-xs font-bold text-[#102638]">{data.compliance.score}% complete</span>}>Key documents</SectionTitle>
            <ul className="divide-y divide-[#102638]/[0.06]">
              {data.compliance.items.map((i: any) => (
                <li key={i.key} className="flex items-center gap-3 py-2.5 text-sm">
                  <span className="flex-1 font-semibold text-[#102638]">{i.label}{i.mandatory && <span className="ml-1 text-[#C3A16A]">*</span>}</span>
                  {i.expiry && <span className="text-xs text-[#102638]/50">{fmtDate(i.expiry)}</span>}
                  {i.state === 'expired' ? <Pill tone="alert">Expired</Pill>
                    : i.state === 'expiring' ? <Pill tone="gold">{i.daysLeft}d left</Pill>
                    : i.state === 'missing' ? <Pill tone="muted">Missing</Pill>
                    : i.state === 'pending' ? <Pill tone="gold">Being verified</Pill>
                    : i.state === 'renewal' ? <Pill tone="gold">Renewal</Pill>
                    : <Pill tone="solid">Valid</Pill>}
                </li>
              ))}
            </ul>
          </Card>

          <div>
            <SectionTitle>My uploads &amp; records</SectionTitle>
            {!data.data.length ? <Card><Empty icon={FileText} title="No documents yet" hint="Upload a photo of your passport, visa or Emirates ID." /></Card> : (
              <div className="space-y-2">
                {data.data.map((d: any) => (
                  <Card key={d.id} className="flex items-center gap-3 py-3.5">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#F7F5F0] text-[#C3A16A]"><FileText size={18} /></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-[#102638]">{d.title}</p>
                      <p className="text-xs text-[#102638]/50">{d.typeLabel}{d.expiryDate ? ` · expires ${fmtDate(d.expiryDate)}` : ''}</p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {d.status !== 'VALID' && <StatusPill status={d.status} />}
                        <ExpiryBadge expiry={d.expiry} daysLeft={d.daysLeft} />
                      </div>
                    </div>
                    <button onClick={() => open(d)} disabled={opening === d.id} className="grid h-9 w-9 place-items-center rounded-full border border-[#102638]/10 text-[#102638] disabled:opacity-60" title="View">{opening === d.id ? <Spinner size={16} /> : <Eye size={16} />}</button>
                  </Card>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
