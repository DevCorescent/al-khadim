'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard, Landmark, Receipt, Target, Repeat, ListTree, BookOpen, ScrollText, Scale, TrendingUp,
  FileSpreadsheet, Waves, Percent, Clock, FileText, Settings,
} from 'lucide-react';

type Item = { href: string; label: string; icon: any; exact?: boolean };

export const FINANCE_NAV: { group: string; items: Item[] }[] = [
  {
    group: 'Operations',
    items: [
      { href: '/admin/finance', label: 'Overview', icon: LayoutDashboard, exact: true },
      { href: '/admin/finance/accounts', label: 'Bank & cash', icon: Landmark },
      { href: '/admin/finance/expenses', label: 'Expenses', icon: Receipt },
      { href: '/admin/finance/budgets', label: 'Budgets', icon: Target },
      { href: '/admin/finance/recurring', label: 'Recurring', icon: Repeat },
    ],
  },
  {
    group: 'Ledger',
    items: [
      { href: '/admin/finance/chart-of-accounts', label: 'Chart of accounts', icon: ListTree },
      { href: '/admin/finance/journal', label: 'Journal', icon: BookOpen },
      { href: '/admin/finance/ledger', label: 'General ledger', icon: ScrollText },
    ],
  },
  {
    group: 'Reports',
    items: [
      { href: '/admin/finance/profit-loss', label: 'Profit & loss', icon: TrendingUp },
      { href: '/admin/finance/balance-sheet', label: 'Balance sheet', icon: Scale },
      { href: '/admin/finance/trial-balance', label: 'Trial balance', icon: FileSpreadsheet },
      { href: '/admin/finance/cash-flow', label: 'Cash flow', icon: Waves },
      { href: '/admin/finance/vat', label: 'VAT return', icon: Percent },
      { href: '/admin/finance/ar-aging', label: 'AR aging', icon: Clock },
      { href: '/admin/finance/statements', label: 'Statements', icon: FileText },
    ],
  },
  {
    group: '',
    items: [{ href: '/admin/finance/settings', label: 'Settings', icon: Settings }],
  },
];

/** Sub-navigation shown above every /admin/finance page. */
export default function FinanceNav() {
  const pathname = usePathname() || '';
  const active = (it: Item) => (it.exact ? pathname === it.href : pathname === it.href || pathname.startsWith(`${it.href}/`));
  return (
    <nav data-tour="finance-nav" className="print:hidden mb-4 -mx-1 overflow-x-auto scrollbar-thin">
      <div className="flex items-center gap-1 min-w-max px-1 py-1 bg-white rounded-2xl border border-gray-100 shadow-sm">
        {FINANCE_NAV.map((g, gi) => (
          <div key={gi} className="flex items-center gap-0.5">
            {gi > 0 && <span className="w-px h-6 bg-gray-100 mx-1.5" aria-hidden />}
            {g.group && <span className="hidden xl:inline text-[10px] font-bold uppercase tracking-wider text-gray-300 px-1.5">{g.group}</span>}
            {g.items.map((it) => {
              const on = active(it);
              const Icon = it.icon;
              return (
                <Link
                  key={it.href}
                  href={it.href}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                    on ? 'bg-primary-400 text-white shadow-sm' : 'text-gray-500 hover:text-primary-500 hover:bg-primary-50'
                  }`}
                >
                  <Icon size={13} className={on ? 'text-amber-300' : ''} />
                  {it.label}
                </Link>
              );
            })}
          </div>
        ))}
      </div>
    </nav>
  );
}
