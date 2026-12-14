'use client';
import { useMemo, useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { LoadingOverlay } from '@/components/ui/Loaders';
import { BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine } from 'recharts';
import api from '@/lib/api';
import {
  PageHeader, DateRangeBar, Card, Stat, Loading, Empty, ErrorBox, ReportExport, PrintButton,
  money, aed, fmtDate, presetRange, th, td, num, AccountLink, Range,
} from '../_components/ui';

type Row = { id: string; code: string; name: string; amount: number; prev?: number; months?: number[] };
type Section = { key: string; label: string; rows: Row[]; total: number; prevTotal?: number; monthTotals?: number[] };

const pct = (cur: number, prev: number) => (Math.abs(prev) < 0.005 ? null : ((cur - prev) / Math.abs(prev)) * 100);

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-2 text-xs font-semibold text-gray-600 border border-gray-200 bg-white rounded-xl px-3 py-2 cursor-pointer select-none hover:bg-gray-50">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-primary-400" />
      {label}
    </label>
  );
}

export default function ProfitLossPage() {
  const [range, setRange] = useState<Range>(() => presetRange('this-year'));
  const [compare, setCompare] = useState(false);
  const [monthly, setMonthly] = useState(false);

  const { data, isLoading, error, isPlaceholderData } = useQuery({
    queryKey: ['acc-pl', range.from, range.to, compare, monthly],
    placeholderData: keepPreviousData,
    queryFn: () => api.get('/accounting/profit-loss', {
      params: { from: range.from, to: range.to, ...(compare && { compare: 1 }), ...(monthly && { monthly: 1 }) },
    }).then((r) => r.data),
    enabled: !!range.from && !!range.to,
  });

  const sections: Section[] = data?.sections || [];
  const months: string[] = data?.months || [];
  const showCompare = compare && data?.prevFrom;
  const showMonthly = monthly && months.length > 0;
  const income = sections.find((s) => s.key === 'INCOME');
  const cos = sections.find((s) => s.key === 'COST_OF_SALES');
  const opex = sections.find((s) => s.key === 'EXPENSE');

  // Derived month totals for gross profit row.
  const monthGross = showMonthly ? months.map((_, i) => (income?.monthTotals?.[i] || 0) - (cos?.monthTotals?.[i] || 0)) : [];

  const exportRows = useMemo(() => {
    if (!data) return [];
    const out: any[] = [];
    const push = (section: string, account: string, amount: number, prev?: number, ms?: number[]) => {
      const r: any = { section, account, amount };
      if (showCompare) { r.prev = prev ?? 0; r.change = amount - (prev ?? 0); }
      if (showMonthly) months.forEach((_, i) => { r[`m${i}`] = ms?.[i] ?? 0; });
      out.push(r);
    };
    for (const s of sections) {
      for (const r of s.rows) push(s.label, `${r.code} ${r.name}`.trim(), r.amount, r.prev, r.months);
      push(s.label, `Total ${s.label.toLowerCase()}`, s.total, s.prevTotal, s.monthTotals);
      if (s.key === 'COST_OF_SALES') push('', 'Gross profit', data.grossProfit, data.prevGrossProfit, monthGross);
    }
    push('', 'Net profit', data.netProfit, data.prevNetProfit, data.monthlyNet);
    return out;
  }, [data, sections, showCompare, showMonthly, months, monthGross]);

  const exportCols = [
    { key: 'section', label: 'Section' },
    { key: 'account', label: 'Account' },
    ...(showMonthly ? months.map((m, i) => ({ key: `m${i}`, label: m, exportValue: (r: any) => Number(r[`m${i}`] || 0).toFixed(2) })) : []),
    { key: 'amount', label: showMonthly ? 'Total' : 'Amount (AED)', exportValue: (r: any) => Number(r.amount).toFixed(2) },
    ...(showCompare ? [
      { key: 'prev', label: 'Previous period', exportValue: (r: any) => Number(r.prev).toFixed(2) },
      { key: 'change', label: 'Change', exportValue: (r: any) => Number(r.change).toFixed(2) },
    ] : []),
  ];

  const colCount = 1 + (showMonthly ? months.length : 0) + 1 + (showCompare ? 2 : 0);

  const AmountCells = ({ amount, prev, ms, strong, tone }: { amount: number; prev?: number; ms?: number[]; strong?: boolean; tone?: boolean }) => {
    const color = tone ? (amount >= 0 ? 'text-emerald-600' : 'text-red-500') : '';
    const w = strong ? 'font-bold' : '';
    const change = amount - (prev || 0);
    const p = pct(amount, prev || 0);
    return (
      <>
        {showMonthly && months.map((_, i) => (
          <td key={i} className={`${td} ${num} ${w} text-gray-600`}>{money(ms?.[i], { blankZero: !strong })}</td>
        ))}
        <td className={`${td} ${num} ${w} ${color} ${showMonthly ? 'bg-gray-50/60' : ''}`}>{money(amount)}</td>
        {showCompare && (
          <>
            <td className={`${td} ${num} ${w} text-gray-500`}>{money(prev)}</td>
            <td className={`${td} ${num} ${w} ${change > 0.004 ? 'text-emerald-600' : change < -0.004 ? 'text-red-500' : 'text-gray-400'}`}>
              {money(change)}
              <span className="ml-1.5 text-[11px] text-gray-400">{p === null ? '' : `${p >= 0 ? '+' : ''}${p.toFixed(1)}%`}</span>
            </td>
          </>
        )}
      </>
    );
  };

  const SectionBlock = ({ s }: { s: Section }) => (
    <>
      <tr className="bg-gray-50/80 print:bg-transparent">
        <td colSpan={colCount} className="px-4 pt-4 pb-2 text-[11px] font-bold uppercase tracking-wide text-primary-400">{s.label}</td>
      </tr>
      {s.rows.length === 0 && (
        <tr><td colSpan={colCount} className={`${td} text-gray-300 italic pl-8`}>No activity</td></tr>
      )}
      {s.rows.map((r) => (
        <tr key={r.id} className="border-b border-gray-50 hover:bg-gray-50/50">
          <td className={`${td} pl-8 text-gray-700 whitespace-nowrap`}>
            <AccountLink id={r.id} code={r.code} name={r.name} from={range.from} to={range.to} />
          </td>
          <AmountCells amount={r.amount} prev={r.prev} ms={r.months} />
        </tr>
      ))}
      <tr className="border-b border-gray-200">
        <td className={`${td} font-semibold text-gray-800`}>Total {s.label.toLowerCase()}</td>
        <AmountCells amount={s.total} prev={s.prevTotal} ms={s.monthTotals} strong />
      </tr>
    </>
  );

  const chartData = showMonthly ? months.map((m, i) => ({ month: m, net: data.monthlyNet?.[i] || 0 })) : [];

  return (
    <div className="p-5 min-h-screen space-y-5 print:p-0">
      <PageHeader
        title="Profit & Loss"
        subtitle={<>Accrual basis · amounts net of VAT · {fmtDate(range.from)} – {fmtDate(range.to)}</>}
        actions={<>
          <ReportExport columns={exportCols} rows={exportRows} filename={`profit-loss_${range.from}_${range.to}`} title={`Profit & Loss ${range.from} – ${range.to}`} />
          <PrintButton />
        </>}
      />

      <DateRangeBar value={range} onChange={setRange}>
        <Toggle checked={compare} onChange={setCompare} label="Compare with previous period" />
        <Toggle checked={monthly} onChange={setMonthly} label="Monthly columns" />
      </DateRangeBar>

      {error ? <ErrorBox error={error} /> : isLoading || !data ? <Loading variant="report" /> : (
        <LoadingOverlay show={isPlaceholderData}><div className="space-y-5">
          <div data-tour="pl-stats" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Stat label="Total income" value={aed(data.totalIncome)} sub={showCompare ? `Prev: ${aed(data.prevTotalIncome)}` : undefined} />
            <Stat label="Gross profit" value={aed(data.grossProfit)} tone="gold" sub={showCompare ? `Prev: ${aed(data.prevGrossProfit)}` : undefined} />
            <Stat label="Net profit" value={aed(data.netProfit)} tone={data.netProfit >= 0 ? 'good' : 'bad'} sub={showCompare ? `Prev: ${aed(data.prevNetProfit)}` : undefined} />
            <Stat label="Net margin" value={`${Number(data.netMarginPct || 0).toFixed(1)}%`} tone={data.netProfit >= 0 ? 'good' : 'bad'} />
          </div>

          {showMonthly && (
            <Card title="Monthly net profit" className="print:hidden">
              <div className="p-4 h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ left: 8, right: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} width={70}
                      tickFormatter={(v) => Number(v).toLocaleString('en-US', { notation: 'compact' })} />
                    <Tooltip formatter={(v: any) => aed(Number(v))} cursor={{ fill: '#f8fafc' }} />
                    <ReferenceLine y={0} stroke="#cbd5e1" />
                    <Bar dataKey="net" name="Net profit" radius={[4, 4, 0, 0]}>
                      {chartData.map((d, i) => <Cell key={i} fill={d.net >= 0 ? '#102638' : '#C3A16A'} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          )}

          <Card className="print:shadow-none print:border-0">
            <div className="hidden print:block px-4 pt-2 pb-3">
              <h2 className="text-lg font-bold">Profit &amp; Loss</h2>
              <p className="text-xs text-gray-500">{fmtDate(range.from)} – {fmtDate(range.to)} · Accrual basis · amounts net of VAT (AED)</p>
            </div>
            {sections.every((s) => s.rows.length === 0) ? (
              <Empty>No income or expense postings in this period.</Empty>
            ) : (
              <div data-tour="pl-table" className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="border-b border-gray-100">
                    <tr>
                      <th className={`${th} sticky left-0 bg-white`}>Account</th>
                      {showMonthly && months.map((m) => <th key={m} className={`${th} text-right`}>{m}</th>)}
                      <th className={`${th} text-right`}>{showMonthly ? 'Total' : 'Amount (AED)'}</th>
                      {showCompare && (
                        <>
                          <th className={`${th} text-right`}>
                            Previous period
                            <div className="font-normal normal-case tracking-normal text-[10px]">{fmtDate(data.prevFrom)} – {fmtDate(data.prevTo)}</div>
                          </th>
                          <th className={`${th} text-right`}>Change</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {income && <SectionBlock s={income} />}
                    {cos && <SectionBlock s={cos} />}
                    <tr className="bg-amber-50/60 border-y border-amber-100 print:bg-transparent">
                      <td className={`${td} font-bold text-gray-900`}>Gross profit</td>
                      <AmountCells amount={data.grossProfit} prev={data.prevGrossProfit} ms={monthGross} strong />
                    </tr>
                    {opex && <SectionBlock s={opex} />}
                    <tr className="bg-primary-400/5 border-t-2 border-primary-400/30 print:bg-transparent">
                      <td className={`${td} font-black text-gray-900 text-base`}>
                        Net profit
                        <span className="ml-2 text-xs font-semibold text-gray-400">{Number(data.netMarginPct || 0).toFixed(1)}% margin</span>
                      </td>
                      <AmountCells amount={data.netProfit} prev={data.prevNetProfit} ms={data.monthlyNet} strong tone />
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div></LoadingOverlay>
      )}
    </div>
  );
}
