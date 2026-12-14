'use client';
/** Shared bits of the Audit logs page (types, badges, formatting). */
import { AlertTriangle, Bot, Briefcase, Building2, CheckCircle2, Cpu, Globe, ShieldAlert, User, XCircle } from 'lucide-react';

export interface AuditRow {
  id: string;
  createdAt: string;
  actorType: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  userId: string | null;
  action: string;
  module: string;
  summary: string | null;
  entity: string | null;
  entityId: string | null;
  method: string | null;
  path: string | null;
  statusCode: number | null;
  success: boolean;
  severity: 'info' | 'warning' | 'critical' | string;
  durationMs: number | null;
  source: string | null;
}

export interface AuditDetail extends AuditRow {
  changes: AuditChange[] | null;
  newData: any;
  oldData: any;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  related: AuditRow[];
}

export interface AuditChange {
  model: string;
  op: string;
  id?: string | null;
  label?: string | null;
  count?: number;
  where?: unknown;
  fields?: { field: string; from?: unknown; to?: unknown }[];
}

export const ACTOR_TYPES = [
  { key: 'staff', label: 'Staff' },
  { key: 'candidate', label: 'Candidate' },
  { key: 'client', label: 'Company user' },
  { key: 'employee', label: 'Employee' },
  { key: 'system', label: 'System' },
  { key: 'anonymous', label: 'Anonymous' },
];

export const MODULE_LABEL: Record<string, string> = {
  auth: 'Sign-in', crm: 'CRM', finance: 'Finance', recruitment: 'Recruitment', hr: 'HR', emails: 'Emails',
  website: 'Website', team: 'Team', settings: 'Settings', ai: 'AI', reports: 'Reports', system: 'System',
  'candidate-portal': 'Candidate portal', 'company-portal': 'Company portal', 'employee-portal': 'Employee portal',
};
export const moduleLabel = (m: string) => MODULE_LABEL[m] || m.replace(/[-_]/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

const ACTOR_ICON: Record<string, typeof User> = { staff: User, candidate: Briefcase, client: Building2, employee: User, system: Cpu, anonymous: Globe };

export function actorLabel(r: Pick<AuditRow, 'actorType' | 'actorName' | 'actorEmail' | 'actorId'>) {
  if (r.actorType === 'anonymous') return r.actorEmail ? `Anonymous (${r.actorEmail})` : 'Anonymous visitor';
  return r.actorName || r.actorEmail || (r.actorType === 'system' ? 'System' : r.actorId || 'Unknown');
}

export function ActorIcon({ type, source, size = 14 }: { type: string; source?: string | null; size?: number }) {
  const Icon = source === 'ai' ? Bot : ACTOR_ICON[type] || User;
  return <Icon size={size} aria-hidden />;
}

export const actionLabel = (a: string) => a.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

export function SeverityBadge({ severity }: { severity: string }) {
  if (severity === 'critical') return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-700 border border-red-100"><ShieldAlert size={11} />Critical</span>;
  if (severity === 'warning') return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-100"><AlertTriangle size={11} />Warning</span>;
  return <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gray-50 text-gray-500 border border-gray-100">Info</span>;
}

export function StatusPill({ success, status }: { success: boolean; status: number | null }) {
  return success
    ? <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700"><CheckCircle2 size={12} />{status ? `OK ${status}` : 'OK'}</span>
    : <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600"><XCircle size={12} />{status ? `Failed ${status}` : 'Failed'}</span>;
}

export function ModuleBadge({ module }: { module: string }) {
  return <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#F7F5F0] text-[#8A6D42] border border-[#C3A16A]/30 whitespace-nowrap">{moduleLabel(module)}</span>;
}

export function timeAgo(iso: string) {
  const d = Date.now() - new Date(iso).getTime();
  const s = Math.round(d / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 7) return `${days}d ago`;
  return fullTime(iso, false);
}

export const fullTime = (iso: string, withTime = true) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', ...(withTime && { hour: '2-digit', minute: '2-digit', second: '2-digit' }) });

export function fmtValue(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'string') {
    if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return fullTime(v);
    return v;
  }
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try { return JSON.stringify(v); } catch { return String(v); }
}

/** "invoiceNo" → "Invoice no" */
export const fieldLabel = (f: string) => f.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
export const modelLabel = (m: string) => m.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
