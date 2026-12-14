'use client';
import { Suspense, useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { Skeleton, Spinner } from '@/components/ui/Loaders';
import Modal from '@/components/admin/Modal';
import toast from 'react-hot-toast';
import { Lock, CalendarRange, Coins, TrendingUp, AlertTriangle, RefreshCw, CheckCircle2, Save } from 'lucide-react';
import {
  PageHeader, Card, Loading, ErrorBox, money, fmtDate, th, td, num, SOURCE_LABELS,
} from '../_components/ui';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

type Settings = { lockDate: string | null; fiscalYearStartMonth: number; baseCurrency: string; defaultRevenueAccountId: string | null };

export default function Page() {
  return <Suspense fallback={<Loading />}><AccountingSettings /></Suspense>;
}

function AccountingSettings() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery<Settings>({
    queryKey: ['accounting-settings'],
    queryFn: () => api.get('/accounting/settings').then((r) => r.data),
  });
  const { data: accounts } = useQuery<any[]>({
    queryKey: ['ledger-accounts', 'all'],
    queryFn: () => api.get('/accounting/accounts').then((r) => r.data),
  });
  const income = (accounts || []).filter((a) => a.type === 'INCOME' && (a.isActive || a.id === data?.defaultRevenueAccountId))
    .sort((x, y) => x.code.localeCompare(y.code, undefined, { numeric: true }));

  const [form, setForm] = useState({ lockDate: '', fiscalYearStartMonth: 1, defaultRevenueAccountId: '' });
  useEffect(() => {
    if (data) setForm({ lockDate: data.lockDate || '', fiscalYearStartMonth: data.fiscalYearStartMonth || 1, defaultRevenueAccountId: data.defaultRevenueAccountId || '' });
  }, [data]);

  const lockChanged = !!data && (form.lockDate || '') !== (data.lockDate || '');
  const dirty = !!data && (lockChanged || form.fiscalYearStartMonth !== data.fiscalYearStartMonth || (form.defaultRevenueAccountId || '') !== (data.defaultRevenueAccountId || ''));

  const save = useMutation({
    mutationFn: () => {
      // Only send the lock date when it changed: moving it needs the finance "approve" permission.
      const body: any = { fiscalYearStartMonth: form.fiscalYearStartMonth, defaultRevenueAccountId: form.defaultRevenueAccountId || null };
      if (lockChanged) body.lockDate = form.lockDate || null;
      return api.put('/accounting/settings', body);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['accounting-settings'] }); toast.success('Accounting settings saved'); },
    onError: (e: any) => toast.error(e?.response?.data?.error || 'Failed to save settings'),
  });

  return (
    <div className="space-y-5 max-w-4xl">
      <PageHeader title="Accounting settings" subtitle="Period close, financial year and posting defaults." />

      {isLoading ? (
        <div role="status" aria-label="Loading settings" className="space-y-4">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-36 rounded-2xl" />)}
        </div>
      ) : error ? <ErrorBox error={error} /> : data && (
        <form data-tour="finance-settings-form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-4">
          <Card title={<span className="flex items-center gap-2"><Lock size={15} className="text-amber-600" /> Lock date</span>}>
            <div className="p-5 grid md:grid-cols-[220px_1fr] gap-5">
              <div>
                <label className="label">Books locked up to</label>
                <input data-tour="finance-settings-lock-date" type="date" className="input" value={form.lockDate} onChange={(e) => setForm({ ...form, lockDate: e.target.value })} />
                {form.lockDate && (
                  <button type="button" onClick={() => setForm({ ...form, lockDate: '' })} className="text-[11px] font-semibold text-gray-400 hover:text-red-500 mt-1.5">Remove lock</button>
                )}
              </div>
              <div className="text-sm text-gray-600 space-y-2">
                <p>
                  {data.lockDate
                    ? <>The books are currently closed up to and including <span className="font-semibold text-gray-900">{fmtDate(data.lockDate)}</span>.</>
                    : <>No lock date is set — every period is open.</>}
                </p>
                <p className="text-xs text-gray-500 leading-relaxed">
                  Journal entries dated <strong>on or before</strong> the lock date can&apos;t be created, changed or voided — including the automatic
                  postings from invoices, payments, credit notes, expenses and payroll. Set it after you close a month or file a VAT return so
                  reported figures can&apos;t change.
                </p>
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-2.5 py-1.5 inline-block">
                  Changing the lock date requires the finance <strong>approve</strong> permission.
                </p>
              </div>
            </div>
          </Card>

          <div className="grid md:grid-cols-2 gap-4">
            <Card title={<span className="flex items-center gap-2"><CalendarRange size={15} className="text-primary-400" /> Financial year</span>}>
              <div className="p-5">
                <label className="label">Financial year starts in</label>
                <select className="input" value={form.fiscalYearStartMonth} onChange={(e) => setForm({ ...form, fiscalYearStartMonth: Number(e.target.value) })}>
                  {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                </select>
                <p className="text-[11px] text-gray-400 mt-1.5">Used for &ldquo;this financial year&rdquo; report ranges and year-end figures.</p>
              </div>
            </Card>
            <Card title={<span className="flex items-center gap-2"><Coins size={15} className="text-primary-400" /> Base currency</span>}>
              <div className="p-5">
                <label className="label">Currency</label>
                <div className="input bg-gray-50 text-gray-600 font-semibold">{data.baseCurrency || 'AED'} — UAE Dirham</div>
                <p className="text-[11px] text-gray-400 mt-1.5">All ledger amounts and reports are in the base currency. It can&apos;t be changed here.</p>
              </div>
            </Card>
          </div>

          <Card title={<span className="flex items-center gap-2"><TrendingUp size={15} className="text-primary-400" /> Revenue posting</span>}>
            <div className="p-5">
              <label className="label">Default revenue account</label>
              <select className="input max-w-md" value={form.defaultRevenueAccountId} onChange={(e) => setForm({ ...form, defaultRevenueAccountId: e.target.value })}>
                <option value="">System default (Sales)</option>
                {income.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
              </select>
              <p className="text-[11px] text-gray-400 mt-1.5">Income account that issued invoices are credited to.</p>
            </div>
          </Card>

          <div className="flex justify-end">
            <button data-tour="finance-settings-save" type="submit" disabled={!dirty || save.isPending} className="btn-primary text-sm py-2 px-5 disabled:opacity-50">
              {save.isPending ? <Spinner size={14} onDark /> : <Save size={14} />} {save.isPending ? 'Saving…' : 'Save settings'}
            </button>
          </div>
        </form>
      )}

      <RebuildCard />
    </div>
  );
}

function RebuildCard() {
  const qc = useQueryClient();
  const [ignoreLock, setIgnoreLock] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [result, setResult] = useState<any>(null);

  const rebuild = useMutation({
    mutationFn: () => api.post('/accounting/rebuild', { ignoreLock }, { timeout: 10 * 60 * 1000 }),
    onSuccess: (r) => {
      setResult(r.data);
      setConfirmOpen(false);
      qc.invalidateQueries();
      toast.success('Ledger rebuilt');
    },
    onError: (e: any) => { setConfirmOpen(false); toast.error(e?.response?.data?.error || 'Rebuild failed'); },
  });

  return (
    <Card className="border-red-100" title={<span className="flex items-center gap-2 text-red-600"><AlertTriangle size={15} /> Danger zone</span>}>
      <div className="p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl">
            <p className="text-sm font-bold text-gray-900">Rebuild ledger</p>
            <p className="text-xs text-gray-500 mt-1 leading-relaxed">
              Re-creates the chart of accounts and re-posts every invoice, payment, credit note, expense, payroll run and bank
              transaction to the journal from the source documents. Manual journal entries are kept. Use it after a data import or
              if the trial balance doesn&apos;t balance. Super-admins only.
            </p>
            <label className="flex items-center gap-2 text-xs font-semibold text-gray-600 mt-3 cursor-pointer">
              <input type="checkbox" checked={ignoreLock} onChange={(e) => setIgnoreLock(e.target.checked)} />
              Also re-post documents dated on or before the lock date
            </label>
          </div>
          <button data-tour="finance-settings-rebuild" onClick={() => setConfirmOpen(true)} disabled={rebuild.isPending}
            className="flex items-center gap-1.5 text-sm font-semibold text-white bg-red-600 px-4 py-2 rounded-xl hover:bg-red-700 disabled:opacity-50">
            <RefreshCw size={14} className={rebuild.isPending ? 'animate-spin' : ''} /> {rebuild.isPending ? 'Rebuilding…' : 'Rebuild ledger'}
          </button>
        </div>

        {result && <RebuildResult r={result} />}
      </div>

      <Modal isOpen={confirmOpen} onClose={() => !rebuild.isPending && setConfirmOpen(false)} title="Rebuild the ledger?" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            This re-posts every source document to the journal. It can take a few minutes and reports may show changing numbers while it runs.
          </p>
          {ignoreLock && (
            <p className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">
              Lock date will be ignored — closed periods may change.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button onClick={() => setConfirmOpen(false)} disabled={rebuild.isPending} className="text-sm font-semibold text-gray-500 px-4 py-2 rounded-xl hover:bg-gray-100">Cancel</button>
            <button onClick={() => rebuild.mutate()} disabled={rebuild.isPending}
              className="flex items-center gap-1.5 text-sm font-semibold text-white bg-red-600 px-4 py-2 rounded-xl hover:bg-red-700 disabled:opacity-50">
              <RefreshCw size={14} className={rebuild.isPending ? 'animate-spin' : ''} /> {rebuild.isPending ? 'Rebuilding…' : 'Yes, rebuild'}
            </button>
          </div>
        </div>
      </Modal>
    </Card>
  );
}

function RebuildResult({ r }: { r: any }) {
  const tb = r.trialBalance || {};
  const posted = Object.entries(r.postedEntries || {}) as [string, number][];
  const bank = (r.bankReconciliation || []) as any[];
  const errors = (r.errors || []) as any[];
  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50/50 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-gray-900">Rebuild finished in {((r.durationMs || 0) / 1000).toFixed(1)}s</p>
        {tb.balanced
          ? <span className="flex items-center gap-1.5 text-sm font-semibold text-emerald-600"><CheckCircle2 size={15} /> Trial balance balanced</span>
          : <span className="flex items-center gap-1.5 text-sm font-semibold text-red-500"><AlertTriangle size={15} /> Trial balance not balanced</span>}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
        <Mini label="Chart accounts" value={r.chartAccounts} />
        <Mini label="Legacy payments linked" value={r.legacyPaymentsLinked} />
        <Mini label="Payments backfilled" value={r.paymentsBackfilled} />
        {r.voidedOrphans !== undefined && <Mini label="Orphan entries voided" value={r.voidedOrphans} />}
        <Mini label="TB debits" value={money(tb.totalDebit)} />
        <Mini label="TB credits" value={money(tb.totalCredit)} />
      </div>

      {posted.length > 0 && (
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1.5">Posted entries by source</p>
          <div className="flex flex-wrap gap-2">
            {posted.map(([k, v]) => (
              <span key={k} className="badge bg-white border border-gray-100 text-gray-700">
                {SOURCE_LABELS[k] || k}: <strong className="ml-1">{v}</strong>
                {r.processed?.[k] !== undefined && <span className="text-gray-400 ml-1">/ {r.processed[k]} processed</span>}
              </span>
            ))}
          </div>
        </div>
      )}

      {bank.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-gray-100 bg-white">
          <table className="w-full">
            <thead>
              <tr className="text-left border-b border-gray-50">
                <th className={th}>Bank / cash account</th>
                <th className={`${th} text-right`}>Bank balance</th>
                <th className={`${th} text-right`}>Ledger balance</th>
                <th className={`${th} text-right`}>Difference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {bank.map((b) => {
                const off = Math.abs(b.difference || 0) >= 0.01;
                return (
                  <tr key={b.bankAccountId || b.name}>
                    <td className={td}>{b.name}</td>
                    <td className={`${td} ${num}`}>{money(b.bankBalance)}</td>
                    <td className={`${td} ${num}`}>{money(b.ledgerBalance)}</td>
                    <td className={`${td} ${num} font-semibold ${off ? 'text-red-500' : 'text-emerald-600'}`}>{off ? money(b.difference) : 'Matched'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {errors.length > 0 ? (
        <div className="rounded-xl border border-red-100 bg-red-50 p-3">
          <p className="text-xs font-bold text-red-600 mb-1.5">{errors.length} document{errors.length === 1 ? '' : 's'} could not be posted</p>
          <ul className="space-y-1 max-h-60 overflow-y-auto text-xs text-red-700">
            {errors.map((e, i) => (
              <li key={i}><span className="font-semibold">{SOURCE_LABELS[e.source] || e.source}</span> <span className="font-mono text-red-400">{e.id}</span> — {e.error}</li>
            ))}
          </ul>
        </div>
      ) : <p className="text-xs text-emerald-600 font-semibold">No errors.</p>}
    </div>
  );
}

function Mini({ label, value }: { label: string; value: any }) {
  return (
    <div className="bg-white rounded-xl border border-gray-100 px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">{label}</p>
      <p className="font-bold text-gray-900 tabular-nums">{value ?? '—'}</p>
    </div>
  );
}
