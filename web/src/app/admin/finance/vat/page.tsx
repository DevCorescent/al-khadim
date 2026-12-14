'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { LoadingOverlay } from '@/components/ui/Loaders';
import { Info, AlertTriangle } from 'lucide-react';
import api from '@/lib/api';
import {
  PageHeader, DateRangeBar, Card, Loading, Empty, ErrorBox, ReportExport, PrintButton,
  money, aed, fmtDate, isoDay, th, td, num, Range,
} from '../_components/ui';

const quarterRange = (y: number, q: number): Range => ({
  from: isoDay(new Date(Date.UTC(y, (q - 1) * 3, 1))),
  to: isoDay(new Date(Date.UTC(y, q * 3, 0))),
});

function quarterOptions() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const cq = Math.floor(now.getUTCMonth() / 3) + 1;
  const out: { key: string; label: string; range: Range }[] = [];
  let yy = y, qq = cq;
  for (let i = 0; i < 12; i++) {
    out.push({ key: `${yy}-Q${qq}`, label: `Q${qq} ${yy}`, range: quarterRange(yy, qq) });
    qq--; if (qq === 0) { qq = 4; yy--; }
  }
  return out;
}

function BoxRow({ no, label, amount, vat, strong, muted }: { no: string; label: string; amount?: number; vat?: number; strong?: boolean; muted?: boolean }) {
  return (
    <tr className={`border-b border-gray-100 ${strong ? 'bg-gray-50/70 print:bg-transparent' : ''}`}>
      <td className="px-4 py-3 w-12">
        <span className={`inline-flex items-center justify-center w-7 h-7 rounded-lg text-xs font-black ${strong ? 'bg-primary-400 text-white print:bg-transparent print:text-black print:border print:border-black' : 'bg-amber-50 text-amber-700 border border-amber-100'}`}>{no}</span>
      </td>
      <td className={`px-4 py-3 text-sm ${strong ? 'font-bold text-gray-900' : muted ? 'text-gray-400' : 'text-gray-700'}`}>{label}</td>
      <td className={`px-4 py-3 text-sm ${num} ${strong ? 'font-bold' : ''}`}>{amount === undefined ? '' : money(amount)}</td>
      <td className={`px-4 py-3 text-sm ${num} ${strong ? 'font-bold' : ''}`}>{vat === undefined ? '' : money(vat)}</td>
    </tr>
  );
}

function SectionHead({ title }: { title: string }) {
  return (
    <thead>
      <tr className="border-b border-gray-200">
        <th className={th} />
        <th className={`${th} text-left text-primary-400`}>{title}</th>
        <th className={`${th} text-right`}>Amount (AED)</th>
        <th className={`${th} text-right`}>VAT amount (AED)</th>
      </tr>
    </thead>
  );
}

export default function VatReturnPage() {
  const options = useMemo(quarterOptions, []);
  const [quarter, setQuarter] = useState(options[0].key);
  const [range, setRange] = useState<Range>(options[0].range);
  const [tab, setTab] = useState<'sales' | 'purchases'>('sales');

  const { data, isLoading, error, isPlaceholderData } = useQuery({
    queryKey: ['acc-vat', range.from, range.to],
    placeholderData: keepPreviousData,
    queryFn: () => api.get('/accounting/vat-return', { params: range }).then((r) => r.data),
    enabled: !!range.from && !!range.to,
  });

  const b = data?.boxes;
  const payable = data?.position === 'PAYABLE';
  const sales: any[] = data?.sales || [];
  const purchases: any[] = data?.purchases || [];
  const diffOut = Math.abs(data?.ledger?.outputDiff || 0) >= 0.01;
  const diffIn = Math.abs(data?.ledger?.inputDiff || 0) >= 0.01;

  const d = (k: string) => (r: any) => (r[k] == null ? '' : String(r[k]).slice(0, 10));
  const f = (k: string) => (r: any) => Number(r[k] || 0).toFixed(2);
  const salesCols = [
    { key: 'kind', label: 'Type', exportValue: (r: any) => (r.kind === 'CREDIT_NOTE' ? 'Credit note' : 'Invoice') },
    { key: 'number', label: 'Number' }, { key: 'date', label: 'Date', exportValue: d('date') },
    { key: 'party', label: 'Customer' }, { key: 'trn', label: 'Customer TRN' },
    { key: 'rated', label: 'Rate', exportValue: (r: any) => (r.rated === 'STANDARD' ? `Standard ${r.taxRate ?? 5}%` : 'Zero-rated') },
    { key: 'net', label: 'Net', exportValue: f('net') }, { key: 'vat', label: 'VAT', exportValue: f('vat') }, { key: 'gross', label: 'Gross', exportValue: f('gross') },
  ];
  const purCols = [
    { key: 'number', label: 'Expense #' }, { key: 'date', label: 'Date', exportValue: d('date') },
    { key: 'party', label: 'Vendor' }, { key: 'description', label: 'Description' }, { key: 'category', label: 'Category' },
    { key: 'net', label: 'Net', exportValue: f('net') }, { key: 'vat', label: 'VAT', exportValue: f('vat') }, { key: 'gross', label: 'Gross', exportValue: f('gross') },
    { key: 'recoverable', label: 'Recoverable', exportValue: (r: any) => (r.recoverable ? 'Yes' : 'No') },
  ];

  const pickQuarter = (k: string) => {
    setQuarter(k);
    const o = options.find((x) => x.key === k);
    if (o) setRange(o.range);
  };

  return (
    <div className="p-5 min-h-screen space-y-5 print:p-0">
      <PageHeader
        title="VAT Return"
        subtitle={<>UAE FTA VAT201 · {fmtDate(range.from)} – {fmtDate(range.to)} · Standard rate 5%</>}
        actions={<PrintButton />}
      />

      <DateRangeBar value={range} onChange={(r) => { setRange(r); setQuarter(''); }}>
        <div>
          <label className="block text-[11px] font-semibold text-gray-400 mb-1">Tax period</label>
          <select data-tour="vat-period" value={quarter} onChange={(e) => pickQuarter(e.target.value)}
            className="text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-primary-400/30">
            <option value="">Custom range</option>
            {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </div>
      </DateRangeBar>

      {error ? <ErrorBox error={error} /> : isLoading || !data ? <Loading variant="report" /> : (
        <LoadingOverlay show={isPlaceholderData}><div className="space-y-5">
          <div data-tour="vat-return" className="grid grid-cols-1 xl:grid-cols-[1fr_340px] gap-5 items-start">
            <Card className="print:shadow-none print:border-0">
              <div className="px-5 pt-5 pb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-gray-100">
                <div>
                  <p className="text-sm font-black text-gray-900">VAT201 — VAT Return</p>
                  <p className="text-xs text-gray-400">Tax period {fmtDate(data.from)} – {fmtDate(data.to)}</p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <SectionHead title="VAT on sales and all other outputs" />
                  <tbody>
                    <BoxRow no="1" label="Standard rated supplies" amount={b.box1.amount} vat={b.box1.vat} />
                    <BoxRow no="4" label="Zero rated supplies" amount={b.box4.amount} vat={b.box4.vat} />
                    <BoxRow no="5" label="Exempt supplies" amount={b.box5.amount} vat={b.box5.vat} muted />
                    <BoxRow no="8" label="Totals" amount={b.box8.amount} vat={b.box8.vat} strong />
                  </tbody>
                </table>
                <table className="w-full text-left mt-4">
                  <SectionHead title="VAT on expenses and all other inputs" />
                  <tbody>
                    <BoxRow no="9" label="Standard rated expenses" amount={b.box9.amount} vat={b.box9.vat} />
                    <BoxRow no="10" label="Supplies subject to the reverse charge provisions" amount={b.box10.amount} vat={b.box10.vat} muted />
                    <BoxRow no="11" label="Totals" amount={b.box11.amount} vat={b.box11.vat} strong />
                  </tbody>
                </table>
                <table className="w-full text-left mt-4 mb-2">
                  <thead>
                    <tr className="border-b border-gray-200">
                      <th className={th} />
                      <th className={`${th} text-left text-primary-400`}>Net VAT due</th>
                      <th className={th} />
                      <th className={`${th} text-right`}>AED</th>
                    </tr>
                  </thead>
                  <tbody>
                    <BoxRow no="12" label="Total value of due tax for the period" vat={b.box12} />
                    <BoxRow no="13" label="Total value of recoverable tax for the period" vat={b.box13} />
                    <BoxRow no="14" label={`${payable ? 'Payable' : 'Refundable'} tax for the period`} vat={b.box14} strong />
                  </tbody>
                </table>
              </div>
              <p className="px-5 py-3 text-[11px] text-gray-400 flex gap-1.5 border-t border-gray-50">
                <Info size={13} className="shrink-0 mt-px" />
                Emirate-level breakdown of box 1 is not tracked; all standard-rated supplies are reported in total.
                Boxes 2, 3, 6 and 7 (tourist refunds, reverse charge on sales, imports) are not applicable and are omitted.
              </p>
            </Card>

            <div className="space-y-4">
              <div data-tour="vat-net-due" className={`rounded-2xl p-6 ${payable ? 'bg-primary-400 text-white border-b-4 border-amber-400' : 'bg-emerald-50 border border-emerald-200'} print:bg-transparent print:text-black print:border-2 print:border-black`}>
                <p className={`text-[11px] font-bold uppercase tracking-wide ${payable ? 'text-amber-300' : 'text-emerald-700'} print:text-black`}>
                  Box 14 · {payable ? 'VAT payable to FTA' : 'VAT refundable'}
                </p>
                <p className={`text-3xl font-black mt-2 tabular-nums ${payable ? '' : 'text-emerald-700'} print:text-black`}>{aed(Math.abs(data.netVatPayable))}</p>
                <div className={`mt-4 pt-3 border-t text-xs space-y-1 ${payable ? 'border-white/15 text-white/70' : 'border-emerald-200 text-emerald-800/70'} print:text-gray-600`}>
                  <div className="flex justify-between"><span>Output VAT (box 12)</span><span className="tabular-nums">{money(b.box12)}</span></div>
                  <div className="flex justify-between"><span>Input VAT (box 13)</span><span className="tabular-nums">({money(b.box13)})</span></div>
                </div>
              </div>

              {(diffOut || diffIn) ? (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 space-y-1.5">
                  <p className="font-bold flex items-center gap-1.5"><AlertTriangle size={14} /> Ledger reconciliation difference</p>
                  <p>The VAT ledger accounts don&apos;t match the documents in this period — usually manual journals touched the VAT accounts.</p>
                  <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 gap-y-0.5 pt-1 tabular-nums">
                    <span className="text-amber-700">&nbsp;</span><span className="text-amber-700 text-right">Ledger</span><span className="text-amber-700 text-right">Diff</span>
                    <span>Output VAT</span><span className="text-right">{money(data.ledger.output)}</span><span className="text-right font-semibold">{money(data.ledger.outputDiff)}</span>
                    <span>Input VAT</span><span className="text-right">{money(data.ledger.input)}</span><span className="text-right font-semibold">{money(data.ledger.inputDiff)}</span>
                  </div>
                  <Link href={`/admin/finance/journal?from=${data.from}&to=${data.to}&sourceType=MANUAL`} className="inline-block pt-1 font-semibold underline print:hidden">Review manual journals</Link>
                </div>
              ) : (
                <div className="rounded-2xl border border-gray-100 bg-white p-4 text-xs text-gray-500 flex gap-2 print:hidden">
                  <Info size={14} className="shrink-0 text-emerald-600" /> Reconciled — the VAT ledger accounts agree with boxes 12 and 13.
                </div>
              )}
            </div>
          </div>

          <Card
            className="print:shadow-none print:border-0 print:break-before-page"
            title={
              <div data-tour="vat-detail-tabs" className="flex gap-1 print:hidden">
                {([['sales', `Sales (${sales.length})`], ['purchases', `Purchases (${purchases.length})`]] as const).map(([k, l]) => (
                  <button key={k} onClick={() => setTab(k)}
                    className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-colors ${tab === k ? 'bg-primary-400 text-white' : 'text-gray-500 hover:bg-gray-50'}`}>{l}</button>
                ))}
              </div>
            }
            actions={<div className="print:hidden">
              {tab === 'sales'
                ? <ReportExport columns={salesCols} rows={sales} filename={`vat-sales_${data.from}_${data.to}`} title={`VAT — Sales ${data.from} – ${data.to}`} />
                : <ReportExport columns={purCols} rows={purchases} filename={`vat-purchases_${data.from}_${data.to}`} title={`VAT — Purchases ${data.from} – ${data.to}`} />}
            </div>}
          >
            <p className="hidden print:block px-4 pt-2 text-sm font-bold">{tab === 'sales' ? 'Sales (output VAT)' : 'Purchases (input VAT)'}</p>
            {tab === 'sales' ? (
              sales.length === 0 ? <Empty>No invoices or credit notes in this period.</Empty> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead className="border-b border-gray-100">
                      <tr>
                        <th className={th}>Number</th><th className={th}>Date</th><th className={th}>Customer</th><th className={th}>TRN</th>
                        <th className={th}>Rate</th><th className={`${th} text-right`}>Net</th><th className={`${th} text-right`}>VAT</th><th className={`${th} text-right`}>Gross</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sales.map((s) => {
                        const href = s.kind === 'INVOICE' ? `/admin/crm/invoices/${s.id}` : s.invoiceId ? `/admin/crm/invoices/${s.invoiceId}` : null;
                        return (
                          <tr key={`${s.kind}-${s.id}`} className="border-b border-gray-50 hover:bg-gray-50/50">
                            <td className={`${td} whitespace-nowrap`}>
                              {href ? <Link href={href} className="font-mono text-xs font-semibold text-primary-400 hover:underline">{s.number}</Link> : <span className="font-mono text-xs">{s.number}</span>}
                              {s.kind === 'CREDIT_NOTE' && <span className="ml-2 text-[10px] font-bold uppercase bg-amber-50 text-amber-700 rounded-full px-1.5 py-0.5">Credit note</span>}
                            </td>
                            <td className={`${td} text-gray-500 whitespace-nowrap`}>{fmtDate(s.date)}</td>
                            <td className={`${td} text-gray-700`}>{s.party}</td>
                            <td className={`${td} font-mono text-xs text-gray-500`}>{s.trn || '—'}</td>
                            <td className={`${td} text-xs text-gray-500 whitespace-nowrap`}>{s.rated === 'STANDARD' ? `${s.taxRate ?? 5}%` : 'Zero'}</td>
                            <td className={`${td} ${num}`}>{money(s.net)}</td>
                            <td className={`${td} ${num}`}>{money(s.vat)}</td>
                            <td className={`${td} ${num} font-semibold`}>{money(s.gross)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-gray-200 bg-gray-50/60">
                        <td className={`${td} font-bold`} colSpan={5}>Total</td>
                        <td className={`${td} ${num} font-bold`}>{money(sales.reduce((t, x) => t + x.net, 0))}</td>
                        <td className={`${td} ${num} font-bold`}>{money(sales.reduce((t, x) => t + x.vat, 0))}</td>
                        <td className={`${td} ${num} font-bold`}>{money(sales.reduce((t, x) => t + x.gross, 0))}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )
            ) : (
              purchases.length === 0 ? <Empty>No approved or paid expenses in this period.</Empty> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead className="border-b border-gray-100">
                      <tr>
                        <th className={th}>Expense</th><th className={th}>Date</th><th className={th}>Vendor</th><th className={th}>Description</th>
                        <th className={th}>Category</th><th className={`${th} text-right`}>Net</th><th className={`${th} text-right`}>VAT</th><th className={`${th} text-right`}>Gross</th>
                      </tr>
                    </thead>
                    <tbody>
                      {purchases.map((p) => (
                        <tr key={p.id} className={`border-b border-gray-50 hover:bg-gray-50/50 ${p.recoverable ? '' : 'text-gray-400'}`}>
                          <td className={`${td} whitespace-nowrap`}>
                            <Link href={`/admin/finance/expenses/${p.id}`} className="font-mono text-xs font-semibold text-primary-400 hover:underline">{p.number}</Link>
                          </td>
                          <td className={`${td} whitespace-nowrap`}>{fmtDate(p.date)}</td>
                          <td className={td}>{p.party}</td>
                          <td className={`${td} max-w-xs truncate`} title={p.description || ''}>{p.description || '—'}</td>
                          <td className={`${td} text-xs whitespace-nowrap`}>{String(p.category || '').replace(/_/g, ' ')}</td>
                          <td className={`${td} ${num}`}>{money(p.net)}</td>
                          <td className={`${td} ${num}`}>{p.recoverable ? money(p.vat) : '—'}</td>
                          <td className={`${td} ${num} font-semibold`}>{money(p.gross)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-gray-200 bg-gray-50/60">
                        <td className={`${td} font-bold`} colSpan={5}>Total</td>
                        <td className={`${td} ${num} font-bold`}>{money(purchases.reduce((t, x) => t + x.net, 0))}</td>
                        <td className={`${td} ${num} font-bold`}>{money(purchases.reduce((t, x) => t + x.vat, 0))}</td>
                        <td className={`${td} ${num} font-bold`}>{money(purchases.reduce((t, x) => t + x.gross, 0))}</td>
                      </tr>
                    </tfoot>
                  </table>
                  <p className="px-4 py-2 text-[11px] text-gray-400">Expenses without VAT are listed for completeness (greyed) and are not included in box 9.</p>
                </div>
              )
            )}
          </Card>
        </div></LoadingOverlay>
      )}
    </div>
  );
}
