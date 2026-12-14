'use client';
import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import Modal from '@/components/admin/Modal';
import { Spinner } from '@/components/ui/Loaders';

const fmtN = (n: number, cur = 'AED') =>
  `${cur} ${(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

interface Props {
  /** The invoice being marked paid, or null when closed. */
  invoice: any | null;
  onClose: () => void;
  saving: boolean;
  /** Called with the chosen bank account id, or undefined to record no account transaction. */
  onConfirm: (accountId: string | undefined) => void;
}

/**
 * Used by the invoice builder when an existing invoice is saved as PAID: the save (PUT
 * /invoices/:id with status PAID and optional `accountId`) records a payment for the full
 * balance (receipt + ledger posting). Elsewhere use RecordPaymentModal, which also supports
 * part payments, dates and references.
 */
export default function MarkPaidModal({ invoice, onClose, saving, onConfirm }: Props) {
  const [accountId, setAccountId] = useState('');
  useEffect(() => { if (invoice) setAccountId(''); }, [invoice]);

  const { data: accounts = [], isError, isLoading: accountsLoading } = useQuery({
    queryKey: ['bank-accounts'],
    queryFn: () => api.get('/bank-accounts').then(r => r.data),
    enabled: !!invoice,
    retry: false,
  });
  const active = (accounts as any[]).filter(a => a.isActive !== false);

  return (
    <Modal isOpen={!!invoice} onClose={onClose} title="Mark Invoice Paid" size="sm">
      {invoice && (
        <form
          onSubmit={e => { e.preventDefault(); onConfirm(accountId || undefined); }}
          className="space-y-4"
        >
          <p className="text-sm text-gray-500">
            <span className="font-mono font-semibold text-gray-700">{invoice.invoiceNo}</span>
            {invoice.client?.companyName ? ` · ${invoice.client.companyName}` : ''} ·{' '}
            <span className="font-semibold text-gray-800">{fmtN(invoice.totalAmount - (invoice.amountPaid || 0) - (invoice.amountCredited || 0), invoice.currency)}</span> due — a payment for the full balance is recorded
          </p>
          <div>
            <label className="label inline-flex items-center gap-1.5">Received Into Account {accountsLoading && <Spinner size={11} />}</label>
            <select value={accountId} onChange={e => setAccountId(e.target.value)} className="input" disabled={accountsLoading}>
              <option value="">— Not deposited yet (Undeposited funds) —</option>
              {active.map((a: any) => (
                <option key={a.id} value={a.id}>{a.name}{a.currency ? ` (${a.currency})` : ''}</option>
              ))}
            </select>
            {isError && (
              <p className="text-xs text-amber-600 mt-1">Couldn&apos;t load bank accounts (finance access needed). You can still mark it paid without an account.</p>
            )}
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 border border-gray-200 rounded-lg text-sm">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary text-sm py-2 disabled:opacity-60">
              {saving && <Spinner size={14} onDark />}{saving ? 'Saving...' : 'Mark Paid'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
