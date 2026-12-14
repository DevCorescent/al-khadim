'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { FileClock, CheckCircle2, XCircle, Download, Printer, X, Clock, Search } from 'lucide-react';
import { useClientAuth, clientApi } from '@/lib/clientAuth';
import { saveResponseAsFile } from '@/lib/fileDownload';
import { Skeleton, Spinner } from '@/components/ui/Loaders';

interface Row {
  id: string; status: string; period: string; periodStartDay: string; employeeName: string; employeeCode: string; designation: string;
  site: string | null; regularHours: number; overtimeHours: number; totalHours: number; daysWorked: number; rejectReason: string | null;
}

const STATUS: Record<string, { label: string; cls: string }> = {
  SUBMITTED: { label: 'Awaiting your approval', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  CLIENT_APPROVED: { label: 'Approved by you', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  APPROVED: { label: 'Approved', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  INVOICED: { label: 'Invoiced', cls: 'bg-primary-50 text-primary-600 border-primary-100' },
  REJECTED: { label: 'Returned', cls: 'bg-red-50 text-red-600 border-red-200' },
};
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const fmt = (k: string) => new Date(`${k}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export default function CompanyTimesheetsPage() {
  const { accessToken } = useClientAuth();
  const qc = useQueryClient();
  const [filter, setFilter] = useState('SUBMITTED');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const { data = [], isLoading } = useQuery<Row[]>({
    queryKey: ['company-timesheets'],
    queryFn: () => clientApi(accessToken!).get('/api/client-auth/timesheets').then((r) => r.data),
    enabled: !!accessToken,
  });
  const count = (s: string[]) => data.filter((r) => s.includes(r.status)).length;
  const tiles = [
    { key: 'SUBMITTED', label: 'To approve', value: count(['SUBMITTED']), cls: 'text-amber-600' },
    { key: 'DONE', label: 'Approved', value: count(['CLIENT_APPROVED', 'APPROVED', 'INVOICED']), cls: 'text-emerald-600' },
    { key: 'REJECTED', label: 'Returned', value: count(['REJECTED']), cls: 'text-red-600' },
    { key: 'ALL', label: 'All timesheets', value: data.length, cls: 'text-gray-800' },
  ];
  const shown = data.filter((r) => (filter === 'ALL' || (filter === 'DONE' ? ['CLIENT_APPROVED', 'APPROVED', 'INVOICED'].includes(r.status) : r.status === filter))
    && (!search || `${r.employeeName} ${r.employeeCode}`.toLowerCase().includes(search.toLowerCase())));

  return (
    <div className="p-4 sm:p-6 w-full space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Timesheets</h1>
        <p className="text-sm text-gray-500 mt-0.5">Hours worked by Al Khadim staff at your sites — review, approve or return them with a comment</p>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {isLoading ? [0, 1, 2, 3].map((i) => (
          <div key={i} className="bg-white border border-gray-200 rounded-2xl p-4 space-y-2" aria-hidden>
            <Skeleton className="h-6 w-10" /><Skeleton className="h-2.5 w-20" />
          </div>
        )) : tiles.map((t) => (
          <button key={t.key} onClick={() => setFilter(t.key)} className={`bg-white border rounded-2xl p-4 text-left transition-all ${filter === t.key ? 'border-primary-300 ring-2 ring-primary-100' : 'border-gray-200 hover:border-gray-300'}`}>
            <p className={`text-2xl font-bold ${t.cls}`}>{t.value}</p>
            <p className="text-xs font-semibold text-gray-500 mt-0.5">{t.label}</p>
          </button>
        ))}
      </div>
      <div className="relative max-w-xs">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search employee" className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-primary-400/20" />
      </div>

      {isLoading ? (
        <div role="status" aria-label="Loading timesheets" className="bg-white/80 rounded-2xl border border-white shadow-[0_8px_30px_-12px_rgba(16,38,56,0.14)] divide-y divide-gray-100">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex flex-col sm:flex-row sm:items-center gap-2 px-5 py-4">
              <div className="flex-1 min-w-0 space-y-2"><Skeleton className="h-3.5 w-1/2" /><Skeleton className="h-2.5 w-1/3" /></div>
              <div className="flex items-center gap-4"><Skeleton className="h-3 w-12" /><Skeleton className="h-3 w-12" /><Skeleton className="h-5 w-24 rounded-full" /></div>
            </div>
          ))}
        </div>
      ) : !shown.length ? (
        <div className="bg-white/80 backdrop-blur-xl rounded-2xl border border-white shadow-[0_8px_30px_-12px_rgba(16,38,56,0.14)] p-12 text-center">
          <FileClock size={28} className="text-gray-300 mx-auto mb-3" />
          <p className="font-semibold text-gray-700">No timesheets here</p>
          <p className="text-sm text-gray-500 mt-1">Timesheets appear once Al Khadim submits them for your approval.</p>
        </div>
      ) : (
        <div className="bg-white/80 backdrop-blur-xl rounded-2xl border border-white shadow-[0_8px_30px_-12px_rgba(16,38,56,0.14)] divide-y divide-gray-100">
          {shown.map((r) => {
            const s = STATUS[r.status] || { label: r.status, cls: 'bg-gray-50 text-gray-600 border-gray-200' };
            return (
              <button key={r.id} onClick={() => setOpenId(r.id)} className="w-full text-left flex flex-col sm:flex-row sm:items-center gap-2 px-5 py-4 hover:bg-gray-50/60">
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-gray-900">{r.employeeName} <span className="text-xs font-normal text-gray-400">{r.employeeCode} · {r.designation}</span></p>
                  <p className="text-sm text-gray-500">{r.period}{r.site ? ` · ${r.site}` : ''}</p>
                  {r.status === 'REJECTED' && r.rejectReason && <p className="text-xs text-red-600 mt-0.5">{r.rejectReason}</p>}
                </div>
                <div className="flex items-center gap-4 text-sm">
                  <span className="tabular-nums"><b>{r.totalHours}</b> h{r.overtimeHours ? <span className="text-gray-400"> ({r.overtimeHours} OT)</span> : null}</span>
                  <span className="tabular-nums text-gray-500">{r.daysWorked} days</span>
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${s.cls}`}>{s.label}</span>
                </div>
              </button>
            );
          })}
        </div>
      )}
      {openId && <Detail id={openId} onClose={() => setOpenId(null)} onChanged={() => qc.invalidateQueries({ queryKey: ['company-timesheets'] })} />}
    </div>
  );
}

function Detail({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { accessToken } = useClientAuth();
  const qc = useQueryClient();
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState<null | 'approve' | 'reject'>(null);
  const [exporting, setExporting] = useState<null | 'csv' | 'html'>(null);
  const { data: ts, isLoading } = useQuery<any>({
    queryKey: ['company-timesheet', id],
    queryFn: () => clientApi(accessToken!).get(`/api/client-auth/timesheets/${id}`).then((r) => r.data),
    enabled: !!accessToken,
  });
  const decide = async (action: 'approve' | 'reject') => {
    if (action === 'reject' && !comment.trim()) { toast.error('Please add a comment so Al Khadim knows what to fix'); return; }
    if (busy) return;
    setBusy(action);
    try {
      await clientApi(accessToken!).post(`/api/client-auth/timesheets/${id}/${action}`, { comment });
      toast.success(action === 'approve' ? 'Timesheet approved' : 'Timesheet returned to Al Khadim');
      qc.invalidateQueries({ queryKey: ['company-timesheet', id] });
      onChanged();
      onClose();
    } catch (e: any) { toast.error(e.response?.data?.error || 'Something went wrong'); } finally { setBusy(null); }
  };
  const download = async (format: 'csv' | 'html') => {
    if (exporting) return;
    setExporting(format);
    try {
      if (format === 'csv') {
        const res = await clientApi(accessToken!).get(`/api/client-auth/timesheets/${id}/export?format=csv`, { responseType: 'blob' });
        saveResponseAsFile(res, 'timesheet.csv');
      } else {
        const win = window.open('', '_blank', 'width=1000,height=800');
        const res = await clientApi(accessToken!).get(`/api/client-auth/timesheets/${id}/export?format=html`, { responseType: 'text' });
        if (win) { win.document.open(); win.document.write(res.data); win.document.close(); }
      }
    } catch { toast.error('Download failed'); } finally { setExporting(null); }
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-white w-full sm:max-w-3xl max-h-[92vh] rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col">
        <div className="flex items-start justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <p className="font-bold text-gray-900">{ts?.employeeName || 'Timesheet'}</p>
            {ts && <p className="text-xs text-gray-500">{ts.employeeCode} · {ts.designation} · {ts.period}{ts.site ? ` · ${ts.site}` : ''}</p>}
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center hover:bg-gray-200"><X size={16} /></button>
        </div>
        {isLoading || !ts ? (
          <div role="status" aria-label="Loading timesheet" className="p-5 space-y-4">
            <div className="grid grid-cols-4 gap-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
            <div className="rounded-xl border border-gray-100 divide-y divide-gray-50">
              {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="flex gap-3 px-3 py-2.5"><Skeleton className="h-3 w-16" /><Skeleton className="h-3 w-20" /><Skeleton className="h-3 flex-1" /></div>)}
            </div>
          </div>
        ) : (
          <div className="overflow-y-auto p-5 space-y-4">
            <div className="grid grid-cols-4 gap-2 text-center">
              {[['Regular', ts.regularHours], ['Overtime', ts.overtimeHours], ['Total', ts.totalHours], ['Days', ts.daysWorked]].map(([k, v]) => (
                <div key={k} className="rounded-xl bg-gray-50 py-2"><p className="text-[10px] uppercase font-semibold text-gray-400">{k}</p><p className="text-lg font-bold text-gray-900">{v}</p></div>
              ))}
            </div>
            <div className="overflow-hidden rounded-xl border border-gray-100">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-[11px] uppercase text-gray-400"><tr><th className="text-left px-3 py-2">Day</th><th className="hidden sm:table-cell text-left px-2">In–Out</th><th className="text-right px-2">Hours</th><th className="text-right px-2">OT</th><th className="text-left px-3">Work done</th></tr></thead>
                <tbody>
                  {ts.days.filter((d: any) => d.entry || d.attendance).map((d: any) => (
                    <tr key={d.date} className="border-t border-gray-50 align-top">
                      <td className="px-3 py-2 whitespace-nowrap"><b>{fmt(d.date)}</b> <span className="text-xs text-gray-400">{WD[d.weekday]}</span>
                        <div className="sm:hidden text-[11px] text-gray-500">{d.attendance?.inTime ? `${d.attendance.inTime}–${d.attendance.outTime || '…'}` : d.attendance?.status?.toLowerCase().replace('_', ' ') || '—'}</div></td>
                      <td className="hidden sm:table-cell px-2 py-2 text-xs text-gray-500 whitespace-nowrap">{d.attendance?.inTime ? `${d.attendance.inTime}–${d.attendance.outTime || '…'}` : d.attendance?.status?.toLowerCase().replace('_', ' ') || '—'}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{d.entry?.hours ?? '—'}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{d.entry?.overtimeHours || '—'}</td>
                      <td className="px-3 py-2 text-xs text-gray-600 break-words max-w-0 w-full">{d.entry?.task}{d.entry?.description ? <span className="text-gray-400"> — {d.entry.description}</span> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {ts.status === 'SUBMITTED' ? (
              <div className="space-y-2">
                <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Comment (required if you return it)" className="w-full text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-400/20" />
                <div className="flex flex-wrap justify-end gap-2">
                  <button disabled={!!busy} onClick={() => decide('reject')} className="inline-flex items-center gap-1.5 border border-red-200 text-red-600 hover:bg-red-50 font-semibold text-sm px-4 py-2 rounded-xl disabled:opacity-60">{busy === 'reject' ? <Spinner size={15} /> : <XCircle size={15} />} Return with comment</button>
                  <button disabled={!!busy} onClick={() => decide('approve')} className="inline-flex items-center gap-1.5 bg-primary-400 hover:bg-primary-500 text-white font-semibold text-sm px-4 py-2 rounded-xl disabled:opacity-60">{busy === 'approve' ? <Spinner size={15} onDark /> : <CheckCircle2 size={15} />} Approve</button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-gray-500 flex items-center gap-1.5"><Clock size={14} />
                {ts.clientApprovedAt ? `Approved ${fmt(ts.clientApprovedAt.slice(0, 10))}${ts.clientApprovedByName ? ` by ${ts.clientApprovedByName}` : ''}` : STATUS[ts.status]?.label}
                {ts.rejectReason && ts.status === 'REJECTED' ? ` — ${ts.rejectReason}` : ''}
              </p>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2 px-5 py-3 border-t border-gray-100">
          <button onClick={() => download('csv')} disabled={!!exporting} className="inline-flex items-center gap-1.5 border border-gray-200 text-gray-700 hover:bg-gray-50 font-semibold text-sm px-3 py-2 rounded-xl disabled:opacity-60">{exporting === 'csv' ? <Spinner size={14} /> : <Download size={14} />} CSV</button>
          <button onClick={() => download('html')} disabled={!!exporting} className="inline-flex items-center gap-1.5 border border-gray-200 text-gray-700 hover:bg-gray-50 font-semibold text-sm px-3 py-2 rounded-xl disabled:opacity-60">{exporting === 'html' ? <Spinner size={14} /> : <Printer size={14} />} PDF</button>
        </div>
      </div>
    </div>
  );
}
