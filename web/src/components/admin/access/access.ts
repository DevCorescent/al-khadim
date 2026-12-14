/**
 * Client helpers for the Users and Roles & Permissions pages. The permission data
 * itself lives in src/lib/permissionMatrix.ts (shared with the server).
 */
import {
  ShieldAlert, ShieldCheck, Shield, UserSearch, Users, Calculator, Eye, Sparkles, type LucideIcon,
} from 'lucide-react';
import { ROLE_PRESETS, allPermissions, type Permissions } from '@/lib/permissionMatrix';

export const GOLD = '#C3A16A';
export const NAVY = '#102638';

export interface CustomRole {
  id: string;
  name: string;
  description: string | null;
  color: string;
  permissions: Permissions;
  userCount?: number;
  createdAt?: string;
}

export interface StaffUser {
  id: string;
  name: string;
  email: string;
  role: string;
  customRole: string | null;
  permissions: Permissions | null;
  phone: string | null;
  department: string | null;
  isActive: boolean;
  lastLogin: string | null;
  createdAt: string;
}

export const SYSTEM_ROLES: { role: string; label: string; description: string; icon: LucideIcon }[] = [
  { role: 'SUPER_ADMIN', label: 'Super Admin', icon: ShieldAlert, description: 'Unrestricted access to everything, including roles and system settings' },
  { role: 'ADMIN',       label: 'Admin',       icon: ShieldCheck, description: 'Runs the whole console; cannot delete users' },
  { role: 'MANAGER',     label: 'Manager',     icon: Shield,      description: 'CRM, recruitment, interviews, leave approvals and reports' },
  { role: 'RECRUITER',   label: 'Recruiter',   icon: UserSearch,  description: 'Candidates, job orders and interviews' },
  { role: 'HR',          label: 'HR',          icon: Users,       description: 'Employees, attendance, leave and documents' },
  { role: 'ACCOUNTANT',  label: 'Accountant',  icon: Calculator,  description: 'Invoices, accounting, payroll and reports' },
  { role: 'VIEWER',      label: 'Viewer',      icon: Eye,         description: 'Read-only access to the main lists' },
];

export const systemRole = (role: string) => SYSTEM_ROLES.find((r) => r.role === role) ?? SYSTEM_ROLES[SYSTEM_ROLES.length - 1];

/** Permissions of a template: a system role key or `custom:<name>`. */
export function templatePermissions(template: string, customRoles: CustomRole[]): Permissions {
  if (template === 'SUPER_ADMIN') return allPermissions();
  if (template.startsWith('custom:')) {
    return customRoles.find((r) => r.name === template.slice(7))?.permissions ?? {};
  }
  return ROLE_PRESETS[template] ?? {};
}

export const templateOf = (u: Pick<StaffUser, 'role' | 'customRole'>) => (u.customRole ? `custom:${u.customRole}` : u.role);

/** What the server will enforce for this user (mirrors src/server/permissions.ts). */
export function effectiveOf(u: Pick<StaffUser, 'role' | 'customRole' | 'permissions'>, customRoles: CustomRole[]): Permissions {
  if (u.role === 'SUPER_ADMIN') return allPermissions();
  if (u.permissions && Object.keys(u.permissions).length) return u.permissions;
  return templatePermissions(templateOf(u), customRoles);
}

export const hasOverrides = (u: Pick<StaffUser, 'role' | 'permissions'>) =>
  u.role !== 'SUPER_ADMIN' && !!u.permissions && Object.keys(u.permissions).length > 0;

/** Display info for a user's access level. */
export function accessBadge(u: Pick<StaffUser, 'role' | 'customRole'>, customRoles: CustomRole[]) {
  if (u.customRole) {
    const r = customRoles.find((c) => c.name === u.customRole);
    return { label: u.customRole, color: r?.color || GOLD, icon: Sparkles, custom: true };
  }
  const s = systemRole(u.role);
  return { label: s.label, color: u.role === 'SUPER_ADMIN' ? GOLD : NAVY, icon: s.icon, custom: false };
}

export const apiError = (e: any, fallback = 'Something went wrong') =>
  e?.response?.data?.error || e?.response?.data?.errors?.[0]?.message || e?.message || fallback;

/** Strong random password: 14 chars, mixed classes, no look-alikes. */
export function generatePassword(len = 14) {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%&*?'];
  const all = sets.join('');
  const rand = (n: number) => {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0] % n;
  };
  const chars = sets.map((s) => s[rand(s.length)]);
  while (chars.length < len) chars.push(all[rand(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).map((n) => n[0]).join('').slice(0, 2).toUpperCase() || '?';
}

export function relativeTime(iso: string | null) {
  if (!iso) return 'Never';
  const d = Date.now() - new Date(iso).getTime();
  const m = Math.round(d / 60000);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
