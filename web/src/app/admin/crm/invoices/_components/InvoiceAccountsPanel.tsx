'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Plus, Trash2, Receipt, FileMinus2, Ban, Wallet } from 'lucide-react';
import api from '@/lib/api';
import Modal from '@/components/admin/Modal';
import { Spinner } from '@/components/ui/Loaders';
import { PAYMENT_METHODS, invoiceBalance } from './RecordPaymentModal';

const fmtN = (n: number, cur = 'AED') =>
  `${cur} ${(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtD = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const METHOD_LABEL = Object.fromEntries(PAYMENT_METHODS);

/**
 * Payments (receipts) and credit notes of a tax invoice, with the running balance.
 * Shown under the invoice preview on the detail page.
 */
export default function InvoiceAccountsPanel({ doc, onRecordPayment }: { doc: any; onRecordPayment: () => void }) {
  const qc = useQueryClient();
  const cur = doc.currency || 'AED';
  const payments: any[] = doc.payments || [];
  const credits: any[] = doc.creditNotes || [];
  const balance = invoiceBalance(doc);
  const issued = !['DRAFT', 'CANCELLED'].includes(doc.status);
  const [creditOpen, setCreditOpen] = useState(false);
  const [credit, setCredit] = useState({ subtotal: '', taxRate: String(doc.taxRate ?? 5), date: new Date().toISOString().slice(0, 10), reason: '' });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['invoice', doc.id] });
    qc.invalidateQueries({ queryKey: ['invoices'] });
    qc.invalidateQueries({ queryKey: ['invoice-stats'] });
    qc.invalidateQueries({ queryKey: ['bank-accounts'] });
  };

  const removePayment = useMutation({
    mutationFn: (id: string) => api.delete(`/invoices/${doc.id}/payments/${id}`),
    onSuccess: () => { refresh(); toast.success('Payment removed'); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Could not remove the payment'),
  });
  const createCredit = useMutation({
    mutationFn: () => api.post('/accounting/credit-notes', {
      invoiceId: doc.id, subtotal: parseFloat(credit.subtotal), taxRate: parseFloat(credit.taxRate) || 0, date: credit.date, reason: credit.reason || null,
    }).then(r => r.data),
    onSuccess: (cn: any) => { refresh(); toast.success(`Credit note ${cn.creditNo} issued`); setCreditOpen(false); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Could not issue the credit note'),
  });
  const voidCredit = useMutation({
    mutationFn: (id: string) => api.post(`/accounting/credit-notes/${id}/void`),
    onSuccess: () => { refresh(); toast.success('Credit note voided'); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Could not void the credit note'),
  });

  const net = parseFloat(credit.subtotal) || 0;
  const creditTax = Math.round(net * (parseFloat(credit.taxRate) || 0)) / 100;
  const creditTotal = net + creditTax;

  return (
    <div className="max-w-[880px] mx-auto mt-4 grid gap-4">
      {/* Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Invoice total', value: fmtN(doc.totalAmount, cur), cls: 'text-gray-900' },
          { label: 'Paid', value: fmtN(doc.amountPaid || 0, cur), cls: 'text-emerald-600' },
          { label: 'Credited', value: fmtN(doc.amountCredited || 0, cur), cls: 'text-amber-600' },
          { label: 'Balance due', value: fmtN(Math.max(0, balance), cur), cls: balance > 0.005 ? (doc.status === 'OVERDUE' ? 'text-red-500' : 'text-primary-500') : 'text-emerald-600' },
        ].map(s => (
          <div key={s.label} className="bg-white rounded-xl border border-gray-100 shadow-sm px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">{s.label}</p>
            <p className={`text-base font-black mt-0.5 ${s.cls}`}>{s.value}</p>
          </div>
        ))}
      </div>

      {/* Payments */}
      <div data-tour="invoice-payments" className="bg-white rounded-xl border border-gray-100 shadow-sm">
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-50">
          <p className="text-sm font-bold text-gray-800 flex items-center gap-2"><Wallet size={14} className="text-amber-500" /> Payments</p>
          {issued && balance > 0.005 && (
            <button onClick={onRecordPayment}
              className="flex items-center gap-1.5 text-xs font-bold text-white bg-primary-400 hover:bg-primary-500 px-3 py-1.5 rounded-xl">
              <Plus size={12} /> Record payment
            </button>
          )}
        </div>
        {payments.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-gray-400">
            {issued ? 'No payments recorded yet.' : doc.status === 'DRAFT' ? 'Issue (send) the invoice to record payments.' : 'This invoice is cancelled.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-[11px] uppercase tracking-wide text-gray-400">
                <tr>
                  <th className="text-left px-4 py-2">Receipt</th><th className="text-left px-4 py-2">Date</th>
                  <th className="text-left px-4 py-2">Method</th><th className="text-left px-4 py-2">Account</th>
                  <th className="text-right px-4 py-2">Amount</th><th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {payments.map(p => (
                  <tr key={p.id} className="border-t border-gray-50">
                    <td className="px-4 py-2.5 font-mono text-xs font-bold text-gray-700">{p.receiptNo}</td>
                    <td className="px-4 py-2.5 text-xs text-gray-500 whitespace-nowrap">{fmtD(p.date)}</td>
                    <td className="px-4 py-2.5 text-xs text-gray-500">
                      {METHOD_LABEL[p.method] || p.method}{p.reference ? <span className="text-gray-400"> · {p.reference}</span> : null}
                      {p.notes && <p className="text-[11px] text-gray-400 truncate max-w-[220px]" title={p.notes}>{p.notes}</p>}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-gray-500">{p.bankAccountName || <span className="text-amber-600">Undeposited funds</span>}</td>
                    <td className="px-4 py-2.5 text-right font-bold text-emerald-600 whitespace-nowrap">{fmtN(p.amount, cur)}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button title="Remove payment"
                        onClick={() => { if (confirm(`Remove ${p.receiptNo}? Its bank transaction and ledger entry are reversed too.`)) removePayment.mutate(p.id); }}
                        disabled={removePayment.isPending && removePayment.variables === p.id}
                        className="p-1.5 hover:bg-red-50 rounded-lg text-red-400 disabled:opacity-60">
                        {removePayment.isPending && removePayment.variables === p.id ? <Spinner size={13} /> : <Trash2 size={13} />}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Credit notes */}
      <div data-tour="invoice-credit-notes" className="bg-white rounded-xl border border-gray-100 shadow-sm">
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-50">
          <p className="text-sm font-bold text-gray-800 flex items-center gap-2"><FileMinus2 size={14} className="text-amber-500" /> Credit notes</p>
          {issued && balance > 0.005 && (
            <button data-tour="invoice-issue-credit-note" onClick={() => { setCredit(c => ({ ...c, subtotal: '', reason: '' })); setCreditOpen(true); }}
              className="flex items-center gap-1.5 text-xs font-bold text-gray-600 border border-gray-200 bg-white px-3 py-1.5 rounded-xl hover:bg-gray-50">
              <Plus size={12} /> Issue credit note
            </button>
          )}
        </div>
        {credits.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-gray-400">No credit notes.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-[11px] uppercase tracking-wide text-gray-400">
                <tr>
                  <th className="text-left px-4 py-2">Number</th><th className="text-left px-4 py-2">Date</th>
                  <th className="text-left px-4 py-2">Reason</th><th className="text-right px-4 py-2">Net</th>
                  <th className="text-right px-4 py-2">VAT</th><th className="text-right px-4 py-2">Total</th><th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {credits.map(c => (
                  <tr key={c.id} className={`border-t border-gray-50 ${c.status === 'VOID' ? 'opacity-50' : ''}`}>
                    <td className="px-4 py-2.5 font-mono text-xs font-bold text-gray-700">
                      {c.creditNo} {c.status === 'VOID' && <span className="ml-1 text-[10px] font-bold text-gray-400">VOID</span>}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-gray-500 whitespace-nowrap">{fmtD(c.date)}</td>
                    <td className="px-4 py-2.5 text-xs text-gray-500">{c.reason || '—'}</td>
                    <td className="px-4 py-2.5 text-right text-xs whitespace-nowrap">{fmtN(c.subtotal, cur)}</td>
                    <td className="px-4 py-2.5 text-right text-xs whitespace-nowrap">{fmtN(c.tax, cur)}</td>
                    <td className={`px-4 py-2.5 text-right font-bold whitespace-nowrap ${c.status === 'VOID' ? 'line-through' : 'text-amber-600'}`}>{fmtN(c.total, cur)}</td>
                    <td className="px-4 py-2.5 text-right">
                      {c.status === 'ISSUED' && (
                        <button title="Void credit note" onClick={() => { if (confirm(`Void ${c.creditNo}?`)) voidCredit.mutate(c.id); }}
                          disabled={voidCredit.isPending && voidCredit.variables === c.id}
                          className="p-1.5 hover:bg-red-50 rounded-lg text-red-400 disabled:opacity-60">
                          {voidCredit.isPending && voidCredit.variables === c.id ? <Spinner size={13} /> : <Ban size={13} />}</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3 text-xs">
        <Link href={`/admin/finance/journal?sourceId=${doc.id}`} className="text-gray-400 hover:text-primary-500 flex items-center gap-1"><Receipt size={12} /> Ledger entries</Link>
        <Link href={`/admin/finance/statements?clientId=${doc.clientId}`} className="font-bold text-primary-500 hover:underline">Client statement →</Link>
      </div>

      <Modal isOpen={creditOpen} onClose={() => setCreditOpen(false)} title="Issue Credit Note" size="md">
        <form data-tour="credit-note-form" onSubmit={e => { e.preventDefault(); createCredit.mutate(); }} className="space-y-4">
          <p className="text-sm text-gray-500">
            Against <span className="font-mono font-semibold text-gray-700">{doc.invoiceNo}</span> · balance due{' '}
            <span className="font-semibold text-gray-800">{fmtN(balance, cur)}</span>. Reduces revenue, output VAT and the client&apos;s balance.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Net amount (before VAT) *</label>
              <input type="number" step="0.01" min="0.01" required value={credit.subtotal}
                onChange={e => setCredit(c => ({ ...c, subtotal: e.target.value }))} className="input" />
            </div>
            <div>
              <label className="label">VAT rate %</label>
              <input type="number" step="0.01" min="0" value={credit.taxRate} onChange={e => setCredit(c => ({ ...c, taxRate: e.target.value }))} className="input" />
            </div>
            <div>
              <label className="label">Date *</label>
              <input type="date" required value={credit.date} onChange={e => setCredit(c => ({ ...c, date: e.target.value }))} className="input" />
            </div>
            <div className="flex flex-col justify-end">
              <p className="text-xs text-gray-400">VAT {fmtN(creditTax, cur)}</p>
              <p className={`text-sm font-black ${creditTotal > balance + 0.005 ? 'text-red-500' : 'text-gray-900'}`}>Total {fmtN(creditTotal, cur)}</p>
            </div>
          </div>
          <div>
            <label className="label">Reason</label>
            <input value={credit.reason} onChange={e => setCredit(c => ({ ...c, reason: e.target.value }))} className="input" placeholder="e.g. Discount agreed, service not delivered" />
          </div>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setCreditOpen(false)} className="px-4 py-2 border border-gray-200 rounded-lg text-sm">Cancel</button>
            <button type="submit" disabled={createCredit.isPending || !(net > 0) || creditTotal > balance + 0.005} className="btn-primary text-sm py-2 disabled:opacity-60">
              {createCredit.isPending && <Spinner size={14} onDark />}{createCredit.isPending ? 'Issuing…' : 'Issue credit note'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
