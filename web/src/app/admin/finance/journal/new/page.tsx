'use client';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import { PageSkeleton, Spinner } from '@/components/ui/Loaders';
import toast from 'react-hot-toast';
import { ArrowLeft, Plus, Trash2, CheckCircle2, AlertTriangle, Lock, ChevronDown } from 'lucide-react';
import { PageHeader, Card, Loading, money, todayIso, th, TYPE_LABELS, TYPE_ORDER } from '../../_components/ui';

type Line = { key: number; accountId: string; description: string; debit: string; credit: string };
type Acc = { id: string; code: string; name: string; type: string; isActive: boolean };

let seq = 0;
const blank = (): Line => ({ key: ++seq, accountId: '', description: '', debit: '', credit: '' });
const n = (v: string) => { const x = parseFloat(v); return Number.isFinite(x) ? Math.round(x * 100) / 100 : 0; };

export default function Page() {
  return <Suspense fallback={<PageSkeleton variant="form" />}><NewJournalEntry /></Suspense>;
}

function NewJournalEntry() {
  const router = useRouter();
  const qc = useQueryClient();
  const [date, setDate] = useState(todayIso());
  const [memo, setMemo] = useState('');
  const [reference, setReference] = useState('');
  const [lines, setLines] = useState<Line[]>(() => [blank(), blank()]);
  const [lockError, setLockError] = useState<string | null>(null);

  const { data: accounts, isLoading } = useQuery<Acc[]>({
    queryKey: ['ledger-accounts', 'all'],
    queryFn: () => api.get('/accounting/accounts').then((r) => r.data),
  });
  const active = useMemo(() => (accounts || []).filter((a) => a.isActive)
    .sort((x, y) => x.code.localeCompare(y.code, undefined, { numeric: true })), [accounts]);

  const update = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const totalDebit = Math.round(lines.reduce((s, l) => s + n(l.debit), 0) * 100) / 100;
  const totalCredit = Math.round(lines.reduce((s, l) => s + n(l.credit), 0) * 100) / 100;
  const diff = Math.round((totalDebit - totalCredit) * 100) / 100;
  const nonZero = lines.filter((l) => n(l.debit) > 0 || n(l.credit) > 0);
  const missingAccount = nonZero.some((l) => !l.accountId);
  const balanced = Math.abs(diff) < 0.005 && totalDebit > 0;
  const canSubmit = balanced && nonZero.length >= 2 && !missingAccount && !!date;

  const save = useMutation({
    mutationFn: () => api.post('/accounting/journal', {
      date, memo: memo.trim() || null, reference: reference.trim() || null,
      lines: nonZero.map((l) => ({ accountId: l.accountId, debit: n(l.debit), credit: n(l.credit), description: l.description.trim() || null })),
    }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['journal'] });
      qc.invalidateQueries({ queryKey: ['ledger-accounts'] });
      toast.success(`Journal entry ${r.data?.entryNo || ''} posted`);
      router.push(`/admin/finance/journal?entry=${r.data.id}`);
    },
    onError: (e: any) => {
      const msg = e?.response?.data?.error || 'Failed to post the entry';
      if (e?.response?.status === 409) setLockError(msg);
      toast.error(msg);
    },
  });

  return (
    <div className="space-y-4 max-w-6xl">
      <PageHeader
        title="New journal entry"
        subtitle="A manual double-entry posting. Debits must equal credits."
        actions={<Link href="/admin/finance/journal" className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 border border-gray-200 bg-white px-3 py-2 rounded-xl hover:bg-gray-50"><ArrowLeft size={13} /> Back to journal</Link>}
      />

      {lockError && (
        <div className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <Lock size={16} className="shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">This period is locked</p>
            <p className="text-amber-800">{lockError}</p>
            <p className="text-xs text-amber-700 mt-1">Choose a later date, or ask a finance approver to move the lock date in <Link href="/admin/finance/settings" className="underline">Accounting settings</Link>.</p>
          </div>
        </div>
      )}

      <Card>
        <div data-tour="journal-new-header" className="grid sm:grid-cols-[180px_1fr_220px] gap-4 p-5">
          <div>
            <label className="label">Date *</label>
            <input type="date" className="input" value={date} onChange={(e) => { setDate(e.target.value); setLockError(null); }} required />
          </div>
          <div>
            <label className="label">Memo</label>
            <input className="input" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="What is this entry for?" />
          </div>
          <div>
            <label className="label">Reference</label>
            <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. ADJ-2026-01" />
          </div>
        </div>
      </Card>

      <Card title="Lines">
        {isLoading ? <Loading /> : (
          <div data-tour="journal-new-lines" className="overflow-x-auto">
            <table className="w-full min-w-[760px]">
              <thead>
                <tr className="text-left border-b border-gray-50">
                  <th className={`${th} w-[34%]`}>Account</th>
                  <th className={th}>Description</th>
                  <th className={`${th} text-right w-36`}>Debit</th>
                  <th className={`${th} text-right w-36`}>Credit</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.key} className="align-top">
                    <td className="px-3 py-2">
                      <AccountPicker accounts={active} value={l.accountId} onChange={(id) => update(l.key, { accountId: id })} />
                    </td>
                    <td className="px-3 py-2">
                      <input className="input" value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} placeholder="Line description" />
                    </td>
                    <td className="px-3 py-2">
                      <input className="input text-right tabular-nums" inputMode="decimal" value={l.debit} placeholder="0.00"
                        onChange={(e) => update(l.key, { debit: e.target.value.replace(/[^\d.]/g, ''), ...(e.target.value ? { credit: '' } : {}) })} />
                    </td>
                    <td className="px-3 py-2">
                      <input className="input text-right tabular-nums" inputMode="decimal" value={l.credit} placeholder="0.00"
                        onChange={(e) => update(l.key, { credit: e.target.value.replace(/[^\d.]/g, ''), ...(e.target.value ? { debit: '' } : {}) })} />
                    </td>
                    <td className="px-2 py-2 text-center">
                      <button type="button" disabled={lines.length <= 2} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                        className="p-2 rounded-lg text-gray-300 hover:text-red-500 hover:bg-red-50 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-300" title="Remove line">
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-gray-100">
                  <td className="px-3 py-3" colSpan={2}>
                    <button data-tour="journal-new-add-line" type="button" onClick={() => setLines((ls) => [...ls, blank()])}
                      className="flex items-center gap-1.5 text-xs font-semibold text-primary-400 hover:text-amber-600">
                      <Plus size={14} /> Add line
                    </button>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums font-bold text-gray-900">{money(totalDebit)}</td>
                  <td className="px-3 py-3 text-right tabular-nums font-bold text-gray-900">{money(totalCredit)}</td>
                  <td />
                </tr>
                <tr>
                  <td className="px-3 pb-4" colSpan={2}>
                    {balanced ? (
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-600"><CheckCircle2 size={16} /> Balanced</span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-red-500"><AlertTriangle size={16} /> Out of balance</span>
                    )}
                  </td>
                  <td className="px-3 pb-4 text-right text-xs text-gray-400" >Difference</td>
                  <td className={`px-3 pb-4 text-right tabular-nums font-bold ${Math.abs(diff) < 0.005 ? 'text-emerald-600' : 'text-red-500'}`}>{money(Math.abs(diff))}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {!canSubmit && (
          <p className="text-xs text-gray-400">
            {missingAccount ? 'Choose an account for every line with an amount.' : nonZero.length < 2 ? 'Enter at least two lines with amounts.' : !balanced ? 'Debits must equal credits.' : ''}
          </p>
        )}
        <Link href="/admin/finance/journal" className="text-sm font-semibold text-gray-500 px-4 py-2 rounded-xl hover:bg-gray-100">Cancel</Link>
        <button data-tour="journal-new-post" onClick={() => save.mutate()} disabled={!canSubmit || save.isPending} className="btn-primary text-sm py-2 px-5 disabled:opacity-50">
          {save.isPending ? <><Spinner size={14} onDark /> Posting…</> : 'Post entry'}
        </button>
      </div>
    </div>
  );
}

/** Searchable account select grouped by type. */
function AccountPicker({ accounts, value, onChange }: { accounts: Acc[]; value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const selected = accounts.find((a) => a.id === value);

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);

  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = s ? accounts.filter((a) => `${a.code} ${a.name}`.toLowerCase().includes(s)) : accounts;
    return TYPE_ORDER.map((t) => ({ type: t, list: list.filter((a) => a.type === t) })).filter((g) => g.list.length);
  }, [accounts, q]);

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => { setOpen(!open); setQ(''); }}
        className="input flex items-center justify-between gap-2 text-left">
        <span className={`truncate ${selected ? 'text-gray-900' : 'text-gray-400'}`}>
          {selected ? <><span className="font-mono text-xs text-gray-400 mr-1.5">{selected.code}</span>{selected.name}</> : 'Select account…'}
        </span>
        <ChevronDown size={14} className="text-gray-400 shrink-0" />
      </button>
      {open && (
        <div className="absolute z-30 mt-1 w-full min-w-[300px] bg-white border border-gray-100 rounded-xl shadow-lg">
          <div className="p-2 border-b border-gray-50">
            <input autoFocus className="input" placeholder="Search code or name…" value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); const first = groups[0]?.list[0]; if (first) { onChange(first.id); setOpen(false); } }
                if (e.key === 'Escape') setOpen(false);
              }} />
          </div>
          <div className="max-h-72 overflow-y-auto py-1">
            {!groups.length && <p className="px-3 py-3 text-xs text-gray-400">No accounts match.</p>}
            {groups.map((g) => (
              <div key={g.type}>
                <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-gray-400">{TYPE_LABELS[g.type]}</p>
                {g.list.map((a) => (
                  <button type="button" key={a.id} onClick={() => { onChange(a.id); setOpen(false); }}
                    className={`w-full text-left px-3 py-1.5 text-sm hover:bg-amber-50 ${a.id === value ? 'bg-amber-50/70 font-semibold' : ''}`}>
                    <span className="font-mono text-xs text-gray-400 mr-2">{a.code}</span>{a.name}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
