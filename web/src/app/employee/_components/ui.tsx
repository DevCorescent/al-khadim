'use client';
/**
 * Shared building blocks for the Employee Self-Service portal.
 * Palette: Navy #102638 · Gold #C3A16A · Ivory #F7F5F0 · White — nothing else.
 */
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import { Skeleton, Spinner as Ring } from '@/components/ui/Loaders';

export const NAVY = '#102638';
export const GOLD = '#C3A16A';
export const IVORY = '#F7F5F0';

export const input =
  'w-full rounded-xl border border-[#102638]/15 bg-white px-4 py-3 text-[15px] text-[#102638] placeholder:text-[#102638]/35 focus:border-[#C3A16A] focus:outline-none focus:ring-2 focus:ring-[#C3A16A]/30 disabled:opacity-60';
export const label = 'mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#102638]/60';
export const btnPrimary =
  'inline-flex items-center justify-center gap-2 rounded-full bg-[#102638] px-5 py-3 text-sm font-semibold text-white shadow-[0_10px_24px_-12px_rgba(16,38,56,0.7)] transition active:scale-[0.98] hover:bg-[#0b1b29] disabled:opacity-50 disabled:active:scale-100';
export const btnGold =
  'inline-flex items-center justify-center gap-2 rounded-full bg-[#C3A16A] px-5 py-3 text-sm font-semibold text-[#102638] shadow-[0_10px_24px_-12px_rgba(195,161,106,0.9)] transition active:scale-[0.98] hover:brightness-105 disabled:opacity-50';
export const btnGhost =
  'inline-flex items-center justify-center gap-2 rounded-full border border-[#102638]/15 bg-white px-4 py-2.5 text-sm font-semibold text-[#102638] transition hover:border-[#102638]/30 active:scale-[0.98] disabled:opacity-50';

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-3xl border border-[#102638]/[0.07] bg-white p-5 shadow-[0_18px_40px_-30px_rgba(16,38,56,0.55)] ${className}`}>{children}</div>;
}

export function PageHeader({ title, subtitle, back, action }: { title: string; subtitle?: ReactNode; back?: string; action?: ReactNode }) {
  return (
    <div className="mb-5 flex items-start gap-3">
      {back && (
        <Link href={back} className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[#102638]/10 bg-white text-[#102638]">
          <ChevronLeft size={18} />
        </Link>
      )}
      <div className="min-w-0 flex-1">
        <h1 className="text-[22px] font-bold tracking-tight text-[#102638]">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-[#102638]/55">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h2 className="text-[13px] font-bold uppercase tracking-[0.12em] text-[#102638]/55">{children}</h2>
      {action}
    </div>
  );
}

type Tone = 'navy' | 'gold' | 'solid' | 'muted' | 'alert';
const TONES: Record<Tone, string> = {
  navy: 'bg-[#102638]/[0.07] text-[#102638]',
  gold: 'bg-[#C3A16A]/20 text-[#7a5f30]',
  solid: 'bg-[#102638] text-white',
  muted: 'bg-[#F7F5F0] text-[#102638]/55 ring-1 ring-[#102638]/10',
  alert: 'bg-[#C3A16A] text-[#102638]',
};
export function Pill({ children, tone = 'navy', className = '' }: { children: ReactNode; tone?: Tone; className?: string }) {
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold ${TONES[tone]} ${className}`}>{children}</span>;
}

/** Tone for a workflow status (leave, timesheet, payroll, document). */
export function statusTone(s?: string | null): Tone {
  switch (s) {
    case 'APPROVED': case 'PAID': case 'VALID': case 'CLIENT_APPROVED': case 'INVOICED': case 'PRESENT': return 'solid';
    case 'PENDING': case 'SUBMITTED': case 'PENDING_VERIFICATION': case 'LATE': case 'HALF_DAY': case 'RENEWAL_IN_PROGRESS': return 'gold';
    case 'REJECTED': case 'ABSENT': return 'alert';
    case 'CANCELLED': case 'SUPERSEDED': case 'WEEKEND': case 'HOLIDAY': return 'muted';
    default: return 'navy';
  }
}
export const humanize = (v?: string | null) => String(v || '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
export function StatusPill({ status }: { status?: string | null }) {
  return <Pill tone={statusTone(status)}>{humanize(status)}</Pill>;
}

export function Spinner({ className = '' }: { className?: string }) {
  return <div className={`flex justify-center py-12 ${className}`}><Ring size={22} /></div>;
}

/** Placeholder rows shaped like the portal's list cards (leave, payslips, timesheets…). */
export function RowsSkeleton({ rows = 4, className = '' }: { rows?: number; className?: string }) {
  return (
    <div role="status" aria-label="Loading" className={`space-y-2 ${className}`}>
      {Array.from({ length: rows }, (_, i) => (
        <Card key={i} className="flex items-center gap-3 py-3.5">
          <Skeleton className="h-10 w-10 shrink-0 rounded-2xl" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-3.5" style={{ width: `${50 + ((i * 17) % 30)}%` }} />
            <Skeleton className="h-2.5 w-1/3" />
          </div>
          <Skeleton className="h-5 w-16 shrink-0 rounded-full" />
        </Card>
      ))}
    </div>
  );
}

/** Placeholder stat tiles (balances, monthly totals). */
export function TilesSkeleton({ count = 4, className = 'grid-cols-2 sm:grid-cols-3' }: { count?: number; className?: string }) {
  return (
    <div aria-hidden className={`grid gap-2 ${className}`}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="space-y-2 rounded-2xl border border-[#102638]/[0.06] bg-white px-3 py-3">
          <Skeleton className="h-2.5 w-16" />
          <Skeleton className="h-5 w-10" />
        </div>
      ))}
    </div>
  );
}

export function Empty({ icon: Icon, title, hint }: { icon: any; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center py-10 text-center">
      <div className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-[#F7F5F0] text-[#C3A16A]"><Icon size={22} /></div>
      <p className="text-sm font-semibold text-[#102638]">{title}</p>
      {hint && <p className="mt-1 max-w-xs text-xs text-[#102638]/50">{hint}</p>}
    </div>
  );
}

const TZ = 'Asia/Dubai';
export const fmtDate = (d?: string | Date | null, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) => {
  if (!d) return '—';
  // Day keys ("2026-12-09") are calendar days — format them without shifting zones.
  const x = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00Z`) : new Date(d);
  return Number.isNaN(x.getTime()) ? '—' : x.toLocaleDateString('en-GB', { ...opts, timeZone: TZ });
};
export const fmtTime = (d?: string | Date | null) =>
  d ? new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }) : '—';
export const money = (n?: number | null, cur = 'AED') =>
  `${cur} ${(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Today's calendar day in the UAE as YYYY-MM-DD. */
export const todayKey = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
