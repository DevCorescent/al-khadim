'use client';
import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { LoadingOverlay, Spinner } from '@/components/ui/Loaders';
import { useRouter, useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import Modal from '@/components/admin/Modal';
import toast from 'react-hot-toast';
import { Plus, Search, ChevronLeft, ChevronRight, ExternalLink, Ban, Undo2, History } from 'lucide-react';
import {
  PageHeader, DateRangeBar, Card, Loading, Empty, ErrorBox, ReportExport, money, fmtDate, todayIso,
  th, td, num, AccountLink, SOURCE_LABELS, TYPE_LABELS, TYPE_ORDER, presetRange, Range,
} from '../_components/ui';

const LIMIT = 50;
const SOURCE_BADGE: Record<string, string> = {
  MANUAL: 'bg-primary-400/10 text-primary-400', REVERSAL: 'bg-amber-50 text-amber-700', OPENING: 'bg-amber-50 text-amber-700',
};
const errMsg = (e: any, fallback: string) => e?.response?.data?.error || fallback;

function SourceBadge({ type }: { type: string }) {
  return <span className={`badge ${SOURCE_BADGE[type] || 'bg-gray-100 text-gray-600'}`}>{SOURCE_LABELS[type] || type}</span>;
}

const EXPORT_COLUMNS = [
  { key: 'entryNo', label: 'Entry' },
  { key: 'date', label: 'Date', exportValue: (r: any) => (r.date ? String(r.date).slice(0, 10) : '') },
  { key: 'sourceType', label: 'Source', exportValue: (r: any) => SOURCE_LABELS[r.sourceType] || r.sourceType },
  { key: 'status', label: 'Status' },
  { key: 'memo', label: 'Memo' },
  { key: 'reference', label: 'Reference' },
  { key: 'accountCode', label: 'Account code' },
  { key: 'accountName', label: 'Account' },
  { key: 'description', label: 'Line description' },
  { key: 'debit', label: 'Debit' },
  { key: 'credit', label: 'Credit' },
];

export default function Page() {
  return <Suspense fallback={<Loading />}><Journal /></Suspense>;
}

function Journal() {
  const canCreate = useCan()('finance', 'create');
  const router = useRouter();
  const sp = useSearchParams();
  const def = presetRange('this-year');
  const range: Range = { from: sp.get('from') || def.from, to: sp.get('to') || def.to };
  const sourceType = sp.get('sourceType') || '';
  const accountId = sp.get('accountId') || '';
  const status = sp.get('status') || 'POSTED';
  const search = sp.get('search') || '';
  const page = Number(sp.get('page')) || 1;
  const entryId = sp.get('entry');
  const [searchInput, setSearchInput] = useState(search);

  const setParams = (patch: Record<string, string | null>, resetPage = true) => {
    const p = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) p.set(k, v); else p.delete(k); }
    if (resetPage && !('page' in patch)) p.delete('page');
    router.replace(`?${p}`, { scroll: false });
  };

  const { data: accounts } = useQuery<any[]>({
    queryKey: ['ledger-accounts', 'all'],
    queryFn: () => api.get('/accounting/accounts').then((r) => r.data),
  });

  const { data, isLoading, error, isPlaceholderData } = useQuery<{ data: any[]; total: number }>({
    queryKey: ['journal', range.from, range.to, sourceType, accountId, status, search, page],
    placeholderData: keepPreviousData,
    queryFn: () => api.get('/accounting/journal', {
      params: { from: range.from, to: range.to, sourceType: sourceType || undefined, accountId: accountId || undefined, status, search: search || undefined, page, limit: LIMIT },
    }).then((r) => r.data),
  });
  const entries = data?.data || [];
  const total = data?.total || 0;
  const pages = Math.max(1, Math.ceil(total / LIMIT));

  const exportRows = useMemo(() => entries.flatMap((e: any) => e.lines.map((l: any) => ({
    entryNo: e.entryNo, date: e.date, sourceType: e.sourceType, status: e.status, memo: e.memo, reference: e.reference,
    accountCode: l.account?.code, accountName: l.account?.name, description: l.description, debit: l.debit, credit: l.credit,
  }))), [entries]);

  const groupedAccounts = useMemo(() => TYPE_ORDER.map((t) => ({
    type: t, list: (accounts || []).filter((a) => a.type === t).sort((x, y) => x.code.localeCompare(y.code, undefined, { numeric: true })),
  })), [accounts]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Journal"
        subtitle="Every double-entry posting in the ledger — automatic and manual."
        actions={<>
          <ReportExport columns={EXPORT_COLUMNS} rows={exportRows} filename="Journal" title={`Journal ${range.from} to ${range.to}`} />
          {canCreate && <Link data-tour="journal-new" href="/admin/finance/journal/new" className="btn-primary text-sm py-2 px-4"><Plus size={14} /> New journal entry</Link>}
        </>}
      />

      <DateRangeBar value={range} onChange={(r) => setParams({ from: r.from, to: r.to })}>
        <select data-tour="journal-source-filter" value={sourceType} onChange={(e) => setParams({ sourceType: e.target.value })}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none">
          <option value="">All sources</option>
          {Object.entries(SOURCE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select value={accountId} onChange={(e) => setParams({ accountId: e.target.value })}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none max-w-[220px]">
          <option value="">All accounts</option>
          {groupedAccounts.map((g) => g.list.length ? (
            <optgroup key={g.type} label={TYPE_LABELS[g.type]}>
              {g.list.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
            </optgroup>
          ) : null)}
        </select>
        <select value={status} onChange={(e) => setParams({ status: e.target.value === 'POSTED' ? null : e.target.value })}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none">
          <option value="POSTED">Posted</option>
          <option value="VOID">Void</option>
          <option value="ALL">All statuses</option>
        </select>
        <form data-tour="journal-search" onSubmit={(e) => { e.preventDefault(); setParams({ search: searchInput.trim() || null }); }} className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300" />
          <input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} onBlur={() => searchInput.trim() !== search && setParams({ search: searchInput.trim() || null })}
            placeholder="Entry no, memo, reference…"
            className="text-sm border border-gray-200 rounded-xl pl-8 pr-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-primary-400/30 w-56" />
        </form>
      </DateRangeBar>

      <LoadingOverlay show={isPlaceholderData}>
      <Card>
        {isLoading ? <Loading rows={8} /> : error ? <div className="p-4"><ErrorBox error={error} /></div> : !entries.length ? <Empty>No journal entries match these filters.</Empty> : (
          <div data-tour="journal-table" className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="text-left border-b border-gray-100">
                  <th className={th}>Entry</th>
                  <th className={th}>Date</th>
                  <th className={th}>Source</th>
                  <th className={th}>Memo</th>
                  <th className={th}>Reference</th>
                  <th className={`${th} text-right`}>Amount (AED)</th>
                  <th className={th}>Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {entries.map((e: any) => {
                  const isVoid = e.status === 'VOID';
                  return (
                    <tr key={e.id} onClick={() => setParams({ entry: e.id }, false)}
                      className={`cursor-pointer hover:bg-gray-50/70 ${isVoid ? 'text-gray-400' : ''}`}>
                      <td className={`${td} font-mono text-xs font-semibold ${isVoid ? 'line-through' : 'text-primary-400'}`}>{e.entryNo}</td>
                      <td className={`${td} whitespace-nowrap`}>{fmtDate(e.date)}</td>
                      <td className={td}><SourceBadge type={e.sourceType} /></td>
                      <td className={`${td} max-w-xs truncate ${isVoid ? 'line-through' : 'text-gray-700'}`} title={e.memo || ''}>{e.memo || '—'}</td>
                      <td className={`${td} text-gray-500`}>{e.reference || '—'}</td>
                      <td className={`${td} ${num} font-semibold ${isVoid ? 'line-through' : 'text-gray-900'}`}>{money(e.totalAmount)}</td>
                      <td className={td}>
                        {isVoid ? <span className="badge bg-gray-100 text-gray-500">Void</span> : <span className="badge bg-emerald-50 text-emerald-700">Posted</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {total > 0 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-gray-50 text-xs text-gray-500">
            <span>{(page - 1) * LIMIT + 1}–{Math.min(page * LIMIT, total)} of {total} entries</span>
            <div className="flex items-center gap-1">
              <button disabled={page <= 1} onClick={() => setParams({ page: String(page - 1) }, false)}
                className="p-1.5 rounded-lg border border-gray-200 disabled:opacity-40 hover:bg-gray-50"><ChevronLeft size={14} /></button>
              <span className="px-2">Page {page} / {pages}</span>
              <button disabled={page >= pages} onClick={() => setParams({ page: String(page + 1) }, false)}
                className="p-1.5 rounded-lg border border-gray-200 disabled:opacity-40 hover:bg-gray-50"><ChevronRight size={14} /></button>
            </div>
          </div>
        )}
      </Card>
      </LoadingOverlay>

      {entryId && <EntryModal id={entryId} onClose={() => setParams({ entry: null }, false)} onOpen={(id) => setParams({ entry: id }, false)} />}
    </div>
  );
}

function EntryModal({ id, onClose, onOpen }: { id: string; onClose: () => void; onOpen: (id: string) => void }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<null | 'void' | 'reverse'>(null);
  const can = useCan();
  const [reason, setReason] = useState('');
  const [revDate, setRevDate] = useState(todayIso());

  const { data: e, isLoading, error } = useQuery<any>({
    queryKey: ['journal-entry', id],
    queryFn: () => api.get(`/accounting/journal/${id}`).then((r) => r.data),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['journal'] });
    qc.invalidateQueries({ queryKey: ['journal-entry'] });
    qc.invalidateQueries({ queryKey: ['ledger-accounts'] });
  };
  const voidM = useMutation({
    mutationFn: () => api.post(`/accounting/journal/${id}/void`, { reason: reason.trim() || undefined }),
    onSuccess: () => { refresh(); toast.success('Entry voided'); setMode(null); },
    onError: (err: any) => toast.error(errMsg(err, 'Failed to void entry')),
  });
  const reverseM = useMutation({
    mutationFn: () => api.post(`/accounting/journal/${id}/reverse`, { date: revDate }),
    onSuccess: (r) => { refresh(); toast.success(`Reversal ${r.data?.entryNo || ''} posted`); setMode(null); if (r.data?.id) onOpen(r.data.id); },
    onError: (err: any) => toast.error(errMsg(err, 'Failed to reverse entry')),
  });

  const totals = useMemo(() => (e?.lines || []).reduce((s: any, l: any) => ({ debit: s.debit + (l.debit || 0), credit: s.credit + (l.credit || 0) }), { debit: 0, credit: 0 }), [e]);
  const posted = e?.status === 'POSTED';
  const canVoid = can('finance', 'edit') && posted && (e?.sourceType === 'MANUAL' || e?.sourceType === 'REVERSAL');
  const canReverse = can('finance', 'create') && posted && e?.sourceType === 'MANUAL' && !e?.reversedBy;

  return (
    <Modal isOpen onClose={onClose} title={e ? `Journal entry ${e.entryNo}` : 'Journal entry'} size="xl">
      {isLoading ? <Loading variant="panel" label="Loading entry…" /> : error ? <ErrorBox error={error} /> : e && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <SourceBadge type={e.sourceType} />
                {e.status === 'VOID' ? <span className="badge bg-gray-100 text-gray-500">Void</span> : <span className="badge bg-emerald-50 text-emerald-700">Posted</span>}
                {e.reversedBy && (
                  <button onClick={() => onOpen(e.reversedBy.id)} className="badge bg-amber-50 text-amber-700 hover:underline">Reversed by {e.reversedBy.entryNo}</button>
                )}
              </div>
              <p className="text-sm text-gray-800 font-medium">{e.memo || <span className="text-gray-400">No memo</span>}</p>
              <p className="text-xs text-gray-400">
                {fmtDate(e.date)}{e.reference && <> · Ref <span className="text-gray-600">{e.reference}</span></>}
              </p>
              {e.status === 'VOID' && (
                <p className="text-xs text-gray-500">Voided {e.voidedAt ? fmtDate(e.voidedAt) : ''}{e.voidReason ? ` — ${e.voidReason}` : ''}</p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {e.source && (
                e.source.href.startsWith('/admin/finance/journal?entry=') && e.sourceId
                  ? <button onClick={() => onOpen(e.sourceId)} className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 border border-gray-200 bg-white px-3 py-2 rounded-xl hover:bg-gray-50">
                      <ExternalLink size={13} /> {e.source.label}
                    </button>
                  : <Link href={e.source.href} className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 border border-gray-200 bg-white px-3 py-2 rounded-xl hover:bg-gray-50">
                      <ExternalLink size={13} /> {e.source.label}
                    </Link>
              )}
              {canReverse && (
                <button data-tour="journal-entry-reverse" onClick={() => setMode(mode === 'reverse' ? null : 'reverse')}
                  className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 border border-amber-200 bg-amber-50 px-3 py-2 rounded-xl hover:bg-amber-100">
                  <Undo2 size={13} /> Reverse
                </button>
              )}
              {canVoid && (
                <button data-tour="journal-entry-void" onClick={() => setMode(mode === 'void' ? null : 'void')}
                  className="flex items-center gap-1.5 text-xs font-semibold text-red-600 border border-red-200 bg-red-50 px-3 py-2 rounded-xl hover:bg-red-100">
                  <Ban size={13} /> Void
                </button>
              )}
            </div>
          </div>

          {mode === 'void' && (
            <div className="rounded-xl border border-red-100 bg-red-50/60 p-4 space-y-3">
              <p className="text-sm text-red-700">Voiding removes this entry from all balances and reports. It stays visible in the journal as void.</p>
              <input className="input" placeholder="Reason (optional)" value={reason} onChange={(ev) => setReason(ev.target.value)} />
              <div className="flex justify-end gap-2">
                <button onClick={() => setMode(null)} className="text-sm font-semibold text-gray-500 px-4 py-2 rounded-xl hover:bg-white">Cancel</button>
                <button onClick={() => voidM.mutate()} disabled={voidM.isPending}
                  className="text-sm font-semibold text-white bg-red-600 px-4 py-2 rounded-xl hover:bg-red-700 disabled:opacity-50">
                  {voidM.isPending ? <span className="inline-flex items-center gap-2"><Spinner size={14} onDark /> Voiding…</span> : 'Void entry'}
                </button>
              </div>
            </div>
          )}
          {mode === 'reverse' && (
            <div className="rounded-xl border border-amber-100 bg-amber-50/60 p-4 space-y-3">
              <p className="text-sm text-amber-800">Posts a mirror-image entry (debits and credits swapped) on the date you choose. The original stays posted.</p>
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label className="label">Reversal date</label>
                  <input type="date" className="input" value={revDate} onChange={(ev) => setRevDate(ev.target.value)} />
                </div>
                <div className="flex-1" />
                <button onClick={() => setMode(null)} className="text-sm font-semibold text-gray-500 px-4 py-2 rounded-xl hover:bg-white">Cancel</button>
                <button onClick={() => reverseM.mutate()} disabled={reverseM.isPending || !revDate} className="btn-primary text-sm py-2 px-4">
                  {reverseM.isPending ? <span className="inline-flex items-center gap-2"><Spinner size={14} onDark /> Posting…</span> : 'Post reversal'}
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-gray-100">
            <table className="w-full">
              <thead className="bg-gray-50/60">
                <tr className="text-left">
                  <th className={th}>Account</th>
                  <th className={th}>Description</th>
                  <th className={`${th} text-right`}>Debit</th>
                  <th className={`${th} text-right`}>Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {e.lines.map((l: any) => (
                  <tr key={l.id}>
                    <td className={td}>
                      {l.account ? <AccountLink id={l.account.id} code={l.account.code} name={l.account.name} /> : '—'}
                    </td>
                    <td className={`${td} text-gray-600`}>
                      {l.description || '—'}
                      {(l.clientName || l.employeeName || l.vendor) && (
                        <div className="text-[11px] text-gray-400">{[l.clientName, l.employeeName, l.vendor].filter(Boolean).join(' · ')}</div>
                      )}
                    </td>
                    <td className={`${td} ${num}`}>{money(l.debit, { blankZero: true })}</td>
                    <td className={`${td} ${num}`}>{money(l.credit, { blankZero: true })}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-gray-200 bg-gray-50/60 font-bold">
                  <td className={td} colSpan={2}>Total (AED)</td>
                  <td className={`${td} ${num}`}>{money(totals.debit)}</td>
                  <td className={`${td} ${num}`}>{money(totals.credit)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          {e.history?.length > 1 && (
            <div>
              <p className="flex items-center gap-1.5 text-xs font-bold text-gray-500 uppercase tracking-wide mb-2"><History size={13} /> Versions of this document&apos;s posting</p>
              <div className="rounded-xl border border-gray-100 divide-y divide-gray-50">
                {e.history.map((h: any) => (
                  <button key={h.id} onClick={() => h.id !== e.id && onOpen(h.id)}
                    className={`w-full flex flex-wrap items-center gap-3 px-4 py-2 text-left text-sm ${h.id === e.id ? 'bg-amber-50/50' : 'hover:bg-gray-50'}`}>
                    <span className={`font-mono text-xs font-semibold ${h.status === 'VOID' ? 'line-through text-gray-400' : 'text-primary-400'}`}>{h.entryNo}</span>
                    <span className="text-xs text-gray-500">{fmtDate(h.date)}</span>
                    {h.status === 'VOID' ? <span className="badge bg-gray-100 text-gray-500">Void</span> : <span className="badge bg-emerald-50 text-emerald-700">Posted</span>}
                    {h.voidReason && <span className="text-xs text-gray-400 truncate">{h.voidReason}</span>}
                    <span className="ml-auto tabular-nums text-sm">{money(h.totalAmount)}</span>
                    {h.id === e.id && <span className="text-[10px] font-bold text-amber-700 uppercase">Viewing</span>}
                  </button>
                ))}
              </div>
            </div>
          )}

          <p className="text-[11px] text-gray-400">Created {e.createdAt ? new Date(e.createdAt).toLocaleString('en-GB') : '—'}</p>
        </div>
      )}
    </Modal>
  );
}
