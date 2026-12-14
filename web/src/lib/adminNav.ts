'use client';
// Admin navigation: single source for the sidebar and the global search.
import {
  LayoutDashboard, Users, Briefcase, UserCheck, Calendar,
  Building2, FileText, BarChart3, Settings, LogOut,
  ChevronDown, ChevronsLeft, ChevronsRight, Clock, DollarSign, Globe,
  ClipboardList, Bell, UserPlus, Palette, X, Shield, Mail, Share2, TrendingUp,
  Receipt, Landmark, PieChart, Bot, UserCog, ClipboardCheck, LayoutTemplate,
  Gauge, ListTodo, BookOpen, Repeat, LineChart, Hourglass, Workflow, MailX, Send,
  ShieldCheck, CalendarClock, Timer, ScrollText, Package,
  Search, PanelLeftClose, PanelLeftOpen, History, ServerCog, Inbox, Plug,
} from 'lucide-react';

export type NavChild = { label: string; href: string; icon: typeof Users };
export type NavItem = { label: string; icon: typeof Users; href?: string; children?: NavChild[] };

export const navItems: NavItem[] = [
  { label: 'Dashboard', href: '/admin', icon: LayoutDashboard },
  // Opens the standalone mail window (/mail) instead of navigating; see AdminSidebar.
  { label: 'Mail', href: '/mail', icon: Inbox },
  {
    label: 'CRM', icon: Building2, children: [
      { label: 'Dashboard',  href: '/admin/crm/dashboard',  icon: Gauge },
      { label: 'Deals',      href: '/admin/crm/deals',      icon: TrendingUp },
      { label: 'Clients',    href: '/admin/crm',            icon: Building2 },
      { label: 'Tasks',      href: '/admin/crm/tasks',      icon: ListTodo },
      { label: 'Enquiries',  href: '/admin/crm/enquiries',  icon: ClipboardList },
    ],
  },
  {
    label: 'Finance', icon: DollarSign, children: [
      { label: 'Overview',     href: '/admin/finance',             icon: DollarSign },
      { label: 'Invoices',     href: '/admin/crm/invoices',        icon: FileText },
      { label: 'Recurring',    href: '/admin/finance/recurring',   icon: Repeat },
      { label: 'Receivables',  href: '/admin/finance/ar-aging',    icon: Hourglass },
      { label: 'Expenses',     href: '/admin/finance/expenses',    icon: Receipt },
      { label: 'Payroll',      href: '/admin/payroll',             icon: DollarSign },
      { label: 'Bank & Cash',  href: '/admin/finance/accounts',    icon: Landmark },
      { label: 'Journal',      href: '/admin/finance/journal',     icon: BookOpen },
      { label: 'Reports',      href: '/admin/finance/profit-loss', icon: LineChart },
      { label: 'Budgets',      href: '/admin/finance/budgets',     icon: PieChart },
    ],
  },
  {
    label: 'Recruitment', icon: UserPlus, children: [
      { label: 'Candidates',       href: '/admin/candidates',               icon: Users },
      { label: 'Job Orders',       href: '/admin/jobs',                     icon: Briefcase },
      { label: 'Interviews',       href: '/admin/interviews',               icon: Calendar },
      { label: 'CV Registrations', href: '/admin/candidates/registrations', icon: UserCheck },
      { label: 'Profile Approvals', href: '/admin/profile-changes',         icon: UserCog },
      { label: 'Profile Requests', href: '/admin/profile-requests',         icon: Bell },
      { label: 'Profile Shares',   href: '/admin/profile-shares',           icon: Share2 },
      { label: 'Candidate Tracking', href: '/admin/candidate-tracking',     icon: ClipboardList },
    ],
  },
  {
    label: 'HR', icon: UserCheck, children: [
      { label: 'HR Overview',    href: '/admin/hr',                icon: Gauge },
      { label: 'Employees',      href: '/admin/employees',         icon: Users },
      { label: 'Compliance',     href: '/admin/hr/compliance',     icon: ShieldCheck },
      { label: 'Attendance',     href: '/admin/attendance',        icon: Clock },
      { label: 'Timesheets',     href: '/admin/timesheets',        icon: CalendarClock },
      { label: 'Leave',          href: '/admin/leave',             icon: Calendar },
      { label: 'Shifts',         href: '/admin/hr/shifts',         icon: Timer },
      { label: 'Leave Policies', href: '/admin/hr/leave-policies', icon: ScrollText },
      { label: 'Assets',         href: '/admin/hr/assets',         icon: Package },
      { label: 'Assignments',    href: '/admin/outsourcing',       icon: Globe },
      { label: 'Documents',      href: '/admin/documents',         icon: FileText },
      { label: 'Payroll',        href: '/admin/payroll',           icon: DollarSign },
    ],
  },
  {
    label: 'Emails', icon: Mail, children: [
      { label: 'Overview',     href: '/admin/emails',              icon: Mail },
      { label: 'Campaigns',    href: '/admin/emails/campaigns',    icon: Send },
      { label: 'Automations',  href: '/admin/emails/automations',  icon: Workflow },
      { label: 'Templates',    href: '/admin/emails/templates',    icon: LayoutTemplate },
      { label: 'Groups',       href: '/admin/emails/groups',       icon: Users },
      { label: 'Unsubscribes', href: '/admin/emails/suppressions', icon: MailX },
    ],
  },
  { label: 'Reports',     href: '/admin/reports',     icon: BarChart3 },
  {
    label: 'Team', icon: Users, children: [
      { label: 'Users',         href: '/admin/users',       icon: Users },
      { label: 'Roles & permissions', href: '/admin/users/roles', icon: Shield },
    ],
  },
  {
    label: 'Website', icon: Palette, children: [
      { label: 'Homepage Builder', href: '/admin/site-editor', icon: Palette },
      { label: 'Pages',            href: '/admin/pages',       icon: LayoutTemplate },
      { label: 'Analytics',        href: '/admin/analytics',   icon: LineChart },
      { label: 'SEO',              href: '/admin/settings/seo', icon: Search },
    ],
  },
  {
    label: 'Settings', icon: Settings, children: [
      { label: 'General',    href: '/admin/settings',              icon: Settings },
      { label: 'Categories', href: '/admin/settings/categories',   icon: ClipboardList },
      { label: 'Industries', href: '/admin/settings/industries',   icon: Globe },
      { label: 'Email',      href: '/admin/settings/email',        icon: Mail },
      { label: 'Mail integrations', href: '/admin/settings/mail',  icon: Plug },
      { label: 'AI Assistant', href: '/admin/settings/ai',         icon: Bot },
      { label: 'Onboarding Docs', href: '/admin/settings/onboarding-documents', icon: ClipboardCheck },
    ],
  },
  // Super Admin only (both routes are in SUPER_ADMIN_ROUTES, so the group is hidden for everyone else).
  {
    label: 'System', icon: ServerCog, children: [
      { label: 'Audit logs',          href: '/admin/audit-logs', icon: History },
      { label: 'Health & readiness',  href: '/admin/system',     icon: ServerCog },
    ],
  },
];
