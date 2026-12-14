'use client';
import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Activity, ArrowRight, Download, MessageSquarePlus } from 'lucide-react';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import { LoadingOverlay, Skeleton, Spinner } from '@/components/ui/Loaders';
import { Empty, btn, downloadAuthed, errMsg, fmtDate, fmtDateTime, humanize, inputSm } from './EmployeeUi';

const CATEGORIES = ['PROFILE', 'STATUS', 'CONTRACT', 'ASSIGNMENT', 'DOCUMENT', 'ATTENDANCE', 'TIMESHEET', 'LEAVE', 'PAYROLL', 'ASSET', 'CASE', 'REVIEW', 'PORTAL', 'NOTE', 'SYSTEM'];
const CAT_COLOR: Record<string, string> = {
  PROFILE: 'bg-primary-400', STATUS: 'bg-red-500', CONTRACT: 'bg-amber-500', ASSIGNMENT: 'bg-indigo-500', DOCUMENT: 'bg-sky-500',
  ATTENDANCE: 'bg-teal-500', TIMESHEET: 'bg-cyan-500', LEAVE: 'bg-violet-500', PAYROLL: 'bg-emerald-500', ASSET: 'bg-orange-500',
  CASE: 'bg-rose-500', REVIEW: 'bg-yellow-500', PORTAL: 'bg-slate-500', NOTE: 'bg-gray-400', SYSTEM: 'bg-gray-300',
};

const val = (v: unknown) => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return fmtDate(v);
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return v.toLocaleString();
  const s = String(v);
  return /^[A-Z_]+$/.test(s) ? humanize(s) : s;
};

export default function EmployeeActivityTab({ employee }: { employee: any }) {
  const qc = useQueryClient();
  const can = useCan();
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(50);
  const [note, setNote] = useState('');
  const [exporting, setExporting] = useState(false);
  const params = { category: category || undefined, search: search || undefined, limit };
  const { data, isLoading, isPlaceholderData } = useQuery({
    queryKey: ['employee-logs', employee.id, params],
    queryFn: () => api.get(`/employees/${employee.id}/logs`, { params }).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const addNote = useMutation({
    mutationFn: () => api.post(`/employees/${employee.id}/logs`, { title: note }),
    onSuccess: () => { setNote(''); qc.invalidateQueries({ queryKey: ['employee-logs', employee.id] }); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const counts: Record<string, number> = data?.categories || {};
  const rows: any[] = data?.data || [];

  // Group by day for the timeline.
  const days = new Map<string, any[]>();
  for (const r of rows) {
    const k = fmtDate(r.createdAt);
    days.set(k, [...(days.get(k) || []), r]);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => setCategory('')} className={`rounded-full px-3 py-1 text-xs font-semibold ${!category ? 'bg-primary-400 text-white' : 'bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-gray-50'}`}>All</button>
        {CATEGORIES.filter((c) => counts[c]).map((c) => (
          <button key={c} onClick={() => setCategory(c)} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${category === c ? 'bg-primary-400 text-white' : 'bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-gray-50'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${CAT_COLOR[c]}`} />{humanize(c)} <span className="opacity-60">{counts[c]}</span>
          </button>
        ))}
        <div className="ml-auto flex gap-2">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search activity…" className={`${inputSm} w-48`} />
          <button disabled={exporting} onClick={() => { setExporting(true); downloadAuthed(`/employees/${employee.id}/logs`, 'activity.csv', { format: 'csv', category: category || undefined }).finally(() => setExporting(false)); }} className={btn.ghost}>{exporting ? <Spinner size={14} /> : <Download size={14} />} CSV</button>
        </div>
      </div>

      {can('employees', 'edit') && (
        <form onSubmit={(e) => { e.preventDefault(); if (note.trim()) addNote.mutate(); }} className="flex gap-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note to the timeline…" className={inputSm} />
          <button disabled={!note.trim() || addNote.isPending} className={btn.primary}>{addNote.isPending ? <Spinner size={14} onDark /> : <MessageSquarePlus size={14} />} Add</button>
        </form>
      )}

      {isLoading ? (
        <div className="space-y-3 border-l border-gray-200 pl-5" aria-busy>
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="rounded-xl border border-gray-100 bg-white px-4 py-3 space-y-2"><Skeleton className="h-3 w-1/2" /><Skeleton className="h-2.5 w-1/3" /></div>
          ))}
        </div>
      ) : rows.length === 0 ? <Empty icon={Activity} title="No activity yet" /> : (
        <LoadingOverlay show={isPlaceholderData}>
        <div className="space-y-5">
          {[...days.entries()].map(([day, list]) => (
            <div key={day}>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-gray-400">{day}</p>
              <ol className="relative space-y-3 border-l border-gray-200 pl-5">
                {list.map((r) => (
                  <li key={r.id} className="relative">
                    <span className={`absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-gray-50 ${CAT_COLOR[r.category] || 'bg-gray-300'}`} />
                    <div className="rounded-xl border border-gray-100 bg-white px-4 py-2.5 shadow-sm">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-sm font-semibold text-gray-800">{r.title}</p>
                        <p className="text-[11px] text-gray-400">{fmtDateTime(r.createdAt)} · {r.actorName || humanize(r.actorType)}{r.actorType !== 'STAFF' && r.actorType !== 'SYSTEM' ? ` (${humanize(r.actorType)})` : ''}</p>
                      </div>
                      {Array.isArray(r.changes) && r.changes.length > 0 && (
                        <ul className="mt-1.5 space-y-0.5">
                          {r.changes.map((c: any, i: number) => (
                            <li key={i} className="flex flex-wrap items-center gap-1.5 text-xs">
                              <span className="font-semibold text-gray-600">{c.label}:</span>
                              <span className="text-gray-400 line-through decoration-gray-300">{val(c.from)}</span>
                              <ArrowRight size={11} className="text-amber-500" />
                              <span className="font-semibold text-gray-800">{val(c.to)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {r.details && !r.details.startsWith('{') && <p className="mt-1 whitespace-pre-line text-xs text-gray-500">{r.details}</p>}
                      <span className="mt-1 inline-block text-[10px] font-bold uppercase tracking-wide text-gray-300">{r.category}</span>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ))}
          {data.total > rows.length && (
            <div className="text-center"><button disabled={isPlaceholderData} onClick={() => setLimit(limit + 50)} className={btn.ghost}>{isPlaceholderData && <Spinner size={14} />}Load more ({data.total - rows.length} older)</button></div>
          )}
        </div>
        </LoadingOverlay>
      )}
    </div>
  );
}
