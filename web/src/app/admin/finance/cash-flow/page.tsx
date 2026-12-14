'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { LoadingOverlay } from '@/components/ui/Loaders';
import { ArrowDownLeft, ArrowUpRight, ExternalLink, Landmark, Wallet, ScrollText } from 'lucide-react';
import { ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, ReferenceLine } from 'recharts';
import api from '@/lib/api';
import {
  PageHeader, DateRangeBar, Card, Stat, Loading, Empty, ErrorBox, ReportExport, PrintButton,
  money, aed, fmtDate, presetRange, th, td, num, AccountLink, Range,
} from '../_components/ui';

type Flow = { source: string; label: string; amount: number };

const TYPE_LABEL: Record<string, string> = { BANK: 'Bank', CASH: 'Cash', UNDEPOSITED: 'Undeposited funds', OTHER: 'Other', CREDIT_CARD: 'Credit card', WALLET: 'Wallet' };

function FlowList({ title, items, total, tone }: { title: string; items: Flow[]; total: number; tone: 'in' | 'out' }) {
  return (
    <div>
      <p className={`text-[11px] font-bold uppercase tracking-wide mb-1.5 flex items-center gap-1 ${tone === 'in' ? 'text-emerald-600' : 'text-red-500'}`}>
        {tone === 'in' ? <ArrowDownLeft size={12} /> : <ArrowUpRight size={12} />} {title}
      </p>
      {items.length === 0 ? <p className="text-xs text-gray-300 italic">None</p> : (
        <div className="space-y-1">
          {items.map((f) => (
            <div key={f.source} className="flex justify-between gap-3 text-xs">
              <span className="text-gray-600">{f.label}</span>
              <span className="tabular-nums text-gray-800">{money(f.amount)}</span>
            </div>
          ))}
          <div className="flex justify-between gap-3 text-xs font-bold pt-1 border-t border-gray-100">
            <span>Total</span><span className="tabular-nums">{money(total)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CashFlowPage() {
  const [range, setRange] = useState<Range>(() => presetRange('this-year'));
  const { data, isLoading, error, isPlaceholderData } = useQuery({
    queryKey: ['acc-cash-flow', range.from, range.to],
    placeholderData: keepPreviousData,
    queryFn: () => api.get('/accounting/cash-flow', { params: range }).then((r) => r.data),
    enabled: !!range.from && !!range.to,
  });

  const accounts: any[] = data?.accounts || [];
  const bySource: any[] = data?.bySource || [];
  const monthly: any[] = data?.monthly || [];
  const totals = data?.totals || {};
  const net = (totals.totalIn || 0) - (totals.totalOut || 0);

  const exportRows = useMemo(() => {
    const out: any[] = [];
    bySource.forEach((s) => out.push({ scope: 'All accounts', source: s.label, in: s.in, out: s.out, net: s.net }));
    out.push({ scope: 'All accounts', source: 'Total', in: totals.totalIn, out: totals.totalOut, net: (totals.totalIn || 0) - (totals.totalOut || 0) });
    accounts.forEach((a) => {
      const scope = `${a.code} ${a.name}`;
      out.push({ scope, source: 'Opening balance', in: '', out: '', net: a.opening });
      const srcs = new Map<string, { label: string; in: number; out: number }>();
      a.inflows.forEach((f: Flow) => srcs.set(f.source, { label: f.label, in: f.amount, out: 0 }));
      a.outflows.forEach((f: Flow) => { const x = srcs.get(f.source) || { label: f.label, in: 0, out: 0 }; x.out = f.amount; srcs.set(f.source, x); });
      srcs.forEach((x) => out.push({ scope, source: x.label, in: x.in, out: x.out, net: x.in - x.out }));
      out.push({ scope, source: 'Closing balance', in: a.totalIn, out: a.totalOut, net: a.closing });
    });
    return out;
  }, [accounts, bySource, totals]);
  const fx = (k: string) => (r: any) => (r[k] === '' || r[k] == null ? '' : Number(r[k]).toFixed(2));
  const cols = [
    { key: 'scope', label: 'Account' }, { key: 'source', label: 'Source' },
    { key: 'in', label: 'Inflow', exportValue: fx('in') }, { key: 'out', label: 'Outflow', exportValue: fx('out') }, { key: 'net', label: 'Net / Balance', exportValue: fx('net') },
  ];

  return (
    <div className="p-5 min-h-screen space-y-5 print:p-0">
      <PageHeader
        title="Cash Flow"
        subtitle={<>Money in and out of bank & cash accounts · {fmtDate(range.from)} – {fmtDate(range.to)} · AED</>}
        actions={<>
          <ReportExport columns={cols} rows={exportRows} filename={`cash-flow_${range.from}_${range.to}`} title={`Cash Flow ${range.from} – ${range.to}`} />
          <PrintButton />
        </>}
      />
      <DateRangeBar value={range} onChange={setRange} />

      {error ? <ErrorBox error={error} /> : isLoading || !data ? <Loading variant="report" /> : (
        <LoadingOverlay show={isPlaceholderData}><div className="space-y-5">
          <div data-tour="cashflow-stats" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Stat label="Opening balance" value={aed(totals.opening)} sub={fmtDate(data.from)} />
            <Stat label="Cash in" value={aed(totals.totalIn)} tone="good" />
            <Stat label="Cash out" value={aed(totals.totalOut)} tone="bad" />
            <Stat label="Closing balance" value={aed(totals.closing)} tone="gold" sub={<span className={net >= 0 ? 'text-emerald-600' : 'text-red-500'}>Net {net >= 0 ? '+' : ''}{money(net)}</span>} />
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-5 gap-5 items-start">
            <Card title="Monthly cash movement" className="xl:col-span-3 print:hidden">
              {monthly.length === 0 ? <Empty>No cash movements in this period.</Empty> : (
                <div className="p-4 h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={monthly} margin={{ left: 8, right: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} width={70}
                        tickFormatter={(v) => Number(v).toLocaleString('en-US', { notation: 'compact' })} />
                      <Tooltip formatter={(v: any) => aed(Number(v))} cursor={{ fill: '#f8fafc' }} />
                      <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
                      <ReferenceLine y={0} stroke="#cbd5e1" />
                      <Bar dataKey="in" name="Cash in" fill="#102638" radius={[4, 4, 0, 0]} maxBarSize={28} />
                      <Bar dataKey="out" name="Cash out" fill="#C3A16A" radius={[4, 4, 0, 0]} maxBarSize={28} />
                      <Line dataKey="net" name="Net" stroke="#8A6D42" strokeWidth={2} dot={{ r: 3 }} type="monotone" />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
              <p className="px-5 pb-3 text-[11px] text-gray-400">Transfers between your own accounts are excluded from the monthly chart.</p>
            </Card>

            <Card title="By source (all accounts)" className="xl:col-span-2 print:shadow-none">
              {bySource.length === 0 ? <Empty>No movements.</Empty> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead className="border-b border-gray-100">
                      <tr>
                        <th className={th}>Source</th><th className={`${th} text-right`}>In</th><th className={`${th} text-right`}>Out</th><th className={`${th} text-right`}>Net</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bySource.map((s) => (
                        <tr key={s.source} className="border-b border-gray-50">
                          <td className={`${td} text-gray-700`}>{s.label}</td>
                          <td className={`${td} ${num} text-gray-600`}>{money(s.in, { blankZero: true })}</td>
                          <td className={`${td} ${num} text-gray-600`}>{money(s.out, { blankZero: true })}</td>
                          <td className={`${td} ${num} font-semibold ${s.net >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>{money(s.net)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-gray-200 bg-gray-50/60">
                        <td className={`${td} font-bold`}>Total</td>
                        <td className={`${td} ${num} font-bold`}>{money(totals.totalIn)}</td>
                        <td className={`${td} ${num} font-bold`}>{money(totals.totalOut)}</td>
                        <td className={`${td} ${num} font-black ${net >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>{money(net)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </Card>
          </div>

          <div data-tour="cashflow-by-account">
            <h2 className="text-sm font-bold text-gray-800 mb-3">By account</h2>
            {accounts.length === 0 ? (
              <Card><Empty>No bank or cash accounts with activity.</Empty></Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4 print:grid-cols-2">
                {accounts.map((a) => (
                  <div key={a.ledgerAccountId} className="bg-white rounded-2xl border border-gray-100 shadow-sm print:shadow-none break-inside-avoid flex flex-col">
                    <div className="flex items-start justify-between gap-2 px-5 pt-4 pb-3 border-b border-gray-50">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-primary-400/5 border border-primary-400/10 flex items-center justify-center shrink-0">
                          {a.type === 'CASH' || a.type === 'UNDEPOSITED' ? <Wallet size={16} className="text-amber-600" /> : <Landmark size={16} className="text-primary-400" />}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-gray-900 truncate">{a.name}</p>
                          <p className="text-[11px] text-gray-400">
                            <span className="font-mono">{a.code}</span> · {TYPE_LABEL[a.type] || a.type}
                            {!a.isActive && <span className="ml-1 text-red-400">· inactive</span>}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 print:hidden shrink-0">
                        <span className="text-xs text-gray-400 inline-flex items-center gap-1">
                          <ScrollText size={12} />
                          <AccountLink id={a.ledgerAccountId} name="Ledger" from={data.from} to={data.to} />
                        </span>
                        {a.bankAccountId && (
                          <Link href={`/admin/finance/accounts/${a.bankAccountId}`} className="text-xs text-gray-400 hover:text-primary-500 inline-flex items-center gap-1">
                            <ExternalLink size={12} /> Account
                          </Link>
                        )}
                      </div>
                    </div>
                    <div className="px-5 py-4 grid grid-cols-2 gap-5 flex-1">
                      <FlowList title="Inflows" items={a.inflows} total={a.totalIn} tone="in" />
                      <FlowList title="Outflows" items={a.outflows} total={a.totalOut} tone="out" />
                    </div>
                    <div className="px-5 py-3 bg-gray-50/70 rounded-b-2xl border-t border-gray-100 flex items-center justify-between text-xs print:bg-transparent">
                      <div>
                        <span className="text-gray-400">Opening</span>{' '}
                        <span className="font-semibold tabular-nums text-gray-700">{money(a.opening)}</span>
                      </div>
                      <div className={`font-semibold tabular-nums ${a.net >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>{a.net >= 0 ? '+' : ''}{money(a.net)}</div>
                      <div>
                        <span className="text-gray-400">Closing</span>{' '}
                        <span className="font-black tabular-nums text-gray-900">{money(a.closing)}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div></LoadingOverlay>
      )}
    </div>
  );
}
