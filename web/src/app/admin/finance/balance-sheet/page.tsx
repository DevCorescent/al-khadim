'use client';
import { useMemo, useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { LoadingOverlay } from '@/components/ui/Loaders';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import api from '@/lib/api';
import {
  PageHeader, AsOfBar, Card, Stat, Loading, ErrorBox, ReportExport, PrintButton,
  money, aed, fmtDate, todayIso, td, num, AccountLink,
} from '../_components/ui';

type Row = { id: string; code: string; name: string; subtype?: string | null; amount: number };
type Group = { rows: Row[]; total: number };

const COMPUTED = new Set(['current-earnings', 'prior-earnings']);

function GroupBlock({ label, group, from, to }: { label: string; group: Group; from?: string; to?: string }) {
  return (
    <div className="mb-4">
      <div className="px-5 pt-3 pb-2 text-[11px] font-bold uppercase tracking-wide text-primary-400">{label}</div>
      <table className="w-full">
        <tbody>
          {group.rows.length === 0 && (
            <tr><td className={`${td} pl-8 text-gray-300 italic`} colSpan={2}>No balances</td></tr>
          )}
          {group.rows.map((r) => (
            <tr key={r.id} className="border-b border-gray-50 hover:bg-gray-50/50">
              <td className={`${td} pl-8 text-gray-700`}>
                {COMPUTED.has(r.id)
                  ? <span className="italic text-gray-600">{r.name}</span>
                  : <AccountLink id={r.id} code={r.code} name={r.name} from={from} to={to} />}
              </td>
              <td className={`${td} ${num} text-gray-800`}>{money(r.amount)}</td>
            </tr>
          ))}
          <tr className="border-b border-gray-200">
            <td className={`${td} font-semibold text-gray-800`}>Total {label.toLowerCase()}</td>
            <td className={`${td} ${num} font-bold text-gray-900`}>{money(group.total)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export default function BalanceSheetPage() {
  const [asOf, setAsOf] = useState(todayIso());
  const { data, isLoading, error, isPlaceholderData } = useQuery({
    queryKey: ['acc-bs', asOf],
    placeholderData: keepPreviousData,
    queryFn: () => api.get('/accounting/balance-sheet', { params: { asOf } }).then((r) => r.data),
    enabled: !!asOf,
  });

  const exportRows = useMemo(() => {
    if (!data) return [];
    const out: any[] = [];
    const add = (section: string, g: Group) => {
      g.rows.forEach((r) => out.push({ section, code: r.code, account: r.name, amount: r.amount }));
      out.push({ section, code: '', account: `Total ${section.toLowerCase()}`, amount: g.total });
    };
    add('Assets', data.assets);
    out.push({ section: '', code: '', account: 'Total assets', amount: data.totalAssets });
    add('Liabilities', data.liabilities);
    add('Equity', data.equity);
    out.push({ section: '', code: '', account: 'Total liabilities & equity', amount: data.totalLiabilitiesAndEquity });
    return out;
  }, [data]);

  const cols = [
    { key: 'section', label: 'Section' },
    { key: 'code', label: 'Code' },
    { key: 'account', label: 'Account' },
    { key: 'amount', label: 'Amount (AED)', exportValue: (r: any) => Number(r.amount).toFixed(2) },
  ];

  const ledgerFrom = data?.fiscalYearStart;

  return (
    <div className="p-5 min-h-screen space-y-5 print:p-0">
      <PageHeader
        title="Balance Sheet"
        subtitle={<>Statement of financial position as of {fmtDate(asOf)} · AED</>}
        actions={<>
          <ReportExport columns={cols} rows={exportRows} filename={`balance-sheet_${asOf}`} title={`Balance Sheet as of ${asOf}`} />
          <PrintButton />
        </>}
      />
      <AsOfBar value={asOf} onChange={setAsOf} />

      {error ? <ErrorBox error={error} /> : isLoading || !data ? <Loading variant="report" /> : (
        <LoadingOverlay show={isPlaceholderData}><div className="space-y-5">
          <div data-tour="bs-stats" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Stat label="Total assets" value={aed(data.totalAssets)} />
            <Stat label="Total liabilities" value={aed(data.liabilities.total)} tone="gold" />
            <Stat label="Total equity" value={aed(data.equity.total)} />
            <div className={`rounded-2xl border p-4 flex items-center gap-3 ${data.balanced ? 'bg-emerald-50 border-emerald-100' : 'bg-red-50 border-red-100'}`}>
              {data.balanced
                ? <CheckCircle2 className="text-emerald-600 shrink-0" size={22} />
                : <AlertTriangle className="text-red-500 shrink-0" size={22} />}
              <div>
                <p className={`text-sm font-bold ${data.balanced ? 'text-emerald-700' : 'text-red-600'}`}>{data.balanced ? 'Balanced' : 'Out of balance'}</p>
                <p className="text-[11px] text-gray-500">
                  {data.balanced ? 'Assets = Liabilities + Equity' : `Difference ${aed(data.totalAssets - data.totalLiabilitiesAndEquity)}`}
                </p>
              </div>
            </div>
          </div>

          <div className="hidden print:block">
            <h2 className="text-lg font-bold">Balance Sheet</h2>
            <p className="text-xs text-gray-500">As of {fmtDate(asOf)} · AED</p>
          </div>

          <div data-tour="bs-statement" className="grid grid-cols-1 lg:grid-cols-2 gap-5 print:grid-cols-2 items-start">
            <Card title="Assets" className="print:shadow-none">
              <div className="overflow-x-auto">
                <GroupBlock label="Assets" group={data.assets} from={ledgerFrom} to={asOf} />
              </div>
              <div className="flex justify-between px-5 py-3 bg-primary-400 text-white rounded-b-2xl print:bg-transparent print:text-black print:border-t-2 print:border-black">
                <span className="text-sm font-bold">Total assets</span>
                <span className="text-sm font-black tabular-nums">{aed(data.totalAssets)}</span>
              </div>
            </Card>

            <Card title="Liabilities & Equity" className="print:shadow-none">
              <div className="overflow-x-auto">
                <GroupBlock label="Liabilities" group={data.liabilities} from={ledgerFrom} to={asOf} />
                <GroupBlock label="Equity" group={data.equity} from={ledgerFrom} to={asOf} />
              </div>
              <div className="flex justify-between px-5 py-3 bg-primary-400 text-white rounded-b-2xl print:bg-transparent print:text-black print:border-t-2 print:border-black">
                <span className="text-sm font-bold">Total liabilities &amp; equity</span>
                <span className="text-sm font-black tabular-nums">{aed(data.totalLiabilitiesAndEquity)}</span>
              </div>
            </Card>
          </div>
          <p className="text-[11px] text-gray-400">
            Current year earnings are computed from income and expense accounts since the fiscal year start ({fmtDate(data.fiscalYearStart)}).
            Items shown in italics are computed and have no ledger account.
          </p>
        </div></LoadingOverlay>
      )}
    </div>
  );
}
