'use client';
import { Fragment, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { LoadingOverlay } from '@/components/ui/Loaders';
import { ChevronRight, FileText, Search } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import api from '@/lib/api';
import {
  PageHeader, AsOfBar, Card, Loading, Empty, ErrorBox, ReportExport, PrintButton,
  money, aed, fmtDate, todayIso, th, td, num,
} from '../_components/ui';

const BUCKETS = [
  { key: 'current', label: 'Current', color: '#102638', tile: 'bg-white border-gray-100', text: 'text-gray-900' },
  { key: 'd1_30', label: '1–30 days', color: '#C3A16A', tile: 'bg-amber-50/60 border-amber-100', text: 'text-amber-700' },
  { key: 'd31_60', label: '31–60 days', color: '#8A6D42', tile: 'bg-amber-50 border-amber-200', text: 'text-amber-800' },
  { key: 'd61_90', label: '61–90 days', color: '#E07A5F', tile: 'bg-red-50/60 border-red-100', text: 'text-red-500' },
  { key: 'd90p', label: '90+ days', color: '#C2410C', tile: 'bg-red-50 border-red-200', text: 'text-red-600' },
] as const;

const BUCKET_LABEL: Record<string, string> = Object.fromEntries(BUCKETS.map((b) => [b.key, b.label]));

export default function ArAgingPage() {
  const [asOf, setAsOf] = useState(todayIso());
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const { data, isLoading, error, isPlaceholderData } = useQuery({
    queryKey: ['acc-ar-aging', asOf],
    placeholderData: keepPreviousData,
    queryFn: () => api.get('/accounting/ar-aging', { params: { asOf } }).then((r) => r.data),
    enabled: !!asOf,
  });

  const clients: any[] = useMemo(() => {
    const list: any[] = data?.clients || [];
    const s = search.trim().toLowerCase();
    return s ? list.filter((c) => `${c.companyName} ${c.email || ''}`.toLowerCase().includes(s)) : list;
  }, [data, search]);
  const totals = data?.totals || {};
  const overdue = (totals.d1_30 || 0) + (totals.d31_60 || 0) + (totals.d61_90 || 0) + (totals.d90p || 0);
  const gross = BUCKETS.reduce((s, b) => s + (totals[b.key] || 0), 0);

  const chartData = [{ name: 'Receivables', ...Object.fromEntries(BUCKETS.map((b) => [b.key, totals[b.key] || 0])) }];

  const cols = [
    { key: 'companyName', label: 'Client' },
    { key: 'email', label: 'Email' },
    { key: 'phone', label: 'Phone' },
    ...BUCKETS.map((b) => ({ key: b.key, label: b.label, exportValue: (r: any) => Number(r[b.key] || 0).toFixed(2) })),
    { key: 'unapplied', label: 'Unapplied credits', exportValue: (r: any) => Number(r.unapplied || 0).toFixed(2) },
    { key: 'total', label: 'Total due', exportValue: (r: any) => Number(r.total || 0).toFixed(2) },
  ];

  return (
    <div className="p-5 min-h-screen space-y-5 print:p-0">
      <PageHeader
        title="Accounts Receivable Aging"
        subtitle={<>Outstanding customer balances by days past due as of {fmtDate(asOf)} · AED</>}
        actions={<>
          <ReportExport columns={cols} rows={clients} filename={`ar-aging_${asOf}`} title={`AR Aging as of ${asOf}`} />
          <PrintButton />
        </>}
      />
      <AsOfBar value={asOf} onChange={setAsOf}>
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300" />
          <input data-tour="ar-aging-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter clients…"
            className="text-sm border border-gray-200 rounded-xl pl-8 pr-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-primary-400/30" />
        </div>
      </AsOfBar>

      {error ? <ErrorBox error={error} /> : isLoading || !data ? <Loading variant="report" /> : (
        <LoadingOverlay show={isPlaceholderData}><div className="space-y-5">
          <div data-tour="ar-aging-buckets" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <div className="rounded-2xl border border-primary-400 bg-primary-400 text-white p-4 print:bg-transparent print:text-black">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-white/60 print:text-gray-500">Total outstanding</p>
              <p className="text-lg font-black mt-1">{aed(totals.total)}</p>
              <p className="text-[11px] text-amber-300 mt-0.5 print:text-gray-500">Overdue {aed(overdue)}</p>
            </div>
            {BUCKETS.map((b) => (
              <div key={b.key} className={`rounded-2xl border shadow-sm p-4 ${b.tile} print:shadow-none`}>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">{b.label}</p>
                <p className={`text-lg font-black mt-1 ${b.text}`}>{aed(totals[b.key])}</p>
                <p className="text-[11px] text-gray-400 mt-0.5">{gross > 0 ? `${(((totals[b.key] || 0) / gross) * 100).toFixed(1)}%` : '—'}</p>
              </div>
            ))}
          </div>
          {totals.unapplied > 0.004 && (
            <p className="text-xs text-gray-500">Unapplied credit notes of <b>{aed(totals.unapplied)}</b> are deducted from the total outstanding.</p>
          )}

          {gross > 0 && (
            <Card className="print:hidden">
              <div className="px-4 pt-3 h-28">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} layout="vertical" margin={{ left: 0, right: 8 }} barSize={26}>
                    <XAxis type="number" hide domain={[0, gross]} />
                    <YAxis type="category" dataKey="name" hide />
                    <Tooltip formatter={(v: any, n: any) => [aed(Number(v)), BUCKET_LABEL[n] || n]} cursor={false} />
                    <Legend formatter={(v: any) => BUCKET_LABEL[v] || v} iconType="circle" wrapperStyle={{ fontSize: 11 }} />
                    {BUCKETS.map((b, i) => (
                      <Bar key={b.key} dataKey={b.key} stackId="a" fill={b.color}
                        radius={i === 0 ? [6, 0, 0, 6] : i === BUCKETS.length - 1 ? [0, 6, 6, 0] : 0} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          )}

          <Card className="print:shadow-none print:border-0">
            {clients.length === 0 ? (
              <Empty>{search ? 'No clients match your filter.' : 'No outstanding receivables. Every invoice is settled.'}</Empty>
            ) : (
              <div data-tour="ar-aging-table" className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="border-b border-gray-100">
                    <tr>
                      <th className={th}>Client</th>
                      {BUCKETS.map((b) => <th key={b.key} className={`${th} text-right`}>{b.label}</th>)}
                      <th className={`${th} text-right`}>Credits</th>
                      <th className={`${th} text-right`}>Total</th>
                      <th className={`${th} print:hidden`} />
                    </tr>
                  </thead>
                  <tbody>
                    {clients.map((c) => {
                      const isOpen = !!open[c.clientId];
                      return (
                        <Fragment key={c.clientId}>
                          <tr className="border-b border-gray-50 hover:bg-gray-50/50 cursor-pointer"
                            onClick={() => setOpen((o) => ({ ...o, [c.clientId]: !o[c.clientId] }))}>
                            <td className={`${td} min-w-[200px]`}>
                              <div className="flex items-center gap-2">
                                <ChevronRight size={14} className={`text-gray-300 transition-transform print:hidden ${isOpen ? 'rotate-90' : ''}`} />
                                <div>
                                  <p className="font-semibold text-gray-800">{c.companyName}</p>
                                  <p className="text-[11px] text-gray-400">{[c.email, c.phone].filter(Boolean).join(' · ')}</p>
                                </div>
                              </div>
                            </td>
                            {BUCKETS.map((b) => (
                              <td key={b.key} className={`${td} ${num} ${b.key !== 'current' && c[b.key] > 0.004 ? b.text : 'text-gray-600'}`}>
                                {money(c[b.key], { blankZero: true })}
                              </td>
                            ))}
                            <td className={`${td} ${num} text-gray-500`}>{c.unapplied ? `(${money(c.unapplied)})` : '—'}</td>
                            <td className={`${td} ${num} font-bold text-gray-900`}>{money(c.total)}</td>
                            <td className={`${td} text-right print:hidden`} onClick={(e) => e.stopPropagation()}>
                              <Link href={`/admin/finance/statements?clientId=${c.clientId}`}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-primary-400 hover:text-amber-600 whitespace-nowrap">
                                <FileText size={12} /> Statement
                              </Link>
                            </td>
                          </tr>
                          {isOpen && (
                            <tr className="bg-gray-50/70">
                              <td colSpan={BUCKETS.length + 4} className="px-4 py-3">
                                {c.invoices.length === 0 ? (
                                  <p className="text-xs text-gray-400 pl-6">Only unapplied credits — no open invoices.</p>
                                ) : (
                                  <div className="overflow-x-auto">
                                    <table className="w-full text-left bg-white rounded-xl border border-gray-100">
                                      <thead>
                                        <tr className="border-b border-gray-100">
                                          {['Invoice', 'Issued', 'Due', 'Status', 'Total', 'Paid', 'Credited', 'Balance', 'Overdue', 'Bucket'].map((h, i) => (
                                            <th key={h} className={`${th} ${i >= 4 && i <= 8 ? 'text-right' : ''}`}>{h}</th>
                                          ))}
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {c.invoices.map((inv: any) => (
                                          <tr key={inv.id} className="border-b border-gray-50 last:border-0">
                                            <td className={td}>
                                              <Link href={`/admin/crm/invoices/${inv.id}`} className="font-mono text-xs font-semibold text-primary-400 hover:underline">{inv.invoiceNo}</Link>
                                            </td>
                                            <td className={`${td} text-gray-500 whitespace-nowrap`}>{fmtDate(inv.issueDate)}</td>
                                            <td className={`${td} text-gray-500 whitespace-nowrap`}>{fmtDate(inv.dueDate)}</td>
                                            <td className={td}><span className="text-[10px] font-bold uppercase tracking-wide bg-gray-100 text-gray-600 rounded-full px-2 py-0.5">{String(inv.status).replace(/_/g, ' ')}</span></td>
                                            <td className={`${td} ${num}`}>{money(inv.total)}</td>
                                            <td className={`${td} ${num} text-gray-500`}>{money(inv.paid, { blankZero: true })}</td>
                                            <td className={`${td} ${num} text-gray-500`}>{money(inv.credited, { blankZero: true })}</td>
                                            <td className={`${td} ${num} font-semibold`}>{money(inv.balance)}</td>
                                            <td className={`${td} ${num} ${inv.daysOverdue > 0 ? 'text-red-500 font-semibold' : 'text-gray-400'}`}>{inv.daysOverdue > 0 ? `${inv.daysOverdue} d` : '—'}</td>
                                            <td className={`${td} text-xs text-gray-500 whitespace-nowrap`}>{BUCKET_LABEL[inv.bucket] || inv.bucket}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-gray-200 bg-gray-50/60">
                      <td className={`${td} font-bold`}>Total {search && '(filtered)'}</td>
                      {BUCKETS.map((b) => (
                        <td key={b.key} className={`${td} ${num} font-bold`}>{money(clients.reduce((s, c) => s + (c[b.key] || 0), 0))}</td>
                      ))}
                      <td className={`${td} ${num} font-bold text-gray-500`}>{money(-clients.reduce((s, c) => s + (c.unapplied || 0), 0), { blankZero: true })}</td>
                      <td className={`${td} ${num} font-black`}>{money(clients.reduce((s, c) => s + (c.total || 0), 0))}</td>
                      <td className="print:hidden" />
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
