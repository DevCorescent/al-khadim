'use client';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import Modal from '@/components/admin/Modal';
import { Spinner } from '@/components/ui/Loaders';

const fmtN = (n: number, cur = 'AED') =>
  `${cur} ${(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const PAYMENT_METHODS: [string, string][] = [
  ['BANK_TRANSFER', 'Bank transfer'], ['CHEQUE', 'Cheque'], ['CASH', 'Cash'], ['CARD', 'Card'], ['ONLINE', 'Online'], ['OTHER', 'Other'],
];

export function invoiceBalance(inv: any) {
  if (!inv) return 0;
  if (typeof inv.balanceDue === 'number') return inv.balanceDue;
  return Math.round(((inv.totalAmount || 0) - (inv.amountPaid || 0) - (inv.amountCredited || 0)) * 100) / 100;
}

interface Props {
  /** The invoice to pay, or null when closed. */
  invoice: any | null;
  onClose: () => void;
  /** Pre-fill the full balance and title the dialog "Mark paid". */
  fullBalance?: boolean;
  onSaved?: (payment: any) => void;
}

/**
 * Records a (partial or full) payment: POST /invoices/:id/payments. A chosen bank account also
 * gets an INVOICE_PAYMENT transaction; without one the receipt sits in Undeposited funds.
 */
export default function RecordPaymentModal({ invoice, onClose, fullBalance, onSaved }: Props) {
  const qc = useQueryClient();
  const balance = invoiceBalance(invoice);
  const [form, setForm] = useState({ amount: '', date: '', method: 'BANK_TRANSFER', bankAccountId: '', reference: '', notes: '' });

  useEffect(() => {
    if (!invoice) return;
    setForm({
      amount: balance > 0 ? balance.toFixed(2) : '',
      date: new Date().toISOString().slice(0, 10),
      method: ['BANK_TRANSFER', 'CHEQUE', 'CASH', 'CARD', 'ONLINE', 'OTHER'].includes(invoice.paymentMethod) ? invoice.paymentMethod : 'BANK_TRANSFER',
      bankAccountId: '', reference: '', notes: '',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice?.id]);

  const { data: accounts = [], isError, isLoading: accountsLoading } = useQuery({
    queryKey: ['bank-accounts'],
    queryFn: () => api.get('/bank-accounts').then(r => r.data),
    enabled: !!invoice,
    retry: false,
  });
  const active = (accounts as any[]).filter(a => a.isActive !== false);

  const save = useMutation({
    mutationFn: () => api.post(`/invoices/${invoice.id}/payments`, {
      amount: parseFloat(form.amount),
      date: form.date,
      method: form.method,
      bankAccountId: form.bankAccountId || null,
      reference: form.reference || null,
      notes: form.notes || null,
    }).then(r => r.data),
    onSuccess: (p: any) => {
      qc.invalidateQueries({ queryKey: ['invoice', invoice.id] });
      qc.invalidateQueries({ queryKey: ['invoices'] });
      qc.invalidateQueries({ queryKey: ['invoice-stats'] });
      if (form.bankAccountId) qc.invalidateQueries({ queryKey: ['bank-accounts'] });
      toast.success(`Payment recorded · ${p.receiptNo}`);
      onSaved?.(p);
      onClose();
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Could not record the payment'),
  });

  const amt = parseFloat(form.amount) || 0;
  const tooMuch = amt > balance + 0.005;
  const set = (k: keyof typeof form) => (e: any) => setForm(f => ({ ...f, [k]: e.target.value }));

  return (
    <Modal isOpen={!!invoice} onClose={onClose} title={fullBalance ? 'Mark Invoice Paid' : 'Record Payment'} size="md">
      {invoice && (
        <form data-tour="record-payment-form" onSubmit={e => { e.preventDefault(); save.mutate(); }} className="space-y-4">
          <div className="flex items-center justify-between rounded-xl bg-gray-50 px-4 py-3 text-sm">
            <div>
              <p className="font-mono font-semibold text-gray-700">{invoice.invoiceNo}</p>
              <p className="text-xs text-gray-400">{invoice.client?.companyName}</p>
            </div>
            <div className="text-right">
              <p className="text-[11px] uppercase tracking-wide text-gray-400 font-semibold">Balance due</p>
              <p className="font-black text-gray-900">{fmtN(balance, invoice.currency)}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Amount *</label>
              <input type="number" step="0.01" min="0.01" required value={form.amount} onChange={set('amount')} className="input" />
              {tooMuch && <p className="text-xs text-red-500 mt-1">More than the balance due</p>}
              {!tooMuch && amt > 0 && amt < balance - 0.005 && <p className="text-xs text-amber-600 mt-1">Part payment — {fmtN(balance - amt, invoice.currency)} will remain</p>}
            </div>
            <div>
              <label className="label">Payment date *</label>
              <input type="date" required value={form.date} onChange={set('date')} className="input" />
            </div>
            <div>
              <label className="label">Method</label>
              <select value={form.method} onChange={set('method')} className="input">
                {PAYMENT_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Reference</label>
              <input value={form.reference} onChange={set('reference')} className="input" placeholder="Cheque / transfer no." />
            </div>
          </div>
          <div>
            <label className="label inline-flex items-center gap-1.5">Received into account {accountsLoading && <Spinner size={11} />}</label>
            <select value={form.bankAccountId} onChange={set('bankAccountId')} className="input" disabled={accountsLoading}>
              <option value="">— Not deposited yet (Undeposited funds) —</option>
              {active.map((a: any) => <option key={a.id} value={a.id}>{a.name}{a.currency ? ` (${a.currency})` : ''}</option>)}
            </select>
            {isError && <p className="text-xs text-amber-600 mt-1">Couldn&apos;t load bank accounts (finance access needed). The payment will be held in Undeposited funds.</p>}
          </div>
          <div>
            <label className="label">Notes</label>
            <textarea value={form.notes} onChange={set('notes')} rows={2} className="input" />
          </div>
          <div className="flex justify-end gap-3 pt-1">
            <button type="button" onClick={onClose} className="px-4 py-2 border border-gray-200 rounded-lg text-sm">Cancel</button>
            <button type="submit" disabled={save.isPending || tooMuch || !(amt > 0)} className="btn-primary text-sm py-2 disabled:opacity-60">
              {save.isPending && <Spinner size={14} onDark />}{save.isPending ? 'Saving…' : fullBalance && Math.abs(amt - balance) < 0.005 ? 'Record full payment' : 'Record payment'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
