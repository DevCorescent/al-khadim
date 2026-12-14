'use client';
/**
 * Confirmation card for an action the assistant proposed. Nothing has happened
 * yet: "Confirm" posts to /api/ai-assistant/actions/:id/confirm, which re-checks
 * permissions and runs the normal app logic. Editable fields can be adjusted first.
 */
import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Loader2, Pencil, ShieldCheck, X, XCircle, Zap } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import type { PendingAction, PendingField } from './types';

const toLocalInput = (iso: string, withTime: boolean) => {
  if (!withTime && /^\d{4}-\d{2}-\d{2}/.test(iso)) return iso.slice(0, 10);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return withTime ? `${date}T${pad(d.getHours())}:${pad(d.getMinutes())}` : date;
};

function displayValue(f: PendingField) {
  if (f.value === null || f.value === undefined || f.value === '') return '—';
  if (f.input === 'datetime' && typeof f.value === 'string') {
    const d = new Date(f.value);
    if (!Number.isNaN(d.getTime())) return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  return typeof f.value === 'number' ? f.value.toLocaleString() : String(f.value);
}

export default function ActionCard({ action: initial, enabled, onDone }: { action: PendingAction; enabled: boolean; onDone?: (a: PendingAction) => void }) {
  const [action, setAction] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<'confirm' | 'cancel' | null>(null);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(initial.fields.filter((f) => f.editable).map((f) => [
      f.key,
      f.value === null || f.value === undefined ? '' : f.input === 'datetime' || f.input === 'date' ? toLocalInput(String(f.value), f.input === 'datetime') : String(f.value),
    ])),
  );
  const expired = Date.parse(action.expiresAt) < Date.now();
  const pending = action.status === 'PENDING' && !expired;

  async function confirm() {
    setBusy('confirm');
    try {
      const edits: Record<string, string> = {};
      for (const f of action.fields) {
        if (!f.editable) continue;
        let v = values[f.key] ?? '';
        if (f.input === 'datetime' && v) v = new Date(v).toISOString();
        edits[f.key] = v;
      }
      const { data } = await api.post<PendingAction>(`/ai-assistant/actions/${action.id}/confirm`, { edits });
      setAction(data);
      setEditing(false);
      onDone?.(data);
      toast.success(data.result?.message || 'Done');
    } catch (err: any) {
      const msg = err?.response?.data?.error || 'The action failed';
      setAction((a) => ({ ...a, error: msg }));
      toast.error(msg);
    } finally {
      setBusy(null);
    }
  }

  async function cancel() {
    setBusy('cancel');
    try {
      const { data } = await api.post<PendingAction>(`/ai-assistant/actions/${action.id}/cancel`, {});
      setAction(data);
      onDone?.(data);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Could not cancel');
    } finally {
      setBusy(null);
    }
  }

  const editable = action.fields.some((f) => f.editable);

  return (
    <div className="max-w-[95%] rounded-2xl overflow-hidden border border-[#C3A16A]/40 bg-white shadow-[0_8px_28px_-14px_rgba(195,161,106,0.55)]">
      <div className="flex items-center gap-2 px-3.5 py-2.5 bg-gradient-to-r from-primary-400 to-[#1B3A52] text-white">
        <div className="w-6 h-6 rounded-lg bg-[#C3A16A]/25 ring-1 ring-[#C3A16A]/60 flex items-center justify-center">
          <Zap size={12} className="text-[#E9DCC3]" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] uppercase tracking-[0.14em] text-[#E9DCC3]/90 font-semibold">
            {action.status === 'CONFIRMED' ? 'Completed' : action.status === 'CANCELLED' ? 'Cancelled' : expired ? 'Expired' : 'Review & confirm'}
          </p>
          <p className="text-[13px] font-semibold truncate">{action.title}</p>
        </div>
        {pending && editable && !editing && (
          <button onClick={() => setEditing(true)} className="h-7 px-2 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-medium flex items-center gap-1" title="Edit details">
            <Pencil size={11} /> Edit
          </button>
        )}
      </div>

      <div className="px-3.5 py-3 space-y-2.5">
        <p className="text-xs text-gray-600 leading-snug">{action.summary}</p>
        <dl className="rounded-xl bg-[#F7F5F0] border border-[#EFE9DD] divide-y divide-[#EFE9DD]">
          {action.fields.map((f) => (
            <div key={f.key} className="flex gap-3 px-3 py-2 text-xs">
              <dt className="w-24 shrink-0 text-gray-500">{f.label}</dt>
              <dd className="flex-1 min-w-0 text-gray-800">
                {editing && f.editable ? (
                  f.input === 'textarea' ? (
                    <textarea
                      value={values[f.key] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                      rows={f.key === 'body' ? 6 : 3}
                      className="w-full rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#C3A16A]/40"
                    />
                  ) : f.input === 'select' ? (
                    <select
                      value={values[f.key] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                      className="w-full rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#C3A16A]/40"
                    >
                      {(f.options || []).map((o) => <option key={o} value={o}>{o.replace(/_/g, ' ')}</option>)}
                    </select>
                  ) : (
                    <input
                      type={f.input === 'datetime' ? 'datetime-local' : f.input === 'date' ? 'date' : f.input === 'number' ? 'number' : 'text'}
                      value={values[f.key] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                      className="w-full rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#C3A16A]/40"
                    />
                  )
                ) : (
                  <span className="whitespace-pre-wrap break-words">{displayValue(f.editable && f.key in values && values[f.key] !== '' && f.input !== 'datetime' && f.input !== 'date' ? { ...f, value: values[f.key] } : f)}</span>
                )}
              </dd>
            </div>
          ))}
        </dl>

        {action.error && pending && (
          <p className="flex items-start gap-1.5 text-[11px] text-red-600"><XCircle size={12} className="mt-px shrink-0" /> {action.error}</p>
        )}

        {action.status === 'CONFIRMED' && action.result && (
          <div className="flex items-start gap-2 rounded-xl bg-emerald-50 border border-emerald-100 px-3 py-2 text-xs text-emerald-800">
            <CheckCircle2 size={14} className="mt-px shrink-0" />
            <div className="min-w-0">
              <p>{action.result.message}</p>
              {action.result.href && <Link href={action.result.href} className="font-semibold underline underline-offset-2">Open</Link>}
              {action.decidedBy && <p className="text-[10px] text-emerald-700/70 mt-0.5">Confirmed by {action.decidedBy}</p>}
            </div>
          </div>
        )}
        {action.status === 'CANCELLED' && <p className="text-[11px] text-gray-400">Cancelled — nothing was changed.</p>}
        {expired && action.status === 'PENDING' && <p className="text-[11px] text-gray-400">This proposal expired. Ask the assistant again if you still need it.</p>}

        {pending && (
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <p className="flex items-center gap-1 text-[10px] text-gray-400"><ShieldCheck size={11} /> Runs only when you confirm</p>
            <div className="flex items-center gap-1.5">
              <button
                onClick={cancel} disabled={!!busy}
                className="h-8 px-3 rounded-xl border border-gray-200 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50 flex items-center gap-1"
              >
                {busy === 'cancel' ? <Loader2 size={12} className="animate-spin" /> : <X size={12} />} Cancel
              </button>
              <button
                onClick={confirm} disabled={!!busy || !enabled}
                title={enabled ? undefined : 'Wait for the assistant to finish'}
                className="h-8 px-3.5 rounded-xl bg-primary-400 text-white text-xs font-semibold hover:bg-primary-500 disabled:opacity-50 flex items-center gap-1.5 shadow-[0_0_0_1px_rgba(195,161,106,0.5),0_6px_16px_-6px_rgba(195,161,106,0.8)]"
              >
                {busy === 'confirm' ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} className="text-[#E9DCC3]" />} Confirm
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
