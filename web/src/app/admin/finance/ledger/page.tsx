'use client';
import { Suspense, useMemo } from 'react';
import Link from 'next/link';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { LoadingOverlay } from '@/components/ui/Loaders';
import { useRouter, useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import { ScrollText } from 'lucide-react';
import {
  PageHeader, DateRangeBar, Card, Stat, Loading, Empty, ErrorBox, ReportExport, PrintButton, money, aed, fmtDate,
  th, td, num, SOURCE_LABELS, TYPE_LABELS, TYPE_ORDER, presetRange, Range,
} from '../_components/ui';

const EXPORT_COLUMNS = [
  { key: 'date', label: 'Date', exportValue: (r: any) => (r.date ? String(r.date).slice(0, 10) : '') },
  { key: 'entryNo', label: 'Entry' },
  { key: 'sourceType', label: 'Source', exportValue: (r: any) => (r.sourceType ? SOURCE_LABELS[r.sourceType] || r.sourceType : '') },
  { key: 'memo', label: 'Memo' },
  { key: 'description', label: 'Description' },
  { key: 'party', label: 'Client / vendor', exportValue: (r: any) => r.clientName || r.vendor || '' },
  { key: 'reference', label: 'Reference' },
  { key: 'debit', label: 'Debit' },
  { key: 'credit', label: 'Credit' },
  { key: 'balance', label: 'Balance' },
];

export default function Page() {
  return <Suspense fallback={<Loading variant="report" />}><GeneralLedger /></Suspense>;
}

function GeneralLedger() {
  const router = useRouter();
  const sp = useSearchParams();
  const def = presetRange('this-year');
  const range: Range = { from: sp.get('from') || def.from, to: sp.get('to') || def.to };
  const accountId = sp.get('accountId') || '';

  const setParams = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) p.set(k, v); else p.delete(k); }
    router.replace(`?${p}`, { scroll: false });
  };

  const { data: accounts, isLoading: accountsLoading } = useQuery<any[]>({
    queryKey: ['ledger-accounts', 'all'],
    queryFn: () => api.get('/accounting/accounts').then((r) => r.data),
  });
  const grouped = useMemo(() => TYPE_ORDER.map((t) => ({
    type: t, list: (accounts || []).filter((a) => a.type === t).sort((x, y) => x.code.localeCompare(y.code, undefined, { numeric: true })),
  })), [accounts]);

  const { data, isLoading, error, isPlaceholderData } = useQuery<any>({
    queryKey: ['general-ledger', accountId, range.from, range.to],
    placeholderData: keepPreviousData,
    queryFn: () => api.get('/accounting/ledger', { params: { accountId, from: range.from, to: range.to } }).then((r) => r.data),
    enabled: !!accountId,
  });

  const acc = data?.account;
  const exportRows = useMemo(() => {
    if (!data) return [];
    return [
      { date: data.from, memo: 'Opening balance', balance: data.opening },
      ...data.rows,
      { memo: 'Totals / closing balance', debit: data.totalDebit, credit: data.totalCredit, balance: data.closing },
    ];
  }, [data]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="General ledger"
        subtitle={acc ? <>{acc.code} · {acc.name} — {TYPE_LABELS[acc.type] || acc.type}{acc.parent && <> · under {acc.parent.code} {acc.parent.name}</>}</> : 'Every posting to one account, with a running balance.'}
        actions={acc && <>
          <ReportExport columns={EXPORT_COLUMNS} rows={exportRows} filename={`Ledger ${acc.code} ${acc.name}`} title={`General ledger — ${acc.code} ${acc.name} (${range.from} to ${range.to})`} />
          <PrintButton />
        </>}
      />

      <DateRangeBar value={range} onChange={(r) => setParams({ from: r.from, to: r.to })}>
        <div>
          <label className="block text-[11px] font-semibold text-gray-400 mb-1">Account</label>
          <select data-tour="ledger-account-select" value={accountId} onChange={(e) => setParams({ accountId: e.target.value })}
            className="text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none min-w-[260px] max-w-[340px]">
            <option value="">{accountsLoading ? 'Loading accounts…' : 'Choose an account…'}</option>
            {grouped.map((g) => g.list.length ? (
              <optgroup key={g.type} label={TYPE_LABELS[g.type]}>
                {g.list.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}{a.isActive ? '' : ' (inactive)'}</option>)}
              </optgroup>
            ) : null)}
          </select>
        </div>
      </DateRangeBar>

      {!accountId ? (
        <Card>
          <Empty>
            <ScrollText className="mx-auto mb-2 text-gray-200" size={32} />
            Choose an account to see its postings. You can also open any account from the{' '}
            <Link href="/admin/finance/chart-of-accounts" className="text-primary-400 font-semibold hover:underline">chart of accounts</Link>.
          </Empty>
        </Card>
      ) : isLoading ? <Loading variant="report" /> : error ? <ErrorBox error={error} /> : data && (
        <LoadingOverlay show={isPlaceholderData}><div className="space-y-4">
          <div data-tour="ledger-stats" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label="Opening balance" value={aed(data.opening)} sub={`as of ${fmtDate(data.from)}`} />
            <Stat label="Debits" value={aed(data.totalDebit)} />
            <Stat label="Credits" value={aed(data.totalCredit)} />
            <Stat label="Closing balance" value={aed(data.closing)} tone={data.closing < -0.004 ? 'bad' : 'gold'} sub={`as of ${fmtDate(data.to)}`} />
          </div>

          <Card>
            <div data-tour="ledger-table" className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="text-left border-b border-gray-100">
                    <th className={th}>Date</th>
                    <th className={th}>Entry</th>
                    <th className={th}>Details</th>
                    <th className={th}>Reference</th>
                    <th className={`${th} text-right`}>Debit</th>
                    <th className={`${th} text-right`}>Credit</th>
                    <th className={`${th} text-right`}>Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  <tr className="bg-gray-50/60">
                    <td className={`${td} whitespace-nowrap text-gray-500`}>{fmtDate(data.from)}</td>
                    <td className={td} colSpan={5}><span className="font-semibold text-gray-700">Opening balance</span></td>
                    <td className={`${td} ${num} font-semibold`}>{money(data.opening)}</td>
                  </tr>
                  {data.rows.map((r: any) => (
                    <tr key={r.id} className="hover:bg-gray-50/60">
                      <td className={`${td} whitespace-nowrap text-gray-600`}>{fmtDate(r.date)}</td>
                      <td className={`${td} whitespace-nowrap`}>
                        <Link href={`/admin/finance/journal?entry=${r.entryId}`} className="font-mono text-xs font-semibold text-primary-400 hover:underline">{r.entryNo}</Link>
                        <div className="text-[10px] text-gray-400">{SOURCE_LABELS[r.sourceType] || r.sourceType}</div>
                      </td>
                      <td className={`${td} text-gray-700 max-w-md`}>
                        <div className="truncate" title={r.description || r.memo || ''}>{r.description || r.memo || '—'}</div>
                        {(r.clientName || r.vendor || (r.description && r.memo && r.memo !== r.description)) && (
                          <div className="text-[11px] text-gray-400 truncate">
                            {[r.clientName || r.vendor, r.description && r.memo !== r.description ? r.memo : null].filter(Boolean).join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className={`${td} text-gray-500`}>{r.reference || ''}</td>
                      <td className={`${td} ${num}`}>{money(r.debit, { blankZero: true })}</td>
                      <td className={`${td} ${num}`}>{money(r.credit, { blankZero: true })}</td>
                      <td className={`${td} ${num} font-medium ${r.balance < -0.004 ? 'text-red-500' : 'text-gray-900'}`}>{money(r.balance)}</td>
                    </tr>
                  ))}
                  {!data.rows.length && (
                    <tr><td colSpan={7} className="text-center py-8 text-sm text-gray-400">No postings in this period.</td></tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-gray-200 bg-gray-50/60 font-bold">
                    <td className={td} colSpan={4}>Totals &amp; closing balance (AED)</td>
                    <td className={`${td} ${num}`}>{money(data.totalDebit)}</td>
                    <td className={`${td} ${num}`}>{money(data.totalCredit)}</td>
                    <td className={`${td} ${num} text-amber-700`}>{money(data.closing)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </Card>
        </div></LoadingOverlay>
      )}
    </div>
  );
}
