'use client';
import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { LoadingOverlay } from '@/components/ui/Loaders';
import { FileText, Search } from 'lucide-react';
import api from '@/lib/api';
import {
  PageHeader, DateRangeBar, Loading, Empty, ErrorBox, ReportExport, PrintButton,
  money, aed, fmtDate, todayIso, isoDay, Range,
} from '../_components/ui';

const AGING = [
  { key: 'current', label: 'Current' },
  { key: 'd1_30', label: '1–30 days' },
  { key: 'd31_60', label: '31–60 days' },
  { key: 'd61_90', label: '61–90 days' },
  { key: 'd90p', label: '90+ days' },
];

const defaultRange = (): Range => {
  const now = new Date();
  return { from: isoDay(new Date(Date.UTC(now.getUTCFullYear(), 0, 1))), to: todayIso() };
};

function ClientPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [q, setQ] = useState('');
  const { data, isLoading, error } = useQuery({
    queryKey: ['acc-statement-clients'],
    queryFn: () => api.get('/clients', { params: { limit: 500, sort: 'name' } }).then((r) => r.data?.data || []),
    staleTime: 5 * 60_000,
  });
  const list: any[] = data || [];
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? list.filter((c) => `${c.companyName} ${c.contactPerson || ''} ${c.email || ''}`.toLowerCase().includes(s)) : list;
  }, [list, q]);
  const selectedMissing = value && !filtered.some((c) => c.id === value);

  return (
    <div data-tour="statement-client-picker" className="flex flex-wrap items-end gap-2 print:hidden">
      <div>
        <label className="block text-[11px] font-semibold text-gray-400 mb-1">Search client</label>
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, contact, email…"
            className="text-sm border border-gray-200 rounded-xl pl-8 pr-3 py-2 bg-white w-52 focus:outline-none focus:ring-2 focus:ring-primary-400/30" />
        </div>
      </div>
      <div>
        <label className="block text-[11px] font-semibold text-gray-400 mb-1">Client</label>
        <select value={value} onChange={(e) => onChange(e.target.value)} disabled={isLoading}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white min-w-[240px] max-w-[340px] focus:outline-none focus:ring-2 focus:ring-primary-400/30">
          <option value="">{isLoading ? 'Loading clients…' : error ? 'Clients unavailable' : 'Select a client…'}</option>
          {selectedMissing && <option value={value}>{list.find((c) => c.id === value)?.companyName || 'Selected client'}</option>}
          {filtered.map((c) => <option key={c.id} value={c.id}>{c.companyName}</option>)}
        </select>
      </div>
    </div>
  );
}

function StatementInner() {
  const router = useRouter();
  const sp = useSearchParams();
  const def = defaultRange();
  const clientId = sp.get('clientId') || '';
  const range: Range = { from: sp.get('from') || def.from, to: sp.get('to') || def.to };

  const setParams = (patch: Record<string, string>) => {
    const p = new URLSearchParams(sp.toString());
    Object.entries(patch).forEach(([k, v]) => (v ? p.set(k, v) : p.delete(k)));
    router.replace(`/admin/finance/statements?${p.toString()}`, { scroll: false });
  };

  const { data, isLoading, error, isPlaceholderData } = useQuery({
    queryKey: ['acc-statement', clientId, range.from, range.to],
    placeholderData: keepPreviousData,
    queryFn: () => api.get('/accounting/statement', { params: { clientId, from: range.from, to: range.to } }).then((r) => r.data),
    enabled: !!clientId && !!range.from && !!range.to,
  });

  const company = data?.company || {};
  const companyName = company.companyName || 'Al Khadim LLC';
  const client = data?.client;
  const rows: any[] = data?.rows || [];
  const closing = data?.closingBalance ?? 0;

  const exportRows = useMemo(() => {
    if (!data) return [];
    return [
      { date: data.from, type: '', number: '', description: 'Opening balance', dueDate: '', debit: '', credit: '', balance: data.openingBalance },
      ...rows.map((r) => ({ ...r, date: String(r.date).slice(0, 10), dueDate: r.dueDate ? String(r.dueDate).slice(0, 10) : '' })),
      { date: data.to, type: '', number: '', description: 'Closing balance', dueDate: '', debit: data.totalDebit, credit: data.totalCredit, balance: data.closingBalance },
    ];
  }, [data, rows]);
  const fx = (k: string) => (r: any) => (r[k] === '' || r[k] == null ? '' : Number(r[k]).toFixed(2));
  const cols = [
    { key: 'date', label: 'Date' }, { key: 'type', label: 'Type' }, { key: 'number', label: 'Number' },
    { key: 'description', label: 'Description' }, { key: 'dueDate', label: 'Due date' },
    { key: 'debit', label: 'Charges', exportValue: fx('debit') }, { key: 'credit', label: 'Payments/Credits', exportValue: fx('credit') },
    { key: 'balance', label: 'Balance', exportValue: fx('balance') },
  ];

  const cell = 'px-3 py-2 text-[13px] print:px-2 print:py-1.5 print:text-[11px]';
  const hcell = 'px-3 py-2.5 text-[10px] font-bold uppercase tracking-wide text-gray-500 whitespace-nowrap print:px-2 print:text-black';
  const numc = 'text-right tabular-nums whitespace-nowrap';
  const addr = [client?.address, client?.city, client?.country].filter(Boolean).join(', ');

  return (
    <div className="p-5 min-h-screen space-y-5 print:p-0 print:space-y-0">
      <style>{`@media print { @page { size: A4; margin: 14mm 12mm; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
      <div className="print:hidden">
        <PageHeader
          title="Client Statement"
          subtitle="Statement of account from the accounts receivable ledger · AED"
          actions={<>
            <ReportExport columns={cols} rows={exportRows} filename={`statement_${(client?.companyName || 'client').replace(/\W+/g, '-')}_${range.from}_${range.to}`}
              title={`Statement of Account — ${client?.companyName || ''}`} />
            <PrintButton />
          </>}
        />
        <div className="flex flex-wrap items-end gap-3">
          <ClientPicker value={clientId} onChange={(id) => setParams({ clientId: id })} />
          <DateRangeBar value={range} onChange={(r) => setParams({ from: r.from, to: r.to })} />
        </div>
      </div>

      {!clientId ? (
        <div data-tour="statement-document" className="bg-white rounded-2xl border border-dashed border-gray-200">
          <Empty>
            <FileText className="mx-auto mb-3 text-gray-200" size={36} />
            Select a client to generate a statement of account.
          </Empty>
        </div>
      ) : error ? <ErrorBox error={error} /> : isLoading || !data ? <Loading variant="report" /> : (
        <LoadingOverlay show={isPlaceholderData}>
        <div data-tour="statement-document" className="bg-white rounded-2xl border border-gray-100 shadow-sm max-w-5xl mx-auto print:max-w-none print:rounded-none print:border-0 print:shadow-none">
          {/* Letterhead */}
          <div className="flex flex-wrap items-start justify-between gap-6 px-8 pt-8 pb-6 border-b-4 border-primary-400 print:px-0 print:pt-0">
            <div>
              <p className="text-xl font-black text-primary-400 tracking-tight">{companyName}</p>
              <div className="text-xs text-gray-500 mt-1 space-y-0.5 whitespace-pre-line">
                {company.companyAddress && <p>{company.companyAddress}</p>}
                <p>{[company.companyPhone, company.companyEmail].filter(Boolean).join(' · ')}</p>
                {(company.trn || company.companyTrn || company.taxNumber) && <p>TRN: {company.trn || company.companyTrn || company.taxNumber}</p>}
              </div>
            </div>
            <div className="text-right">
              <p className="text-2xl font-black text-gray-900 uppercase tracking-wide">Statement of Account</p>
              <p className="text-xs text-gray-500 mt-1">Period: <b className="text-gray-700">{fmtDate(data.from)} – {fmtDate(data.to)}</b></p>
              <p className="text-xs text-gray-500">Date issued: {fmtDate(todayIso())}</p>
            </div>
          </div>

          {/* Client + amount due */}
          <div className="grid sm:grid-cols-[1fr_auto] gap-6 px-8 py-6 print:grid-cols-[1fr_auto] print:px-0">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400 mb-1">Statement to</p>
              <p className="text-base font-bold text-gray-900">{client.companyName}</p>
              {client.contactPerson && <p className="text-sm text-gray-600">Attn: {client.contactPerson}</p>}
              {addr && <p className="text-sm text-gray-600">{addr}</p>}
              <p className="text-sm text-gray-600">{[client.email, client.phone].filter(Boolean).join(' · ')}</p>
              {client.trn && <p className="text-sm text-gray-600">TRN: <span className="font-mono">{client.trn}</span></p>}
              {client.paymentTermsDays != null && <p className="text-xs text-gray-400 mt-1">Payment terms: {client.paymentTermsDays} days</p>}
            </div>
            <div className="rounded-xl bg-primary-400 text-white px-6 py-4 min-w-[220px] print:bg-transparent print:text-black print:border-2 print:border-black">
              <p className="text-[10px] font-bold uppercase tracking-wide text-amber-300 print:text-black">Amount due</p>
              <p className="text-2xl font-black mt-1 tabular-nums">{aed(closing)}</p>
              <p className="text-[11px] text-white/60 mt-1 print:text-gray-600">as of {fmtDate(data.to)}</p>
            </div>
          </div>

          {/* Transactions */}
          <div className="px-8 pb-6 print:px-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-y border-gray-200 print:bg-gray-100">
                    <th className={hcell}>Date</th>
                    <th className={hcell}>Type</th>
                    <th className={hcell}>Number</th>
                    <th className={hcell}>Description</th>
                    <th className={hcell}>Due date</th>
                    <th className={`${hcell} text-right`}>Charges</th>
                    <th className={`${hcell} text-right`}>Payments / Credits</th>
                    <th className={`${hcell} text-right`}>Balance</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-gray-100 bg-amber-50/40 print:bg-transparent">
                    <td className={`${cell} whitespace-nowrap text-gray-600`}>{fmtDate(data.from)}</td>
                    <td className={cell} colSpan={4}><span className="font-semibold text-gray-700">Opening balance</span></td>
                    <td className={cell} /><td className={cell} />
                    <td className={`${cell} ${numc} font-semibold`}>{money(data.openingBalance)}</td>
                  </tr>
                  {rows.length === 0 && (
                    <tr><td colSpan={8} className={`${cell} text-center text-gray-400 py-6`}>No transactions in this period.</td></tr>
                  )}
                  {rows.map((r, i) => (
                    <tr key={r.id || i} className="border-b border-gray-50 break-inside-avoid">
                      <td className={`${cell} whitespace-nowrap text-gray-600`}>{fmtDate(r.date)}</td>
                      <td className={`${cell} whitespace-nowrap text-gray-600`}>{r.type}</td>
                      <td className={`${cell} whitespace-nowrap font-mono text-xs`}>
                        {r.invoiceId ? (
                          <>
                            <Link href={`/admin/crm/invoices/${r.invoiceId}`} className="text-primary-400 font-semibold hover:underline print:hidden">{r.number}</Link>
                            <span className="hidden print:inline">{r.number}</span>
                          </>
                        ) : r.number}
                      </td>
                      <td className={`${cell} text-gray-700`}>{r.description}</td>
                      <td className={`${cell} whitespace-nowrap text-gray-500`}>{r.dueDate ? fmtDate(r.dueDate) : ''}</td>
                      <td className={`${cell} ${numc}`}>{r.debit ? money(r.debit) : ''}</td>
                      <td className={`${cell} ${numc}`}>{r.credit ? money(r.credit) : ''}</td>
                      <td className={`${cell} ${numc} font-semibold`}>{money(r.balance)}</td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-gray-300 bg-gray-50 print:bg-gray-100">
                    <td className={`${cell} whitespace-nowrap text-gray-600`}>{fmtDate(data.to)}</td>
                    <td className={cell} colSpan={4}><span className="font-bold text-gray-900">Closing balance</span></td>
                    <td className={`${cell} ${numc} font-semibold`}>{money(data.totalDebit)}</td>
                    <td className={`${cell} ${numc} font-semibold`}>{money(data.totalCredit)}</td>
                    <td className={`${cell} ${numc} font-black`}>{money(closing)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Aging strip */}
          <div className="px-8 pb-8 print:px-0 break-inside-avoid">
            <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400 mb-2">Aging of amount due (as of {fmtDate(data.to)})</p>
            <div className="grid grid-cols-3 sm:grid-cols-6 print:grid-cols-6 border border-gray-200 rounded-xl overflow-hidden divide-x divide-gray-200">
              {AGING.map((a) => {
                const v = data.aging?.[a.key] || 0;
                const overdue = a.key !== 'current' && v > 0.004;
                return (
                  <div key={a.key} className={`px-3 py-2.5 ${overdue ? 'bg-red-50/60 print:bg-transparent' : ''}`}>
                    <p className="text-[10px] font-semibold uppercase text-gray-400">{a.label}</p>
                    <p className={`text-sm font-bold tabular-nums ${overdue ? 'text-red-600' : 'text-gray-800'}`}>{money(v)}</p>
                  </div>
                );
              })}
              <div className="px-3 py-2.5 bg-primary-400/5 print:bg-transparent">
                <p className="text-[10px] font-semibold uppercase text-gray-400">Total</p>
                <p className="text-sm font-black tabular-nums text-gray-900">{money(data.aging?.total)}</p>
              </div>
            </div>
            {data.aging?.unapplied > 0.004 && (
              <p className="text-[11px] text-gray-500 mt-2">Total is net of unapplied credits of {aed(data.aging.unapplied)}.</p>
            )}
            <p className="text-[11px] text-gray-400 mt-4">
              Please quote the invoice number with your payment. If any item on this statement does not agree with your records, kindly contact us
              {company.companyEmail ? <> at {company.companyEmail}</> : null}.
            </p>
          </div>
        </div>
        </LoadingOverlay>
      )}
    </div>
  );
}

export default function StatementsPage() {
  return (
    <Suspense fallback={<Loading variant="report" />}>
      <StatementInner />
    </Suspense>
  );
}
