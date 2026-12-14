'use client';
/**
 * Shared UI for the time & attendance, leave and timesheet pages
 * (also reusable by the Employee Self-Service portal).
 */
import { useQuery } from '@tanstack/react-query';
import type { AxiosResponse } from 'axios';
import api from '@/lib/api';
import { saveResponseAsFile } from '@/lib/fileDownload';
import type { LucideIcon } from 'lucide-react';
import { InlineLoader } from '@/components/ui/Loaders';

export interface Lookups {
  shifts: { id: string; name: string; startTime: string; endTime: string; isDefault: boolean; workDays: number[] }[];
  departments: string[];
  clients: { id: string; companyName: string }[];
  policies: { code: string; name: string; color: string | null; paid: boolean; daysPerYear: number; requiresDocument: boolean; gender: string | null }[];
  today: string;
}

export function useTimeLookups() {
  return useQuery<Lookups>({
    queryKey: ['time-lookups'],
    queryFn: () => api.get('/attendance/lookups').then((r) => r.data),
    staleTime: 60_000,
  });
}

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const fmtDay = (key?: string | null, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  key ? new Date(`${String(key).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' }) : '—';

export const fmtHours = (h?: number | null) => (h || h === 0 ? `${Math.round(h * 100) / 100}h` : '—');

export function todayLocal(): string {
  // UAE local day (UTC+4) so the default matches the server.
  return new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10);
}

export function addDaysKey(key: string, n: number) {
  return new Date(new Date(`${key}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
}

export const apiError = (e: any, fallback = 'Something went wrong') => e?.response?.data?.error || e?.message || fallback;

/* ─── Status palettes ───────────────────────────────────────── */

export const ATT_STATUS: Record<string, { label: string; cls: string; cell: string }> = {
  PRESENT: { label: 'Present', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200', cell: 'bg-emerald-100 text-emerald-800' },
  LATE: { label: 'Late', cls: 'bg-amber-50 text-amber-700 ring-amber-200', cell: 'bg-amber-100 text-amber-800' },
  HALF_DAY: { label: 'Half day', cls: 'bg-orange-50 text-orange-700 ring-orange-200', cell: 'bg-orange-100 text-orange-800' },
  REMOTE: { label: 'Remote', cls: 'bg-sky-50 text-sky-700 ring-sky-200', cell: 'bg-sky-100 text-sky-800' },
  ABSENT: { label: 'Absent', cls: 'bg-red-50 text-red-600 ring-red-200', cell: 'bg-red-100 text-red-700' },
  ON_LEAVE: { label: 'On leave', cls: 'bg-violet-50 text-violet-700 ring-violet-200', cell: 'bg-violet-100 text-violet-800' },
  HOLIDAY: { label: 'Holiday', cls: 'bg-primary-50 text-primary-600 ring-primary-100', cell: 'bg-primary-50 text-primary-500' },
  WEEKEND: { label: 'Weekend', cls: 'bg-gray-50 text-gray-500 ring-gray-200', cell: 'bg-gray-50 text-gray-400' },
  NOT_MARKED: { label: 'Not marked', cls: 'bg-white text-gray-400 ring-gray-200 ring-dashed', cell: 'bg-white text-gray-300' },
};

export const TS_STATUS: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: 'Draft', cls: 'bg-gray-100 text-gray-600 ring-gray-200' },
  SUBMITTED: { label: 'Submitted', cls: 'bg-sky-50 text-sky-700 ring-sky-200' },
  CLIENT_APPROVED: { label: 'Client approved', cls: 'bg-amber-50 text-amber-700 ring-amber-200' },
  APPROVED: { label: 'Approved', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  REJECTED: { label: 'Rejected', cls: 'bg-red-50 text-red-600 ring-red-200' },
  INVOICED: { label: 'Invoiced', cls: 'bg-primary-50 text-primary-600 ring-primary-100' },
};

export const LEAVE_STATUS: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'Pending', cls: 'bg-amber-50 text-amber-700 ring-amber-200' },
  APPROVED: { label: 'Approved', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  REJECTED: { label: 'Rejected', cls: 'bg-red-50 text-red-600 ring-red-200' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-gray-100 text-gray-500 ring-gray-200' },
};

export function Pill({ map, value }: { map: Record<string, { label: string; cls: string }>; value: string }) {
  const s = map[value] || { label: value, cls: 'bg-gray-100 text-gray-600 ring-gray-200' };
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${s.cls}`}>{s.label}</span>;
}

/* ─── Layout bits ───────────────────────────────────────────── */

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between mb-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 tracking-tight">{title}</h1>
        {subtitle && <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Kpi({ label, value, icon: Icon, tone = '#102638', active, onClick, hint }: {
  label: string; value: React.ReactNode; icon?: LucideIcon; tone?: string; active?: boolean; onClick?: () => void; hint?: string;
}) {
  const Cmp: any = onClick ? 'button' : 'div';
  return (
    <Cmp onClick={onClick} title={hint}
      className={`text-left bg-white rounded-2xl border p-4 shadow-sm transition-all ${active ? 'border-primary-300 ring-2 ring-primary-100' : 'border-gray-100'} ${onClick ? 'hover:border-gray-300' : ''}`}>
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">{label}</p>
        {Icon && (
          <span className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: tone + '14' }}>
            <Icon size={14} style={{ color: tone }} />
          </span>
        )}
      </div>
      <p className="text-2xl font-bold text-gray-900 tracking-tight mt-1">{value}</p>
    </Cmp>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, tour }: { tabs: { key: T; label: string; icon?: LucideIcon; count?: number }[]; value: T; onChange: (k: T) => void; /** Guided-tour id: container gets data-tour={tour}, each tab data-tour={`${tour}-${key}`} */ tour?: string }) {
  return (
    <div data-tour={tour} className="inline-flex flex-wrap gap-1 rounded-2xl bg-white/80 border border-gray-100 p-1 shadow-sm mb-4">
      {tabs.map(({ key, label, icon: Icon, count }) => (
        <button key={key} data-tour={tour ? `${tour}-${key}` : undefined} onClick={() => onChange(key)}
          className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-semibold transition-all ${
            value === key ? 'bg-primary-400 text-white shadow-sm' : 'text-gray-500 hover:text-gray-900 hover:bg-gray-50'}`}>
          {Icon && <Icon size={14} />}
          {label}
          {count !== undefined && count > 0 && (
            <span className={`ml-0.5 rounded-full px-1.5 text-[10px] ${value === key ? 'bg-white/20' : 'bg-amber-100 text-amber-700'}`}>{count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

export const selectCls = 'text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-primary-400/20';
export const inputCls = 'text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-primary-400/20';
export const btnPrimary = 'inline-flex items-center gap-1.5 bg-primary-400 hover:bg-primary-500 disabled:opacity-50 text-white font-semibold text-sm px-4 py-2 rounded-xl shadow-sm transition-colors';
export const btnGold = 'inline-flex items-center gap-1.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-semibold text-sm px-4 py-2 rounded-xl shadow-sm transition-colors';
export const btnGhost = 'inline-flex items-center gap-1.5 border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-50 text-gray-700 font-semibold text-sm px-3.5 py-2 rounded-xl transition-colors';
export const card = 'bg-white rounded-2xl border border-gray-100 shadow-sm';

export function Empty({ icon: Icon, title, text, children }: { icon: LucideIcon; title: string; text?: string; children?: React.ReactNode }) {
  return (
    <div className={`${card} p-12 text-center`}>
      <div className="w-12 h-12 rounded-2xl bg-amber-50 flex items-center justify-center mx-auto mb-3"><Icon size={22} className="text-amber-500" /></div>
      <p className="font-semibold text-gray-800">{title}</p>
      {text && <p className="text-sm text-gray-500 mt-1 max-w-md mx-auto">{text}</p>}
      {children && <div className="mt-4 flex justify-center gap-2">{children}</div>}
    </div>
  );
}

/** Section loader (kept for existing callers; prefer the skeletons in '@/components/ui/Loaders'). */
export function Spinner() {
  return <InlineLoader className="py-16" />;
}

/** Downloads an authenticated file (CSV) from the staff API. */
export async function downloadFrom(path: string, fallback: string) {
  const res: AxiosResponse = await api.get(path, { responseType: 'blob' });
  saveResponseAsFile(res, fallback);
}

/** Opens an authenticated HTML document (printable timesheet) in a new window. */
export async function openHtml(get: () => Promise<AxiosResponse<string>>) {
  const win = window.open('', '_blank', 'width=1000,height=800');
  const res = await get();
  if (!win) return;
  win.document.open();
  win.document.write(res.data);
  win.document.close();
}

export function MonthPicker({ month, year, onChange }: { month: number; year: number; onChange: (m: number, y: number) => void }) {
  const shift = (n: number) => {
    const d = new Date(Date.UTC(year, month - 1 + n, 1));
    onChange(d.getUTCMonth() + 1, d.getUTCFullYear());
  };
  return (
    <div className="inline-flex items-center rounded-xl border border-gray-200 bg-white">
      <button onClick={() => shift(-1)} className="px-2.5 py-2 text-gray-500 hover:text-gray-900" aria-label="Previous month">‹</button>
      <span className="px-2 text-sm font-semibold text-gray-800 min-w-[120px] text-center">{MONTHS[month - 1]} {year}</span>
      <button onClick={() => shift(1)} className="px-2.5 py-2 text-gray-500 hover:text-gray-900" aria-label="Next month">›</button>
    </div>
  );
}

/** Searchable employee picker backed by /api/shifts/employees (attendance permission). */
export function useEmployeeOptions(enabled = true) {
  return useQuery<{ id: string; employeeId: string; firstName: string; lastName: string; designation: string; department: string | null; shiftId: string | null; shift: { id: string; name: string } | null }[]>({
    queryKey: ['time-employees'],
    queryFn: () => api.get('/shifts/employees').then((r) => r.data),
    enabled,
    staleTime: 60_000,
  });
}
