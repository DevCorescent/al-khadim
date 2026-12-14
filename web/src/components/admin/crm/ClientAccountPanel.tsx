'use client';
/** Account (owner, lifecycle, rating, tax & credit terms) and financial summary for a client. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import Modal from '@/components/admin/Modal';
import { Spinner } from '@/components/ui/Loaders';
import { Pencil, AlertTriangle, FileText, Gauge, UserCircle2, Clock } from 'lucide-react';
import {
  LIFECYCLE, LIFECYCLE_LABELS, LifecycleBadge, RATINGS, RatingBadge, ScoreChip, fmtDate, fmtMoney, useCrmUsers,
} from './crmMeta';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{label}</p>
      <div className="text-sm font-semibold text-gray-800 mt-0.5">{children}</div>
    </div>
  );
}

export function ClientAccountCard({ client }: { client: any }) {
  const qc = useQueryClient();
  const { data: users = [] } = useCrmUsers();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<any>({});

  useEffect(() => {
    if (open) setForm({
      ownerId: client.ownerId || '', lifecycleStage: client.lifecycleStage || 'CUSTOMER', rating: client.rating || '',
      trn: client.trn || '', paymentTermsDays: client.paymentTermsDays ?? 30, creditLimit: client.creditLimit ?? '',
    });
  }, [open, client]);

  const save = useMutation({
    mutationFn: () => api.put(`/clients/${client.id}`, form),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['client-detail', client.id] });
      qc.invalidateQueries({ queryKey: ['clients'] });
      toast.success('Account details saved');
      setOpen(false);
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to save'),
  });
  const set = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 shadow-sm" data-tour="crm-client-account">
      <div className="flex items-center justify-between mb-4">
        <p className="text-sm font-bold text-gray-700 flex items-center gap-1.5"><UserCircle2 size={15} className="text-primary-400" /> Account</p>
        <button onClick={() => setOpen(true)} data-tour="crm-client-account-edit" className="text-xs text-primary-500 font-semibold hover:underline flex items-center gap-1"><Pencil size={11} /> Edit</button>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Field label="Account owner">{client.owner?.name || <span className="text-gray-400 font-normal">Unassigned</span>}</Field>
        <Field label="Lifecycle"><LifecycleBadge stage={client.lifecycleStage} /></Field>
        <Field label="Rating">{client.rating ? <RatingBadge rating={client.rating} /> : <span className="text-gray-400 font-normal">—</span>}</Field>
        <Field label="Lead score"><span className="inline-flex items-center gap-1.5"><Gauge size={13} className="text-gray-300" /><ScoreChip score={client.leadScore} label="Lead score" /></span></Field>
        <Field label="TRN">{client.trn || <span className="text-gray-400 font-normal">—</span>}</Field>
        <Field label="Payment terms">{client.paymentTermsDays === 0 ? 'Due on receipt' : `Net ${client.paymentTermsDays ?? 30} days`}</Field>
        <Field label="Credit limit">{client.creditLimit != null ? fmtMoney(client.creditLimit) : <span className="text-gray-400 font-normal">No limit</span>}</Field>
        <Field label="Last contacted">
          <span className="inline-flex items-center gap-1"><Clock size={11} className="text-gray-300" />{client.lastContactedAt ? fmtDate(client.lastContactedAt) : <span className="text-gray-400 font-normal">Never</span>}</span>
        </Field>
      </div>

      <Modal isOpen={open} onClose={() => setOpen(false)} title="Account details">
        <form onSubmit={e => { e.preventDefault(); save.mutate(); }} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">Account owner</label>
              <select value={form.ownerId} onChange={e => set('ownerId', e.target.value)} className="input">
                <option value="">Unassigned</option>
                {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Lifecycle stage</label>
              <select value={form.lifecycleStage} onChange={e => set('lifecycleStage', e.target.value)} className="input">
                {LIFECYCLE.map(l => <option key={l} value={l}>{LIFECYCLE_LABELS[l]}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Rating</label>
              <select value={form.rating} onChange={e => set('rating', e.target.value)} className="input">
                <option value="">Not rated</option>
                {RATINGS.map(r => <option key={r} value={r}>{r.charAt(0) + r.slice(1).toLowerCase()}</option>)}
              </select>
            </div>
            <div>
              <label className="label">TRN (VAT registration)</label>
              <input value={form.trn} onChange={e => set('trn', e.target.value)} className="input" placeholder="15 digits" inputMode="numeric" />
            </div>
            <div>
              <label className="label">Payment terms (days)</label>
              <input type="number" min={0} max={365} value={form.paymentTermsDays} onChange={e => set('paymentTermsDays', e.target.value)} className="input" />
            </div>
            <div>
              <label className="label">Credit limit (AED)</label>
              <input type="number" min={0} step="0.01" value={form.creditLimit} onChange={e => set('creditLimit', e.target.value)} className="input" placeholder="No limit" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className="btn-outline text-sm py-2 px-4">Cancel</button>
            <button type="submit" disabled={save.isPending} className="btn-primary text-sm py-2 px-4 disabled:opacity-50">{save.isPending && <Spinner size={14} onDark />}{save.isPending ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function ClientFinancialsCard({ financials }: { financials: any }) {
  if (!financials) return null;
  const f = financials;
  const usage = f.creditLimit ? Math.min(100, (f.outstanding / f.creditLimit) * 100) : null;
  const rows = [
    { label: 'Billed', value: fmtMoney(f.billed) },
    { label: 'Paid', value: fmtMoney(f.paid) },
    ...(f.credited ? [{ label: 'Credited', value: fmtMoney(f.credited) }] : []),
    { label: 'Outstanding', value: fmtMoney(f.outstanding), strong: true },
    { label: 'Overdue', value: fmtMoney(f.overdue), danger: f.overdue > 0 },
  ];
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 shadow-sm" data-tour="crm-client-financials">
      <div className="flex items-center justify-between mb-4">
        <p className="text-sm font-bold text-gray-700">Financials</p>
        <Link href={f.statementUrl} className="text-xs text-primary-500 font-semibold hover:underline flex items-center gap-1">
          <FileText size={11} /> Statement
        </Link>
      </div>
      <div className="space-y-2">
        {rows.map(r => (
          <div key={r.label} className="flex items-center justify-between text-sm">
            <span className="text-gray-500">{r.label}</span>
            <span className={`${r.strong ? 'font-bold text-gray-900' : 'font-semibold text-gray-700'} ${r.danger ? 'text-red-600' : ''}`}>{r.value}</span>
          </div>
        ))}
      </div>
      <div className="mt-4 pt-3 border-t border-gray-50 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="text-gray-500">Credit limit</span>
          <span className="font-semibold text-gray-700">{f.creditLimit != null ? fmtMoney(f.creditLimit) : 'No limit'}</span>
        </div>
        {usage !== null && (
          <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
            <div className={`h-full rounded-full ${f.overCreditLimit ? 'bg-red-500' : usage > 80 ? 'bg-amber-400' : 'bg-primary-400'}`} style={{ width: `${usage}%` }} />
          </div>
        )}
        {f.overCreditLimit && (
          <p className="text-[11px] font-semibold text-red-600 flex items-center gap-1"><AlertTriangle size={11} /> Over credit limit by {fmtMoney(f.outstanding - f.creditLimit)}</p>
        )}
        <div className="flex items-center justify-between text-xs">
          <span className="text-gray-500">Last payment</span>
          <span className="font-semibold text-gray-700">{f.lastPayment ? `${fmtMoney(f.lastPayment.amount)} · ${fmtDate(f.lastPayment.date)}` : '—'}</span>
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-gray-500">Open invoices</span>
          <span className="font-semibold text-gray-700">{f.openInvoices}</span>
        </div>
      </div>
    </div>
  );
}
