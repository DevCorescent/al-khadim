'use client';
import { Suspense, useMemo } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { LoadingOverlay } from '@/components/ui/Loaders';
import { useRouter, useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  PageHeader, AsOfBar, Card, Loading, Empty, ErrorBox, ReportExport, PrintButton, money, fmtDate, todayIso,
  th, td, num, AccountLink, TYPE_LABELS, TYPE_ORDER,
} from '../_components/ui';

type Row = { id: string; code: string; name: string; type: string; debit: number; credit: number; totalDebit: number; totalCredit: number };

const EXPORT_COLUMNS = [
  { key: 'code', label: 'Code' },
  { key: 'name', label: 'Account' },
  { key: 'type', label: 'Type', exportValue: (r: any) => (r.type ? TYPE_LABELS[r.type] || r.type : '') },
  { key: 'totalDebit', label: 'Total debits' },
  { key: 'totalCredit', label: 'Total credits' },
  { key: 'debit', label: 'Debit balance' },
  { key: 'credit', label: 'Credit balance' },
];

export default function Page() {
  return <Suspense fallback={<Loading variant="report" />}><TrialBalance /></Suspense>;
}

function TrialBalance() {
  const router = useRouter();
  const sp = useSearchParams();
  const asOf = sp.get('asOf') || todayIso();
  const setAsOf = (v: string) => {
    const p = new URLSearchParams(sp.toString());
    if (v) p.set('asOf', v); else p.delete('asOf');
    router.replace(`?${p}`, { scroll: false });
  };

  const { data, isLoading, error, isPlaceholderData } = useQuery<{ asOf: string; rows: Row[]; totalDebit: number; totalCredit: number; balanced: boolean }>({
    queryKey: ['trial-balance', asOf],
    placeholderData: keepPreviousData,
    queryFn: () => api.get('/accounting/trial-balance', { params: { asOf } }).then((r) => r.data),
  });

  const sections = useMemo(() => TYPE_ORDER.map((t) => {
    const rows = (data?.rows || []).filter((r) => r.type === t).sort((x, y) => x.code.localeCompare(y.code, undefined, { numeric: true }));
    return { type: t, rows, debit: rows.reduce((s, r) => s + r.debit, 0), credit: rows.reduce((s, r) => s + r.credit, 0) };
  }).filter((s) => s.rows.length), [data]);

  const exportRows = useMemo(() => data ? [
    ...sections.flatMap((s) => s.rows),
    { name: 'TOTAL', debit: data.totalDebit, credit: data.totalCredit },
  ] : [], [data, sections]);

  const diff = data ? Math.round((data.totalDebit - data.totalCredit) * 100) / 100 : 0;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Trial balance"
        subtitle={`Closing debit and credit balance of every account as of ${fmtDate(asOf)} (AED).`}
        actions={<>
          <ReportExport columns={EXPORT_COLUMNS} rows={exportRows} filename="Trial balance" title={`Trial balance as of ${asOf}`} />
          <PrintButton />
        </>}
      />
      <AsOfBar value={asOf} onChange={setAsOf} />

      {isLoading ? <Loading variant="report" /> : error ? <ErrorBox error={error} /> : data && (
        <LoadingOverlay show={isPlaceholderData}><div className="space-y-4">
          <div data-tour="tb-status" className={`flex flex-wrap items-center gap-4 rounded-2xl border px-5 py-4 ${data.balanced ? 'border-emerald-100 bg-emerald-50' : 'border-red-100 bg-red-50'}`}>
            {data.balanced
              ? <CheckCircle2 size={30} className="text-emerald-600 shrink-0" />
              : <AlertTriangle size={30} className="text-red-500 shrink-0" />}
            <div className="flex-1 min-w-[200px]">
              <p className={`text-lg font-black ${data.balanced ? 'text-emerald-700' : 'text-red-600'}`}>{data.balanced ? 'Balanced' : 'Not balanced'}</p>
              <p className={`text-xs ${data.balanced ? 'text-emerald-700/70' : 'text-red-600/80'}`}>
                {data.balanced ? 'Total debits equal total credits.' : `Debits and credits differ by AED ${money(Math.abs(diff))}. Run a ledger rebuild from Accounting settings or review recent manual entries.`}
              </p>
            </div>
            <div className="flex gap-6 text-right">
              <div><p className="text-[11px] font-semibold uppercase text-gray-400">Debits</p><p className="font-black tabular-nums text-gray-900">{money(data.totalDebit)}</p></div>
              <div><p className="text-[11px] font-semibold uppercase text-gray-400">Credits</p><p className="font-black tabular-nums text-gray-900">{money(data.totalCredit)}</p></div>
            </div>
          </div>

          <Card>
            {!sections.length ? <Empty>No postings up to this date.</Empty> : (
              <div data-tour="tb-table" className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="text-left border-b border-gray-100">
                      <th className={th}>Account</th>
                      <th className={`${th} text-right hidden md:table-cell`}>Total debits</th>
                      <th className={`${th} text-right hidden md:table-cell`}>Total credits</th>
                      <th className={`${th} text-right`}>Debit</th>
                      <th className={`${th} text-right`}>Credit</th>
                    </tr>
                  </thead>
                  {sections.map((s) => (
                    <tbody key={s.type} className="divide-y divide-gray-50">
                      <tr className="bg-gray-50/70">
                        <td colSpan={5} className="px-4 py-2 text-xs font-bold uppercase tracking-wide text-primary-400">{TYPE_LABELS[s.type]}</td>
                      </tr>
                      {s.rows.map((r) => (
                        <tr key={r.id} className="hover:bg-gray-50/60">
                          <td className={`${td} text-gray-700`}><AccountLink id={r.id} code={r.code} name={r.name} from={`${asOf.slice(0, 4)}-01-01`} to={asOf} /></td>
                          <td className={`${td} ${num} text-gray-400 hidden md:table-cell`}>{money(r.totalDebit, { blankZero: true })}</td>
                          <td className={`${td} ${num} text-gray-400 hidden md:table-cell`}>{money(r.totalCredit, { blankZero: true })}</td>
                          <td className={`${td} ${num}`}>{money(r.debit, { blankZero: true })}</td>
                          <td className={`${td} ${num}`}>{money(r.credit, { blankZero: true })}</td>
                        </tr>
                      ))}
                      <tr className="border-t border-gray-100">
                        <td className={`${td} text-xs font-semibold text-gray-500`}>Total {TYPE_LABELS[s.type].toLowerCase()}</td>
                        <td className="hidden md:table-cell" /><td className="hidden md:table-cell" />
                        <td className={`${td} ${num} font-semibold`}>{money(s.debit, { blankZero: true })}</td>
                        <td className={`${td} ${num} font-semibold`}>{money(s.credit, { blankZero: true })}</td>
                      </tr>
                    </tbody>
                  ))}
                  <tfoot>
                    <tr className="border-t-2 border-gray-300 font-black">
                      <td className={`${td} text-gray-900`}>Total (AED)</td>
                      <td className="hidden md:table-cell" /><td className="hidden md:table-cell" />
                      <td className={`${td} ${num} ${data.balanced ? 'text-gray-900' : 'text-red-600'}`}>{money(data.totalDebit)}</td>
                      <td className={`${td} ${num} ${data.balanced ? 'text-gray-900' : 'text-red-600'}`}>{money(data.totalCredit)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </Card>
        </div></LoadingOverlay>
      )}
    </div>
  );
}
