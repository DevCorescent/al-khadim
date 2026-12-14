'use client';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Mail } from 'lucide-react';
import { Spinner } from '@/components/ui/Loaders';

interface Props {
  open: boolean;
  title: string;
  /** Main text; may include simple markup such as <strong>. */
  children: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** `danger` for destructive actions (red), `primary` otherwise. */
  tone?: 'primary' | 'danger';
  icon?: React.ReactNode;
  /** While true: confirm shows a spinner, both buttons are disabled and the dialog can't be dismissed. */
  busy?: boolean;
  /** Alias of `busy`. */
  loading?: boolean;
  /** Label shown on the confirm button while busy (defaults to `confirmLabel`). */
  busyLabel?: React.ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}

/** In-app replacement for window.confirm(): branded, keyboard-friendly, covers the whole screen. */
export default function ConfirmDialog({
  open, title, children, confirmLabel = 'Confirm', cancelLabel = 'Cancel', tone = 'primary', icon, busy: busyProp, loading, busyLabel, onConfirm, onCancel,
}: Props) {
  const busy = !!(busyProp || loading);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onCancel(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;
  const danger = tone === 'danger';

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => !busy && onCancel()} />
      <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title"
        className="relative bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
        <div className="flex items-start gap-4">
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${danger ? 'bg-red-50 text-red-500' : 'bg-primary-50 text-primary-500'}`}>
            {icon || (danger ? <AlertTriangle size={18} /> : <Mail size={18} />)}
          </div>
          <div className="min-w-0 flex-1">
            <h3 id="confirm-title" className="text-base font-bold text-gray-900">{title}</h3>
            <div className="text-sm text-gray-600 mt-1.5 leading-relaxed">{children}</div>
          </div>
        </div>
        <div className="flex justify-end gap-2 mt-6">
          <button type="button" onClick={onCancel} disabled={busy}
            className="px-4 py-2 text-sm font-semibold text-gray-600 border border-gray-200 rounded-xl hover:bg-gray-50 disabled:opacity-50">
            {cancelLabel}
          </button>
          <button type="button" onClick={() => { if (!busy) onConfirm(); }} disabled={busy} autoFocus aria-busy={busy || undefined}
            className={`px-4 py-2 text-sm font-bold text-white rounded-xl flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed ${
              danger ? 'bg-red-500 hover:bg-red-600' : 'bg-primary-400 hover:bg-primary-500'}`}>
            {busy && <Spinner size={14} onDark />}
            {busy && busyLabel ? busyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
