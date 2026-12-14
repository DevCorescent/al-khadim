'use client';
/** Shared CRM vocabularies, formatters, lookups and small badges. */
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { Flame, Snowflake, Sun } from 'lucide-react';

export const STAGES = ['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'] as const;
export type Stage = typeof STAGES[number];
export const STAGE_LABELS: Record<string, string> = {
  LEAD: 'Lead', QUALIFIED: 'Qualified', PROPOSAL: 'Proposal Sent', NEGOTIATION: 'Negotiation', WON: 'Won', LOST: 'Lost',
};
export const STAGE_HEX: Record<string, string> = {
  LEAD: '#94a3b8', QUALIFIED: '#5F7891', PROPOSAL: '#8A6D42', NEGOTIATION: '#C3A16A', WON: '#1F8A57', LOST: '#D23A4C',
};

export const TASK_TYPES = ['CALL', 'EMAIL', 'MEETING', 'WHATSAPP', 'TASK', 'OTHER'] as const;
export const TASK_TYPE_LABELS: Record<string, string> = {
  CALL: 'Call', EMAIL: 'Email', MEETING: 'Meeting', WHATSAPP: 'WhatsApp', TASK: 'To-do', OTHER: 'Other',
};
export const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export const PRIORITY_STYLE: Record<string, string> = {
  LOW: 'bg-gray-100 text-gray-500',
  MEDIUM: 'bg-primary-50 text-primary-500',
  HIGH: 'bg-amber-100 text-amber-700',
  URGENT: 'bg-red-100 text-red-600',
};
export const TASK_STATUSES = ['OPEN', 'IN_PROGRESS', 'DONE', 'CANCELLED'] as const;
export const TASK_STATUS_LABELS: Record<string, string> = {
  OPEN: 'Open', IN_PROGRESS: 'In progress', DONE: 'Done', CANCELLED: 'Cancelled',
};
export const TASK_STATUS_STYLE: Record<string, string> = {
  OPEN: 'bg-gray-100 text-gray-600',
  IN_PROGRESS: 'bg-primary-50 text-primary-500',
  DONE: 'bg-emerald-100 text-emerald-700',
  CANCELLED: 'bg-gray-100 text-gray-400 line-through',
};

export const LIFECYCLE = ['LEAD', 'PROSPECT', 'CUSTOMER', 'INACTIVE', 'CHURNED'] as const;
export const LIFECYCLE_LABELS: Record<string, string> = {
  LEAD: 'Lead', PROSPECT: 'Prospect', CUSTOMER: 'Customer', INACTIVE: 'Inactive', CHURNED: 'Churned',
};
export const LIFECYCLE_STYLE: Record<string, string> = {
  LEAD: 'bg-gray-100 text-gray-600',
  PROSPECT: 'bg-amber-50 text-amber-700',
  CUSTOMER: 'bg-primary-50 text-primary-500',
  INACTIVE: 'bg-gray-100 text-gray-400',
  CHURNED: 'bg-red-50 text-red-500',
};
export const RATINGS = ['HOT', 'WARM', 'COLD'] as const;

export const FEE_TYPES = ['PERCENT_SALARY', 'FIXED', 'MONTHLY_RATE', 'PER_HEAD'] as const;
export const FEE_TYPE_LABELS: Record<string, string> = {
  PERCENT_SALARY: '% of annual salary', FIXED: 'Fixed fee', MONTHLY_RATE: 'Monthly rate', PER_HEAD: 'Per head',
};

/** Used when the website has no published service pages. */
export const FALLBACK_SERVICES = [
  { slug: 'recruitment', title: 'Recruitment' },
  { slug: 'manpower-outsourcing', title: 'Manpower Outsourcing' },
  { slug: 'executive-search', title: 'Executive Search' },
  { slug: 'payroll-outsourcing', title: 'Payroll Outsourcing' },
  { slug: 'pro-services', title: 'PRO & Visa Services' },
  { slug: 'hr-consulting', title: 'HR Consulting' },
];

export const fmtMoney = (n: number | null | undefined, cur = 'AED') =>
  `${cur} ${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
export const fmtCompact = (n: number | null | undefined) => {
  const v = Number(n || 0);
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 1_000) return `${(v / 1_000).toFixed(0)}k`;
  return v.toFixed(0);
};
export const fmtDate = (d?: string | Date | null) =>
  d ? new Date(d).toLocaleDateString('en-AE', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
export const fmtDateTime = (d?: string | Date | null) =>
  d ? new Date(d).toLocaleString('en-AE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

/** Value for <input type="datetime-local"> in the browser's time zone. */
export function toLocalInput(d?: string | Date | null) {
  if (!d) return '';
  const x = new Date(d);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
}
export function toDateInput(d?: string | Date | null) {
  return d ? toLocalInput(d).slice(0, 10) : '';
}

/** Staff who can own deals / be assigned tasks. */
export function useCrmUsers() {
  return useQuery({
    queryKey: ['crm-users'],
    queryFn: () => api.get('/crm/users').then(r => r.data as { id: string; name: string; email: string }[]),
    staleTime: 5 * 60_000,
  });
}

/** Service lines: published service pages, falling back to a static list. */
export function useServiceLines() {
  return useQuery({
    queryKey: ['crm-service-lines'],
    queryFn: async () => {
      try {
        const r = await api.get('/pages/services');
        const list = (Array.isArray(r.data) ? r.data : []).map((s: any) => ({ slug: s.slug, title: s.title }));
        return list.length ? list : FALLBACK_SERVICES;
      } catch {
        return FALLBACK_SERVICES;
      }
    },
    staleTime: 10 * 60_000,
  });
}

export function serviceTitle(list: { slug: string; title: string }[] | undefined, slug?: string | null) {
  if (!slug) return '';
  return list?.find(s => s.slug === slug)?.title || slug;
}

export function ScoreChip({ score, label = 'Score' }: { score?: number | null; label?: string }) {
  const s = score ?? 0;
  const style = s >= 70 ? 'bg-emerald-50 text-emerald-700 border-emerald-100'
    : s >= 40 ? 'bg-amber-50 text-amber-700 border-amber-100'
    : 'bg-gray-50 text-gray-500 border-gray-100';
  return (
    <span title={`${label} ${s}/100`} className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md border ${style}`}>
      {s}
    </span>
  );
}

export function RatingBadge({ rating }: { rating?: string | null }) {
  if (!rating) return null;
  const meta: Record<string, { icon: any; cls: string }> = {
    HOT: { icon: Flame, cls: 'bg-red-50 text-red-600' },
    WARM: { icon: Sun, cls: 'bg-amber-50 text-amber-700' },
    COLD: { icon: Snowflake, cls: 'bg-slate-100 text-slate-500' },
  };
  const m = meta[rating];
  if (!m) return null;
  const Icon = m.icon;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full ${m.cls}`}>
      <Icon size={10} /> {rating.charAt(0) + rating.slice(1).toLowerCase()}
    </span>
  );
}

export function LifecycleBadge({ stage }: { stage?: string | null }) {
  if (!stage) return null;
  return (
    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${LIFECYCLE_STYLE[stage] || 'bg-gray-100 text-gray-500'}`}>
      {LIFECYCLE_LABELS[stage] || stage}
    </span>
  );
}

/** Digits for wa.me links. */
export const waDigits = (p?: string | null) => String(p || '').replace(/[^\d]/g, '');
