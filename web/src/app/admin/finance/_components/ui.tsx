'use client';
/**
 * Shared building blocks for the accounting pages: page header, date-range picker
 * with presets, money formatting, cards, tables and states. Keep pages consistent by
 * using these rather than re-styling each report.
 */
import { ReactNode } from 'react';
import Link from 'next/link';
import { Printer } from 'lucide-react';
import { InlineLoader, Skeleton, StatSkeleton, TableSkeleton } from '@/components/ui/Loaders';
import ExportMenu from '@/components/admin/ExportMenu';
import type { ExportColumn } from '@/lib/tableExport';

/* ─── formatting ─────────────────────────────────────────────── */
export const money = (n: number | null | undefined, opts: { blankZero?: boolean; currency?: string } = {}) => {
  const v = Number(n) || 0;
  if (opts.blankZero && Math.abs(v) < 0.005) return '—';
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const withCur = opts.currency ? `${opts.currency} ${s}` : s;
  return v < -0.004 ? `(${withCur})` : withCur;
};
export const aed = (n: number | null | undefined) => money(n, { currency: 'AED' });
export const fmtDate = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—';
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const todayIso = () => isoDay(new Date());

export const SOURCE_LABELS: Record<string, string> = {
  MANUAL: 'Manual', INVOICE: 'Invoice', PAYMENT: 'Receipt', CREDIT_NOTE: 'Credit note', EXPENSE: 'Expense',
  EXPENSE_PAYMENT: 'Expense payment', PAYROLL: 'Payroll', PAYROLL_PAYMENT: 'Salary payment', BANK: 'Bank',
  OPENING: 'Opening balance', REVERSAL: 'Reversal',
};
export const TYPE_LABELS: Record<string, string> = { ASSET: 'Assets', LIABILITY: 'Liabilities', EQUITY: 'Equity', INCOME: 'Income', EXPENSE: 'Expenses' };
export const TYPE_ORDER = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'];

/* ─── date ranges ───────────────────────────────────────────── */
export type Range = { from: string; to: string };
export function presetRange(key: string, fyStartMonth = 1): Range {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const d = (yy: number, mm: number, dd: number) => isoDay(new Date(Date.UTC(yy, mm, dd)));
  switch (key) {
    case 'this-month': return { from: d(y, m, 1), to: d(y, m + 1, 0) };
    case 'last-month': return { from: d(y, m - 1, 1), to: d(y, m, 0) };
    case 'this-quarter': { const q = Math.floor(m / 3) * 3; return { from: d(y, q, 1), to: d(y, q + 3, 0) }; }
    case 'last-quarter': { const q = Math.floor(m / 3) * 3 - 3; return { from: d(y, q, 1), to: d(y, q + 3, 0) }; }
    case 'last-year': return { from: d(y - 1, 0, 1), to: d(y - 1, 11, 31) };
    case 'this-fy': {
      const s = fyStartMonth - 1;
      const fy = m >= s ? y : y - 1;
      return { from: d(fy, s, 1), to: d(fy + 1, s, 0) };
    }
    case 'this-year':
    default: return { from: d(y, 0, 1), to: d(y, 11, 31) };
  }
}
const PRESETS = [
  ['this-month', 'This month'], ['last-month', 'Last month'], ['this-quarter', 'This quarter'],
  ['last-quarter', 'Last quarter'], ['this-year', 'This year'], ['last-year', 'Last year'],
];

export function DateRangeBar({ value, onChange, children }: { value: Range; onChange: (r: Range) => void; children?: ReactNode }) {
  return (
    <div data-tour="finance-date-range" className="flex flex-wrap items-end gap-2 print:hidden">
      <div>
        <label className="block text-[11px] font-semibold text-gray-400 mb-1">From</label>
        <input type="date" value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-primary-400/30" />
      </div>
      <div>
        <label className="block text-[11px] font-semibold text-gray-400 mb-1">To</label>
        <input type="date" value={value.to} onChange={(e) => onChange({ ...value, to: e.target.value })}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-primary-400/30" />
      </div>
      <select onChange={(e) => e.target.value && onChange(presetRange(e.target.value))} value=""
        className="text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none">
        <option value="">Quick range…</option>
        {PRESETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      {children}
    </div>
  );
}

export function AsOfBar({ value, onChange, children }: { value: string; onChange: (v: string) => void; children?: ReactNode }) {
  return (
    <div data-tour="finance-as-of" className="flex flex-wrap items-end gap-2 print:hidden">
      <div>
        <label className="block text-[11px] font-semibold text-gray-400 mb-1">As of</label>
        <input type="date" value={value} onChange={(e) => onChange(e.target.value)}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-primary-400/30" />
      </div>
      {children}
    </div>
  );
}

/* ─── layout ────────────────────────────────────────────────── */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 tracking-tight">{title}</h1>
        {subtitle && <p className="text-xs text-gray-400 mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div data-tour="finance-page-actions" className="flex flex-wrap items-center gap-2 print:hidden">{actions}</div>}
    </div>
  );
}

export function ReportExport({ columns, rows, filename, title }: { columns: ExportColumn[]; rows: any[]; filename: string; title?: string }) {
  return <ExportMenu columns={columns} data={rows} filename={filename} title={title} disabled={!rows.length} />;
}

export function PrintButton() {
  return (
    <button data-tour="finance-print" onClick={() => window.print()}
      className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 border border-gray-200 bg-white px-3 py-2 rounded-xl hover:bg-gray-50 transition-colors">
      <Printer size={13} /> Print
    </button>
  );
}

export function Card({ children, className = '', title, actions }: { children: ReactNode; className?: string; title?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={`bg-white rounded-2xl border border-gray-100 shadow-sm ${className}`}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-2 px-5 pt-4 pb-3 border-b border-gray-50">
          <div className="text-sm font-bold text-gray-800">{title}</div>
          {actions}
        </div>
      )}
      {children}
    </div>
  );
}

export function Stat({ label, value, tone = 'default', sub }: { label: string; value: ReactNode; tone?: 'default' | 'good' | 'bad' | 'gold'; sub?: ReactNode }) {
  const color = tone === 'good' ? 'text-emerald-600' : tone === 'bad' ? 'text-red-500' : tone === 'gold' ? 'text-amber-600' : 'text-gray-900';
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">{label}</p>
      <p className={`text-lg font-black mt-1 ${color}`}>{value}</p>
      {sub && <p className="text-[11px] text-gray-400 mt-0.5">{sub}</p>}
    </div>
  );
}

/**
 * Loading placeholder for finance screens.
 *  - table  (default): rows shaped like a list, borderless so it sits inside a Card
 *  - report: KPI cards + chart/table block, for statements and reports
 *  - panel : compact spinner for drawers, dropdowns and small panels
 */
export function Loading({ variant = 'table', rows = 6, label }: { variant?: 'table' | 'report' | 'panel'; rows?: number; label?: string }) {
  if (variant === 'panel') return <InlineLoader label={label} />;
  if (variant === 'report') {
    return (
      <div role="status" aria-label={label || 'Loading report'} className="space-y-5">
        <StatSkeleton />
        <Skeleton className="h-56 rounded-2xl" />
        <TableSkeleton rows={rows} cols={4} />
      </div>
    );
  }
  return <TableSkeleton rows={rows} className="border-0 rounded-none" />;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="text-center py-14 text-sm text-gray-400">{children}</div>;
}

export function ErrorBox({ error }: { error: any }) {
  const msg = error?.response?.data?.error || error?.message || 'Something went wrong';
  return <div className="rounded-xl border border-red-100 bg-red-50 text-red-600 text-sm px-4 py-3">{msg}</div>;
}

/** Table header cell / cell classes used across reports. */
export const th = 'px-4 py-2.5 text-[11px] font-bold text-gray-400 uppercase tracking-wide whitespace-nowrap';
export const td = 'px-4 py-2.5 text-sm';
export const num = 'text-right tabular-nums whitespace-nowrap';

export function AccountLink({ id, code, name, from, to }: { id: string; code?: string; name: string; from?: string; to?: string }) {
  const qs = new URLSearchParams({ accountId: id, ...(from && { from }), ...(to && { to }) });
  return (
    <Link href={`/admin/finance/ledger?${qs}`} className="hover:text-primary-500 hover:underline">
      {code && <span className="font-mono text-xs text-gray-400 mr-2">{code}</span>}
      {name}
    </Link>
  );
}
