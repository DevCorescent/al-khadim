// Shared "create/do" shortcuts used by the dashboard quick actions and the global search.
import {
  Briefcase, Building2, ClipboardCheck, FilePlus2, Handshake, ListTodo, Receipt, Send, UserCheck, UserPlus,
  CalendarPlus, Wallet, Megaphone,
} from 'lucide-react';
import { canViewPath, hasPermission, moduleForPath, type PermissionSubject } from './permissions';

export type QuickAction = { label: string; href: string; icon: typeof Send; keywords: string; dashboard?: boolean };

export const QUICK_ACTIONS: QuickAction[] = [
  { label: 'New invoice', href: '/admin/crm/invoices/new', icon: FilePlus2, keywords: 'create invoice bill quotation proforma', dashboard: true },
  { label: 'Add candidate', href: '/admin/candidates?new=1', icon: UserPlus, keywords: 'create candidate cv applicant', dashboard: true },
  { label: 'New job order', href: '/admin/jobs?new=1', icon: Briefcase, keywords: 'create job vacancy position requirement', dashboard: true },
  { label: 'New deal', href: '/admin/crm/deals?new=1', icon: Handshake, keywords: 'create deal opportunity pipeline sale', dashboard: true },
  { label: 'Add client', href: '/admin/crm?new=1', icon: Building2, keywords: 'create client company customer account', dashboard: true },
  { label: 'Add employee', href: '/admin/employees/new', icon: UserCheck, keywords: 'create employee staff onboard hire', dashboard: true },
  { label: 'Mark attendance', href: '/admin/attendance', icon: ClipboardCheck, keywords: 'attendance register present absent', dashboard: true },
  { label: 'Record expense', href: '/admin/finance/expenses/new', icon: Receipt, keywords: 'create expense bill cost spend', dashboard: true },
  { label: 'New task', href: '/admin/crm/tasks', icon: ListTodo, keywords: 'create task follow up reminder todo', dashboard: true },
  { label: 'Email campaign', href: '/admin/emails/campaigns/new', icon: Send, keywords: 'create email campaign newsletter bulk mail', dashboard: true },
  { label: 'Schedule interview', href: '/admin/interviews', icon: CalendarPlus, keywords: 'interview schedule meeting candidate' },
  { label: 'Record payment', href: '/admin/finance/ar-aging', icon: Wallet, keywords: 'payment receive collect invoice paid' },
  { label: 'New journal entry', href: '/admin/finance/journal/new', icon: FilePlus2, keywords: 'journal entry accounting ledger' },
  { label: 'New email automation', href: '/admin/emails/automations/new', icon: Megaphone, keywords: 'automation workflow trigger email' },
];

/**
 * Whether `user` may use a quick action: it must be able to open the target page and
 * hold `create` on that page's module (every quick action creates or records something).
 */
export function canUseQuickAction(user: PermissionSubject | null | undefined, action: QuickAction): boolean {
  const path = action.href.split('?')[0];
  if (!canViewPath(user, path)) return false;
  const mod = moduleForPath(path);
  return !mod || hasPermission(user, mod, 'create');
}
