'use client';
/**
 * Shared presentational helpers for the HR / employee-records pages.
 * Brand: navy primary-400, gold via amber-*, ivory surfaces; green/red only for status meaning.
 */
import type { ReactNode } from 'react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { filenameFromResponse } from '@/lib/fileDownload';
import { mediaUrl } from '@/lib/mediaUrl';
import { InlineLoader } from '@/components/ui/Loaders';

export const CHART_COLORS = ['#102638', '#C3A16A', '#5F7891', '#8A6D42', '#9AACBE', '#E0CEAE', '#2F4B66', '#D2B88C', '#3E5A75', '#B08D57'];

export const EMPLOYEE_STATUSES = ['ACTIVE', 'ON_LEAVE', 'INACTIVE', 'TERMINATED', 'RESIGNED'];
export const DOC_TYPES = [
  'PASSPORT', 'VISA', 'EMIRATES_ID', 'LABOUR_CARD', 'WORK_PERMIT', 'HEALTH_INSURANCE', 'MEDICAL_FITNESS', 'CONTRACT',
  'OFFER_LETTER', 'DRIVING_LICENSE', 'EDUCATION', 'CERTIFICATE', 'TRAINING', 'BANK_LETTER', 'NOC', 'PHOTO', 'CV', 'ID_PROOF', 'OTHER',
];
export const DOC_STATUSES = ['VALID', 'PENDING_VERIFICATION', 'RENEWAL_IN_PROGRESS', 'REJECTED', 'SUPERSEDED'];
export const ASSET_TYPES = ['LAPTOP', 'PHONE', 'SIM', 'VEHICLE', 'ACCESS_CARD', 'UNIFORM', 'PPE', 'TOOLS', 'ACCOMMODATION', 'OTHER'];
export const CASE_TYPES = ['WARNING', 'COMMENDATION', 'INCIDENT', 'GRIEVANCE', 'TRAINING'];
export const EXIT_REASONS = ['RESIGNATION', 'TERMINATION', 'CONTRACT_END', 'ABSCONDING', 'RETIREMENT', 'DEATH', 'OTHER'];

export const humanize = (v?: string | null) => String(v || '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

export function fmtDate(d?: string | Date | null, fallback = '—') {
  if (!d) return fallback;
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return fallback;
  return x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function fmtDateTime(d?: string | Date | null) {
  if (!d) return '—';
  const x = new Date(d);
  return `${x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${x.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
}

export function money(n?: number | null, currency = 'AED', digits = 0) {
  const v = Number(n) || 0;
  return `${currency} ${v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/** yyyy-mm-dd for <input type="date"> */
export const dateInput = (d?: string | Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : '');

export const daysUntil = (d?: string | Date | null) => (d ? Math.ceil((new Date(d).getTime() - Date.now()) / 86_400_000) : null);

export const fullName = (e?: { firstName?: string | null; lastName?: string | null } | null) => `${e?.firstName || ''} ${e?.lastName || ''}`.trim();

export const errMsg = (e: any, fallback = 'Something went wrong') => e?.response?.data?.error || fallback;

// ─── Pills & chips ───────────────────────────────────────────────────────────

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  ON_LEAVE: 'bg-amber-50 text-amber-700 ring-amber-200',
  INACTIVE: 'bg-gray-100 text-gray-600 ring-gray-200',
  TERMINATED: 'bg-red-50 text-red-700 ring-red-200',
  RESIGNED: 'bg-slate-100 text-slate-700 ring-slate-200',
};

export function StatusPill({ status, className = '' }: { status: string; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset ${STATUS_STYLE[status] || 'bg-gray-100 text-gray-600 ring-gray-200'} ${className}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {humanize(status)}
    </span>
  );
}

export function TypePill({ type }: { type?: string | null }) {
  const internal = type === 'INTERNAL';
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${internal ? 'bg-primary-50 text-primary-600' : 'bg-amber-50 text-amber-700'}`}>
      {internal ? 'Internal' : 'Outsourced'}
    </span>
  );
}

export function ComplianceBadge({ score, size = 'sm' }: { score: number | null | undefined; size?: 'sm' | 'lg' }) {
  const s = score ?? 0;
  const tone = s >= 100 ? 'text-emerald-700 bg-emerald-50 ring-emerald-200' : s >= 70 ? 'text-amber-700 bg-amber-50 ring-amber-200' : 'text-red-700 bg-red-50 ring-red-200';
  if (size === 'lg') {
    const r = 22, c = 2 * Math.PI * r;
    const stroke = s >= 100 ? '#1F8A57' : s >= 70 ? '#C3A16A' : '#D23A4C';
    return (
      <div className="relative h-14 w-14 shrink-0" title={`Compliance ${s}%`}>
        <svg viewBox="0 0 56 56" className="h-14 w-14 -rotate-90">
          <circle cx="28" cy="28" r={r} fill="none" stroke="#EEF1F4" strokeWidth="6" />
          <circle cx="28" cy="28" r={r} fill="none" stroke={stroke} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(s / 100) * c} ${c}`} />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          <span className="text-sm font-bold text-gray-900">{s}%</span>
          <span className="text-[8px] font-semibold uppercase tracking-wide text-gray-400">comply</span>
        </div>
      </div>
    );
  }
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset ${tone}`}>{s}%</span>;
}

export type DocState = 'valid' | 'expiring' | 'expired' | 'missing' | 'pending' | 'renewal';

export const DOC_STATE_STYLE: Record<DocState, { label: string; chip: string; cell: string }> = {
  valid: { label: 'Valid', chip: 'bg-emerald-50 text-emerald-700 ring-emerald-200', cell: 'bg-emerald-50 text-emerald-800 border-emerald-100' },
  expiring: { label: 'Expiring', chip: 'bg-amber-50 text-amber-800 ring-amber-200', cell: 'bg-amber-50 text-amber-800 border-amber-200' },
  expired: { label: 'Expired', chip: 'bg-red-50 text-red-700 ring-red-200', cell: 'bg-red-50 text-red-700 border-red-200' },
  missing: { label: 'Missing', chip: 'bg-gray-100 text-gray-500 ring-gray-200', cell: 'bg-gray-50 text-gray-400 border-dashed border-gray-200' },
  pending: { label: 'To verify', chip: 'bg-sky-50 text-sky-700 ring-sky-200', cell: 'bg-sky-50 text-sky-700 border-sky-100' },
  renewal: { label: 'Renewing', chip: 'bg-indigo-50 text-indigo-700 ring-indigo-200', cell: 'bg-indigo-50 text-indigo-700 border-indigo-100' },
};

export function DocStateChip({ state, daysLeft }: { state: DocState; daysLeft?: number | null }) {
  const st = DOC_STATE_STYLE[state] || DOC_STATE_STYLE.missing;
  let text = st.label;
  if (state === 'expiring' && daysLeft !== null && daysLeft !== undefined) text = `${daysLeft}d left`;
  if (state === 'expired' && daysLeft !== null && daysLeft !== undefined) text = `Expired ${Math.abs(daysLeft)}d ago`;
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ring-inset ${st.chip}`}>{text}</span>;
}

/** Expiry state of a single date (no "missing"). */
export function expiryState(d?: string | Date | null, expiringDays = 30): DocState | null {
  const left = daysUntil(d);
  if (left === null) return null;
  if (left < 0) return 'expired';
  if (left <= expiringDays) return 'expiring';
  return 'valid';
}

const DOC_STATUS_STYLE: Record<string, string> = {
  VALID: 'bg-emerald-50 text-emerald-700',
  PENDING_VERIFICATION: 'bg-sky-50 text-sky-700',
  RENEWAL_IN_PROGRESS: 'bg-indigo-50 text-indigo-700',
  REJECTED: 'bg-red-50 text-red-700',
  SUPERSEDED: 'bg-gray-100 text-gray-500',
};

export function DocStatusPill({ status }: { status: string }) {
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${DOC_STATUS_STYLE[status] || 'bg-gray-100 text-gray-500'}`}>{status === 'PENDING_VERIFICATION' ? 'To verify' : humanize(status)}</span>;
}

// ─── Layout ──────────────────────────────────────────────────────────────────

export function Card({ title, icon: Icon, action, children, className = '', bodyClass = 'p-5' }: {
  title?: ReactNode; icon?: any; action?: ReactNode; children: ReactNode; className?: string; bodyClass?: string;
}) {
  return (
    <div className={`rounded-2xl border border-gray-100 bg-white shadow-sm ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 border-b border-gray-50 px-5 py-3.5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-gray-900">
            {Icon && <Icon size={15} className="text-amber-600" />}
            {title}
          </h3>
          {action}
        </div>
      )}
      <div className={bodyClass}>{children}</div>
    </div>
  );
}

export function Kpi({ label, value, sub, icon: Icon, tone = 'navy', onClick, active }: {
  label: string; value: ReactNode; sub?: ReactNode; icon?: any; tone?: 'navy' | 'gold' | 'green' | 'red' | 'slate'; onClick?: () => void; active?: boolean;
}) {
  const tones: Record<string, string> = {
    navy: 'bg-primary-50 text-primary-500', gold: 'bg-amber-50 text-amber-600', green: 'bg-emerald-50 text-emerald-600',
    red: 'bg-red-50 text-red-600', slate: 'bg-slate-100 text-slate-500',
  };
  const Tag: any = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick}
      className={`rounded-2xl border bg-white p-4 text-left shadow-sm transition ${active ? 'border-primary-300 ring-2 ring-primary-400/20' : 'border-gray-100'} ${onClick ? 'hover:border-primary-200 hover:shadow' : ''}`}>
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">{label}</p>
        {Icon && <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${tones[tone]}`}><Icon size={15} /></span>}
      </div>
      <p className="text-2xl font-bold tracking-tight text-gray-900">{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-gray-400">{sub}</p>}
    </Tag>
  );
}

export function Field({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">{label}</dt>
      <dd className={`mt-0.5 truncate text-sm text-gray-800 ${mono ? 'font-mono text-[13px]' : ''}`}>{value === null || value === undefined || value === '' ? <span className="text-gray-300">—</span> : value}</dd>
    </div>
  );
}

export function Empty({ icon: Icon, title, hint, action }: { icon?: any; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white/60 px-6 py-10 text-center">
      {Icon && <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-50 text-amber-600"><Icon size={20} /></span>}
      <p className="text-sm font-semibold text-gray-700">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-xs text-gray-400">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Section loader (kept for existing callers; prefer the skeletons in '@/components/ui/Loaders'). */
export function Spinner() {
  return <InlineLoader className="h-64" />;
}

export function Avatar({ photo, name, size = 40 }: { photo?: string | null; name: string; size?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
  const url = mediaUrl(photo);
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" style={{ width: size, height: size }} className="shrink-0 rounded-xl object-cover ring-1 ring-gray-100" />
  ) : (
    <span style={{ width: size, height: size, fontSize: Math.max(11, size / 2.8) }}
      className="flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary-400 to-primary-600 font-bold text-white">
      {initials}
    </span>
  );
}

export const btn = {
  primary: 'inline-flex items-center gap-1.5 rounded-xl bg-primary-400 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-primary-500 disabled:opacity-60',
  gold: 'inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-600 disabled:opacity-60',
  ghost: 'inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm font-semibold text-gray-600 transition hover:bg-gray-50 disabled:opacity-60',
  danger: 'inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3.5 py-2 text-sm font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-60',
  icon: 'inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition hover:bg-gray-100 hover:text-gray-700',
};

export const inputSm = 'w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm focus:border-primary-400 focus:outline-none focus:ring-2 focus:ring-primary-400/30';

// ─── Files ───────────────────────────────────────────────────────────────────

/** Downloads an authenticated API file (CSV export, document) and saves it. */
export async function downloadAuthed(url: string, fallbackName = 'download', params?: Record<string, any>) {
  try {
    const res = await api.get(url, { responseType: 'blob', params });
    const name = filenameFromResponse(res, fallbackName);
    const blob = new Blob([res.data], { type: String(res.headers['content-type'] || 'application/octet-stream') });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  } catch {
    toast.error('Download failed');
  }
}

/** Opens a document inline in a new tab (fetched with the auth header). */
export async function previewDocument(id: string) {
  const win = window.open('', '_blank');
  try {
    const res = await api.get(`/documents/${id}/download`, { responseType: 'blob', params: { inline: 1 } });
    const blob = new Blob([res.data], { type: String(res.headers['content-type'] || 'application/octet-stream') });
    const href = URL.createObjectURL(blob);
    if (win) win.location.href = href; else window.open(href, '_blank');
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  } catch {
    win?.close();
    toast.error('Could not open the document');
  }
}

/** Builds and saves a CSV in the browser. */
export function saveCsv(filename: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const cell = (v: any) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '﻿' + [header.map(cell).join(','), ...rows.map((r) => r.map(cell).join(','))].join('\r\n');
  const href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = href; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
