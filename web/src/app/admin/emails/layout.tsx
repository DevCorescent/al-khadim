'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ExternalLink } from 'lucide-react';
import RequirePermission from '@/components/admin/RequirePermission';

const TABS = [
  { label: 'Overview',    href: '/admin/emails' },
  { label: 'Campaigns',   href: '/admin/emails/campaigns' },
  { label: 'Automations', href: '/admin/emails/automations' },
  { label: 'Templates',   href: '/admin/emails/templates' },
  { label: 'Groups',      href: '/admin/emails/groups' },
  { label: 'Unsubscribes', href: '/admin/emails/suppressions' },
  { label: 'History',     href: '/admin/emails/history' },
  { label: 'Brand & theme', href: '/admin/emails/theme' },
];

export default function EmailsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <RequirePermission module="emails">
      <div className="w-full">
        <div className="flex items-end justify-between gap-3 border-b border-gray-200 mb-5">
          <nav data-tour="emails-tabs" className="flex flex-wrap gap-x-0.5 -mb-px min-w-0 flex-1">
            {TABS.map(tab => {
              const active = tab.href === '/admin/emails'
                ? pathname === tab.href
                : pathname === tab.href || pathname.startsWith(tab.href + '/');
              return (
                <Link key={tab.href} href={tab.href}
                  className={`px-2.5 xl:px-3.5 py-2.5 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
                    active ? 'border-gray-900 text-gray-900' : 'border-transparent text-gray-400 hover:text-gray-600'
                  }`}>
                  {tab.label}
                </Link>
              );
            })}
          </nav>
          <Link href="/admin/settings/email" data-tour="emails-smtp-settings"
            className="hidden md:flex items-center gap-1.5 text-xs font-semibold text-gray-400 hover:text-gray-600 pb-2.5 transition-colors shrink-0">
            <ExternalLink size={12} /> SMTP Settings
          </Link>
        </div>
        {children}
      </div>
    </RequirePermission>
  );
}
