'use client';
import { usePathname } from 'next/navigation';
import { Menu, ChevronRight, Sparkles } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { canViewPath } from '@/lib/permissions';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import GlobalSearch, { SearchTrigger } from './search/GlobalSearch';
import HelpButton from './help/HelpButton';
import MailHeaderButton from './mail/MailHeaderButton';

// Heavy overlays (AI chat with markdown rendering, help centre, guided tours) are split
// into their own chunks and loaded after the page is interactive, instead of shipping in
// the JS of every admin route. They render nothing until opened.
const AssistantPanel = dynamic(() => import('./ai/AssistantPanel'), { ssr: false });
const HelpCenter = dynamic(() => import('./help/HelpCenter'), { ssr: false });
const TourPlayer = dynamic(() => import('./help/TourPlayer'), { ssr: false });
import { useAssistantBus } from '@/lib/assistantBus';

const breadcrumbs: Record<string, { label: string; parent?: string; parentHref?: string }> = {
  '/admin':                           { label: 'Dashboard' },
  '/admin/crm':                       { label: 'Clients',          parent: 'CRM' },
  '/admin/crm/deals':                 { label: 'Deals',            parent: 'CRM' },
  '/admin/crm/follow-ups':            { label: 'Follow-Ups',       parent: 'CRM' },
  '/admin/crm/dashboard': { label: 'CRM Dashboard', parent: 'CRM' },
  '/admin/crm/tasks': { label: 'Tasks', parent: 'CRM' },
  '/admin/emails/suppressions': { label: 'Unsubscribes', parent: 'Emails' },
  '/admin/emails/automations': { label: 'Automations', parent: 'Emails' },
  '/admin/crm/enquiries':             { label: 'Enquiries',        parent: 'CRM' },
  '/admin/crm/invoices':              { label: 'Invoices',         parent: 'Finance' },
  '/admin/finance':                   { label: 'Overview',         parent: 'Finance' },
  '/admin/finance/expenses':          { label: 'Expenses',         parent: 'Finance' },
  '/admin/finance/accounts': { label: 'Bank & Cash', parent: 'Finance' },
  '/admin/finance/chart-of-accounts': { label: 'Chart of Accounts', parent: 'Finance' },
  '/admin/finance/journal': { label: 'Journal', parent: 'Finance' },
  '/admin/finance/ledger': { label: 'General Ledger', parent: 'Finance' },
  '/admin/finance/trial-balance': { label: 'Trial Balance', parent: 'Finance' },
  '/admin/finance/profit-loss': { label: 'Profit & Loss', parent: 'Finance' },
  '/admin/finance/balance-sheet': { label: 'Balance Sheet', parent: 'Finance' },
  '/admin/finance/cash-flow': { label: 'Cash Flow', parent: 'Finance' },
  '/admin/finance/ar-aging': { label: 'Receivables Aging', parent: 'Finance' },
  '/admin/finance/statements': { label: 'Client Statement', parent: 'Finance' },
  '/admin/finance/vat': { label: 'VAT Return', parent: 'Finance' },
  '/admin/finance/recurring': { label: 'Recurring Invoices', parent: 'Finance' },
  '/admin/finance/settings': { label: 'Accounting Settings', parent: 'Finance' },
  '/admin/finance/budgets':           { label: 'Budgets',          parent: 'Finance' },
  '/admin/candidates':                { label: 'Candidates',       parent: 'Recruitment' },
  '/admin/candidates/registrations':  { label: 'CV Registrations', parent: 'Recruitment' },
  '/admin/profile-changes':           { label: 'Profile Approvals', parent: 'Recruitment' },
  '/admin/profile-requests':          { label: 'Profile Requests', parent: 'Recruitment' },
  '/admin/profile-shares':            { label: 'Profile Shares',   parent: 'Recruitment' },
  '/admin/candidate-tracking':        { label: 'Candidate Tracking', parent: 'Recruitment' },
  '/admin/jobs':                      { label: 'Job Orders',       parent: 'Recruitment' },
  '/admin/interviews':                { label: 'Interviews',       parent: 'Recruitment' },
  '/admin/help':                      { label: 'Help & Tutorials' },
  '/admin/hr':                        { label: 'Overview',         parent: 'HR' },
  '/admin/hr/compliance':             { label: 'Compliance',       parent: 'HR' },
  '/admin/hr/assets':                 { label: 'Assets Register',  parent: 'HR' },
  '/admin/hr/shifts':                 { label: 'Shifts',           parent: 'HR' },
  '/admin/hr/leave-policies':         { label: 'Leave Policies',   parent: 'HR' },
  '/admin/employees':                 { label: 'Employees',        parent: 'HR' },
  '/admin/employees/new':             { label: 'New Employee',     parent: 'HR' },
  '/admin/attendance':                { label: 'Attendance',       parent: 'HR' },
  '/admin/timesheets':                { label: 'Timesheets',       parent: 'HR' },
  '/admin/leave':                     { label: 'Leave',            parent: 'HR' },
  '/admin/payroll':                   { label: 'Payroll',          parent: 'Finance' },
  '/admin/outsourcing':               { label: 'Assignments',      parent: 'HR' },
  '/admin/documents':                 { label: 'Documents',        parent: 'HR' },
  '/admin/emails':                    { label: 'Emails' },
  '/admin/reports':                   { label: 'Reports' },
  '/admin/users':                     { label: 'Users & access',   parent: 'Team' },
  '/admin/users/roles':               { label: 'Roles & permissions', parent: 'Team' },
  '/admin/site-editor':               { label: 'Homepage Builder', parent: 'Website' },
  '/admin/pages':                     { label: 'Pages',            parent: 'Website' },
  '/admin/analytics':                 { label: 'Analytics',        parent: 'Website' },
  '/admin/settings/seo':              { label: 'SEO',              parent: 'Website' },
  '/admin/settings/mail':             { label: 'Mail integrations', parent: 'Settings' },
  '/admin/settings':                  { label: 'Settings' },
  '/admin/audit-logs':                { label: 'Audit logs',       parent: 'System' },
  '/admin/system':                    { label: 'Health & readiness', parent: 'System' },
};

interface AdminHeaderProps { onMenuOpen?: () => void; }

export default function AdminHeader({ onMenuOpen }: AdminHeaderProps) {
  const pathname = usePathname();
  const user = useAuth(s => s.user);
  const openAssistant = useAssistantBus(st => st.openAssistant);

  // Match longest known path
  const matched = Object.keys(breadcrumbs)
    .filter(k => pathname === k || pathname.startsWith(k + '/'))
    .sort((a, b) => b.length - a.length)[0];

  const crumb = breadcrumbs[matched] || { label: 'Admin Panel' };

  return (
    <div className="px-4 sm:px-5 pt-4 pb-2 shrink-0">
      {/* Pill header */}
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl border"
        style={{
          background: 'rgba(255,255,255,0.72)',
          backdropFilter: 'blur(18px) saturate(150%)',
          borderColor: 'rgba(16,38,56,0.08)',
          boxShadow: '0 1px 3px rgba(16,38,56,0.06), 0 10px 30px -12px rgba(16,38,56,0.18)',
        }}>

        {/* Left: hamburger + breadcrumb */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button onClick={onMenuOpen} aria-label="Open menu"
            className="lg:hidden w-8 h-8 flex items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 transition-colors shrink-0">
            <Menu size={18}/>
          </button>

          <div className="flex items-center gap-1.5 min-w-0">
            {crumb.parent && (
              <>
                <span className="text-xs font-semibold" style={{color:'rgba(0,0,0,0.3)'}}>{crumb.parent}</span>
                <ChevronRight size={11} style={{color:'rgba(0,0,0,0.2)'}} className="shrink-0"/>
              </>
            )}
            <span className="text-sm font-bold text-gray-900 truncate">{crumb.label}</span>
          </div>
        </div>

        {/* Centre: global search (desktop) */}
        <div className="hidden md:flex flex-1 justify-center min-w-0 px-2">
          <SearchTrigger />
        </div>

        {/* Right: search (mobile), help, AI assistant, avatar */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="md:hidden"><SearchTrigger /></div>
          <MailHeaderButton />
          <HelpButton />

          {/* AI Assistant — glowing gold-on-navy pill */}
          <button onClick={() => openAssistant()} title="AI Assistant" aria-label="Open AI assistant" data-tour="ai-assistant"
            className="ai-glow group relative h-9 pl-2 pr-2 sm:pr-3 flex items-center gap-1.5 rounded-xl text-white text-[12.5px] font-semibold transition-transform hover:-translate-y-px">
            <span className="relative w-6 h-6 rounded-lg flex items-center justify-center" style={{ background: 'rgba(195,161,106,0.18)' }}>
              <Sparkles size={14} style={{ color: '#E0CEAE' }} className="ai-sparkle" />
            </span>
            <span className="hidden sm:inline">Ask AI</span>
          </button>

          {/* Divider */}
          <div className="w-px h-5 bg-gray-200 mx-0.5"/>

          {/* Avatar + name */}
          {(() => {
            const inner = (
              <>
                <div className="w-7 h-7 rounded-xl flex items-center justify-center text-white font-black text-[11px] shrink-0"
                  style={{ background: 'linear-gradient(135deg, #102638 0%, #C3A16A 140%)' }}>
                  {user?.name?.[0]?.toUpperCase()}
                </div>
                <div className="hidden sm:block">
                  <p className="text-xs font-bold text-gray-800 leading-tight">{user?.name?.split(' ')[0]}</p>
                  <p className="text-[9px] font-medium leading-tight" style={{color:'rgba(0,0,0,0.35)'}}>{user?.customRole || user?.role}</p>
                </div>
              </>
            );
            return canViewPath(user, '/admin/settings')
              ? <Link href="/admin/settings" className="flex items-center gap-2 px-2 py-1 rounded-xl hover:bg-gray-50 transition-colors">{inner}</Link>
              : <div className="flex items-center gap-2 px-2 py-1">{inner}</div>;
          })()}
        </div>
      </div>

      <AssistantPanel />
      <GlobalSearch />
      <HelpCenter />
      <TourPlayer />
    </div>
  );
}
