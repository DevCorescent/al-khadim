'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown, LogOut, X, Search, PanelLeftClose, PanelLeftOpen, Users, ExternalLink, Inbox,
} from 'lucide-react';
import { openMailWindow } from '@/lib/mail/openWindow';
import { useMailCounts } from '@/lib/mail/api';
import { navItems, type NavItem } from '@/lib/adminNav';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { canViewPath } from '@/lib/permissions';
import { useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import { Spinner } from '@/components/ui/Loaders';


const NAVY = '#102638';
const GOLD = '#C3A16A';
const IVORY = '#F7F5F0';
const GROUPS_KEY = 'admin-sidebar-groups';

/**
 * Nav entries the current user may open. Visibility is derived from each href via
 * `canViewPath` (route → permission module, see src/lib/permissions.ts); a group is
 * shown when at least one of its children is.
 */
function useVisibleNav(): NavItem[] {
  const user = useAuth(s => s.user);
  return useMemo(() => navItems.flatMap<NavItem>(item => {
    if (item.children) {
      const children = item.children.filter(ch => canViewPath(user, ch.href));
      return children.length ? [{ ...item, children }] : [];
    }
    return canViewPath(user, item.href!) ? [item] : [];
  }), [user]);
}

/**
 * The single nav href that the current path belongs to.
 *
 * Several entries can match the same path, because some are prefixes of others:
 * /admin/crm (Clients) is a prefix of /admin/crm/deals. Matching on the prefix alone
 * lit up the parent entry as well as the page actually open, so the longest match wins.
 */
function useActiveHref(items: NavItem[], pathname: string): string | undefined {
  return useMemo(() => {
    const hrefs = items.flatMap(item =>
      item.children ? item.children.map(ch => ch.href) : [item.href!]);
    return hrefs
      .filter(href => pathname === href || pathname.startsWith(href + '/'))
      .sort((a, b) => b.length - a.length)[0];
  }, [items, pathname]);
}

/** Pending-count pill for nav entries that have a review queue. */
function NavBadge({ href, dot }: { href: string; dot?: boolean }) {
  const enabled = href === '/admin/profile-changes';
  const { data } = useQuery({
    queryKey: ['profile-changes-count'],
    queryFn: () => api.get('/profile-changes/count').then(r => r.data.pending as number),
    enabled,
    refetchInterval: 60_000,
  });
  if (!enabled || !data) return null;
  if (dot) return <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full" style={{ background: GOLD }} />;
  return (
    <span className="ml-auto text-[10px] font-bold rounded-full px-1.5 min-w-[18px] text-center leading-[16px]"
      style={{ background: GOLD, color: NAVY }}>{data}</span>
  );
}

/** Unread mail count (GET /mail/counts, shared with the header's mail menu). */
function MailUnreadBadge({ dot }: { dot?: boolean }) {
  const { data } = useMailCounts();
  const n = data?.total?.unread || 0;
  if (!n) return null;
  if (dot) return <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full ring-2 ring-white" style={{ background: GOLD }} />;
  return (
    <span className="ml-auto text-[10px] font-bold rounded-full px-1.5 min-w-[18px] text-center leading-[16px]" style={{ background: GOLD, color: NAVY }}>
      {n > 99 ? '99+' : n}
    </span>
  );
}

/** Sidebar "Mail" entry: opens the standalone mail window rather than navigating. */
function MailNavItem({ onNavigate }: { onNavigate: () => void }) {
  return (
    <button type="button" onClick={() => { onNavigate(); openMailWindow(); }} title="Opens Mail in its own window"
      className="group w-full flex items-center gap-3 h-10 px-2.5 rounded-xl text-[13px] font-semibold transition-colors text-gray-600 hover:bg-[#F7F5F0] hover:text-[#102638]">
      <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors bg-gray-100/70 group-hover:bg-white">
        <Inbox size={15} />
      </span>
      <span className="truncate">Mail</span>
      <ExternalLink size={12} className="text-gray-300 group-hover:text-gray-400 shrink-0" />
      <MailUnreadBadge />
    </button>
  );
}

/** Which groups are expanded: remembered per browser; the active group is always opened on navigation. */
function useExpandedGroups(items: NavItem[], activeHref?: string) {
  const [expanded, setExpanded] = useState<string[]>([]);
  const loaded = useRef(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(GROUPS_KEY);
      if (saved) setExpanded(JSON.parse(saved));
    } catch { /* ignore */ }
    loaded.current = true;
  }, []);

  const activeGroup = items.find(i => i.children?.some(c => c.href === activeHref))?.label;
  useEffect(() => {
    if (activeGroup) setExpanded(prev => prev.includes(activeGroup) ? prev : [...prev, activeGroup]);
  }, [activeGroup]);

  useEffect(() => {
    if (!loaded.current) return;
    try { localStorage.setItem(GROUPS_KEY, JSON.stringify(expanded)); } catch { /* ignore */ }
  }, [expanded]);

  const toggle = useCallback((label: string) =>
    setExpanded(prev => prev.includes(label) ? prev.filter(l => l !== label) : [...prev, label]), []);
  const collapseAll = useCallback(() => setExpanded(activeGroup ? [activeGroup] : []), [activeGroup]);

  return { expanded, toggle, collapseAll };
}

interface SidebarProps {
  open?: boolean;
  onClose?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export default function AdminSidebar({ open, onClose, collapsed, onToggleCollapse }: SidebarProps) {
  const pathname = usePathname();
  const c = !!collapsed;

  // Close the mobile drawer with Escape.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <>
      {/* Desktop */}
      <aside
        className={clsx('hidden lg:flex h-full shrink-0 flex-col bg-white/80 backdrop-blur-xl transition-[width] duration-300 ease-[cubic-bezier(.2,.8,.2,1)]',
          c ? 'w-[72px]' : 'w-[252px]')}
        style={{ borderRight: '1px solid rgba(16,38,56,0.07)' }}
      >
        {c
          ? <CollapsedRail pathname={pathname} onExpand={onToggleCollapse} />
          : <SidebarBody pathname={pathname} onCollapse={onToggleCollapse} />}
      </aside>

      {/* Mobile drawer (always the full variant) */}
      <div className={clsx('lg:hidden fixed inset-0 z-50 flex transition-all duration-300', open ? 'visible' : 'invisible')}>
        <div
          className={clsx('absolute inset-0 transition-opacity duration-300', open ? 'opacity-100' : 'opacity-0')}
          style={{ background: 'rgba(16,38,56,0.35)', backdropFilter: 'blur(4px)' }}
          onClick={onClose}
        />
        <div className={clsx('relative flex h-full transition-transform duration-300 ease-out', open ? 'translate-x-0' : '-translate-x-full')}>
          <div className="w-[272px] flex flex-col h-full bg-white shadow-2xl">
            <SidebarBody pathname={pathname} onClose={onClose} />
          </div>
        </div>
      </div>
    </>
  );
}

/* ─────────────────────────── Shared bits ─────────────────────────── */

function Brand({ compact }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5 min-w-0">
      <img src="/brand/logo-96.png" alt="Al Khadim" className="w-9 h-9 rounded-xl shrink-0 shadow-sm ring-1 ring-black/5" />
      {!compact && (
        <span className="min-w-0">
          <span className="block font-bold text-[13.5px] leading-tight tracking-[0.08em]" style={{ color: NAVY }}>AL KHADIM</span>
          <span className="block text-[10px] font-semibold uppercase tracking-[0.18em] leading-tight mt-0.5" style={{ color: GOLD }}>Admin Console</span>
        </span>
      )}
    </span>
  );
}

function initials(name?: string) {
  return (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]!.toUpperCase()).join('');
}

function roleLabel(role?: string) {
  return (role || '').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, m => m.toUpperCase());
}

/* ─────────────────────────── Expanded body ─────────────────────────── */

function SidebarBody({ pathname, onClose, onCollapse }: { pathname: string; onClose?: () => void; onCollapse?: () => void }) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const items = useVisibleNav();
  const activeHref = useActiveHref(items, pathname);
  const { expanded, toggle, collapseAll } = useExpandedGroups(items, activeHref);
  const [q, setQ] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  const [signingOut, setSigningOut] = useState(false);
  const handleLogout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try { await logout(); router.replace('/login'); } catch { setSigningOut(false); }
  };
  const handleNavClick = () => { setQ(''); onClose?.(); };
  // Links inside a collapsed group are clipped, so Next never prefetches them. Warm a
  // group's pages as soon as the pointer/focus reaches its header (once per group), so
  // opening the group and clicking a page is an instant client-side transition.
  const prefetched = useRef(new Set<string>());
  const prefetchGroup = (item: NavItem) => {
    if (prefetched.current.has(item.label)) return;
    prefetched.current.add(item.label);
    item.children?.forEach(ch => router.prefetch(ch.href));
  };

  // "/" focuses the menu search (when not typing elsewhere).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !/INPUT|TEXTAREA|SELECT/.test(t.tagName) && !t.isContentEditable) {
        e.preventDefault(); searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const query = q.trim().toLowerCase();
  const shown = useMemo(() => {
    if (!query) return items;
    return items.flatMap<NavItem>(item => {
      if (item.children) {
        const groupHit = item.label.toLowerCase().includes(query);
        const children = groupHit ? item.children : item.children.filter(ch => ch.label.toLowerCase().includes(query));
        return children.length ? [{ ...item, children }] : [];
      }
      return item.label.toLowerCase().includes(query) ? [item] : [];
    });
  }, [items, query]);

  return (
    <>
      {/* Brand */}
      <div className="h-[68px] px-4 flex items-center justify-between shrink-0">
        <Link href="/admin" onClick={handleNavClick} className="min-w-0"><Brand /></Link>
        {onClose ? (
          <button onClick={onClose} aria-label="Close menu"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors">
            <X size={16} />
          </button>
        ) : onCollapse && (
          <button onClick={onCollapse} title="Collapse sidebar" aria-label="Collapse sidebar"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors">
            <PanelLeftClose size={16} />
          </button>
        )}
      </div>

      {/* Search */}
      <div className="px-3 pb-3 shrink-0">
        <label className="flex items-center gap-2 h-9 px-3 rounded-xl border border-gray-200/80 bg-white focus-within:border-[#C3A16A] focus-within:ring-2 focus-within:ring-[#C3A16A]/20 transition">
          <Search size={14} className="text-gray-400 shrink-0" />
          <input ref={searchRef} value={q} onChange={e => setQ(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') { setQ(''); (e.target as HTMLInputElement).blur(); } }}
            placeholder="Search menu"
            className="flex-1 min-w-0 bg-transparent text-[12.5px] text-gray-700 placeholder:text-gray-400 outline-none" />
          {q
            ? <button onClick={() => setQ('')} className="text-gray-400 hover:text-gray-600" aria-label="Clear"><X size={13} /></button>
            : <kbd className="text-[10px] font-semibold text-gray-400 border border-gray-200 rounded px-1.5 leading-4">/</kbd>}
        </label>
      </div>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto px-3 pb-3 scrollbar-none" aria-label="Admin">
        {shown.length === 0 && (
          <p className="px-3 py-6 text-center text-xs text-gray-400">No menu items match “{q}”.</p>
        )}
        <ul className="space-y-0.5">
          {shown.map(item => {
            if (!item.children) {
              if (item.href === '/mail') return <li key="mail"><MailNavItem onNavigate={handleNavClick} /></li>;
              const active = item.href === activeHref;
              return (
                <li key={item.href}>
                  <Link href={item.href!} onClick={handleNavClick} aria-current={active ? 'page' : undefined}
                    className={clsx('group flex items-center gap-3 h-10 px-2.5 rounded-xl text-[13px] font-semibold transition-colors',
                      active ? 'text-white shadow-[0_8px_18px_-10px_rgba(16,38,56,0.7)]' : 'text-gray-600 hover:bg-[#F7F5F0] hover:text-[#102638]')}
                    style={active ? { background: NAVY } : undefined}
                  >
                    <span className={clsx('w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors',
                      active ? 'bg-white/10' : 'bg-gray-100/70 group-hover:bg-white')}>
                      <item.icon size={15} style={active ? { color: GOLD } : undefined} />
                    </span>
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              );
            }

            const isOpen = !!query || expanded.includes(item.label);
            const groupActive = item.children.some(ch => ch.href === activeHref);
            return (
              <li key={item.label}>
                <button onClick={() => toggle(item.label)} aria-expanded={isOpen}
                  onMouseEnter={() => prefetchGroup(item)} onFocus={() => prefetchGroup(item)}
                  className={clsx('group w-full flex items-center gap-3 h-10 px-2.5 rounded-xl text-[13px] font-semibold transition-colors',
                    groupActive ? 'text-[#102638]' : 'text-gray-600 hover:text-[#102638]', 'hover:bg-[#F7F5F0]')}
                >
                  <span className={clsx('w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors',
                    groupActive ? 'text-white' : 'bg-gray-100/70 group-hover:bg-white')}
                    style={groupActive ? { background: NAVY } : undefined}>
                    <item.icon size={15} style={groupActive ? { color: GOLD } : undefined} />
                  </span>
                  <span className="flex-1 text-left truncate">{item.label}</span>
                  <span className="text-[10px] font-semibold text-gray-300 tabular-nums group-hover:text-gray-400">{item.children.length}</span>
                  <ChevronDown size={14} strokeWidth={2.25}
                    className={clsx('text-gray-400 transition-transform duration-200', isOpen ? 'rotate-0' : '-rotate-90')} />
                </button>

                <div className={clsx('grid transition-[grid-template-rows] duration-200 ease-out', isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
                  <ul className="overflow-hidden">
                    <li className="relative ml-[23px] pl-3 py-1 space-y-px border-l border-gray-200/80">
                      {item.children.map(child => {
                        const active = child.href === activeHref;
                        return (
                          <Link key={child.href} href={child.href} onClick={handleNavClick} aria-current={active ? 'page' : undefined}
                            tabIndex={isOpen ? 0 : -1}
                            className={clsx('relative flex items-center gap-2.5 h-8 px-2.5 rounded-lg text-[12.5px] transition-colors',
                              active ? 'font-semibold' : 'font-medium text-gray-500 hover:text-[#102638] hover:bg-gray-50')}
                            style={active ? { background: IVORY, color: NAVY } : undefined}
                          >
                            {active && <span className="absolute -left-[13.5px] top-1.5 bottom-1.5 w-[2px] rounded-full" style={{ background: GOLD }} />}
                            <child.icon size={13} className={active ? '' : 'text-gray-400'} style={active ? { color: GOLD } : undefined} />
                            <span className="truncate">{child.label}</span>
                            <NavBadge href={child.href} />
                          </Link>
                        );
                      })}
                    </li>
                  </ul>
                </div>
              </li>
            );
          })}
        </ul>
        {!query && expanded.length > 1 && (
          <button onClick={collapseAll} className="mt-2 w-full text-[11px] font-medium text-gray-400 hover:text-gray-600 py-1.5">
            Collapse all groups
          </button>
        )}
      </nav>

      {/* User */}
      <div className="p-3 shrink-0 border-t border-gray-100">
        <div className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-gray-50 transition-colors">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center text-[12px] font-bold shrink-0"
            style={{ background: NAVY, color: GOLD }}>
            {initials(user?.name)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-semibold text-gray-800 leading-tight truncate">{user?.name}</p>
            <p className="text-[10.5px] text-gray-400 leading-tight truncate mt-0.5">{roleLabel(user?.role)}</p>
          </div>
          <button onClick={handleLogout} title="Sign out" aria-label="Sign out" disabled={signingOut} aria-busy={signingOut || undefined}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:text-[#102638] hover:bg-white hover:shadow-sm transition disabled:cursor-wait">
            {signingOut ? <Spinner size={14} label="Signing out" /> : <LogOut size={15} />}
          </button>
        </div>
      </div>
    </>
  );
}

/* ─────────────────────────── Collapsed rail + hover flyouts ─────────────────────────── */

type Flyout = { key: string; top: number; left: number; bottomAnchor: number };

function CollapsedRail({ pathname, onExpand }: { pathname: string; onExpand?: () => void }) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const items = useVisibleNav();
  const activeHref = useActiveHref(items, pathname);
  const [fly, setFly] = useState<Flyout | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const cancelClose = () => { if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; } };
  const scheduleClose = () => { cancelClose(); closeTimer.current = setTimeout(() => setFly(null), 180); };
  const openFor = (key: string, el: HTMLElement) => {
    cancelClose();
    const r = el.getBoundingClientRect();
    setFly({ key, top: r.top, left: r.right + 10, bottomAnchor: r.bottom });
  };

  // Close on route change, scroll of the rail, Escape.
  useEffect(() => { setFly(null); }, [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFly(null); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); cancelClose(); };
  }, []);

  const [signingOut, setSigningOut] = useState(false);
  const handleLogout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try { await logout(); router.replace('/login'); } catch { setSigningOut(false); }
  };

  const triggerProps = (key: string) => ({
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => openFor(key, e.currentTarget),
    onMouseLeave: scheduleClose,
    onFocus: (e: React.FocusEvent<HTMLElement>) => openFor(key, e.currentTarget),
  });

  const flyItem = fly && (fly.key === '__user' ? null : items.find(i => (i.children ? i.label : i.href) === fly.key));

  return (
    <>
      {/* Brand — hovering swaps the logo for an expand button */}
      <div className="h-[68px] flex items-center justify-center shrink-0">
        <button onClick={onExpand} title="Expand sidebar" aria-label="Expand sidebar"
          className="group relative w-10 h-10 rounded-xl flex items-center justify-center">
          <span className="transition-opacity duration-150 group-hover:opacity-0"><Brand compact /></span>
          <span className="absolute inset-0 rounded-xl flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150 border border-gray-200 bg-white shadow-sm"
            style={{ color: NAVY }}>
            <PanelLeftOpen size={17} />
          </span>
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto scrollbar-none px-3 pb-3" aria-label="Admin" onScroll={() => setFly(null)}>
        <ul className="space-y-1">
          {items.map(item => {
            const key = item.children ? item.label : item.href!;
            const active = item.children ? item.children.some(ch => ch.href === activeHref) : item.href === activeHref;
            const isOpen = fly?.key === key;
            const cls = clsx('relative w-full h-11 rounded-xl flex items-center justify-center transition-colors',
              active ? 'text-white shadow-[0_8px_18px_-10px_rgba(16,38,56,0.7)]' : isOpen ? 'bg-[#F7F5F0] text-[#102638]' : 'text-gray-500 hover:bg-[#F7F5F0] hover:text-[#102638]');
            const style = active ? { background: NAVY } : undefined;
            const icon = <item.icon size={18} style={active ? { color: GOLD } : undefined} />;
            return (
              <li key={key} className="relative">
                {active && <span className="absolute -left-3 top-2 bottom-2 w-[3px] rounded-r-full" style={{ background: GOLD }} />}
                {item.children ? (
                  <button {...triggerProps(key)} aria-haspopup="menu" aria-expanded={isOpen} aria-label={item.label}
                    onClick={e => isOpen ? setFly(null) : openFor(key, e.currentTarget)} className={cls} style={style}>
                    {icon}
                    {item.children.some(ch => ch.href === '/admin/profile-changes') && <NavBadge href="/admin/profile-changes" dot />}
                  </button>
                ) : item.href === '/mail' ? (
                  <button type="button" {...triggerProps(key)} aria-label="Mail (opens in a new window)" onClick={() => openMailWindow()} className={cls}>
                    {icon}<MailUnreadBadge dot />
                  </button>
                ) : (
                  <Link href={item.href!} {...triggerProps(key)} aria-label={item.label} className={cls} style={style}>{icon}</Link>
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="p-3 shrink-0 border-t border-gray-100 flex justify-center">
        <button {...triggerProps('__user')} onClick={e => fly?.key === '__user' ? setFly(null) : openFor('__user', e.currentTarget)}
          aria-label="Account" className="w-10 h-10 rounded-xl flex items-center justify-center text-[12px] font-bold"
          style={{ background: NAVY, color: GOLD }}>
          {initials(user?.name)}
        </button>
      </div>

      {mounted && fly && createPortal(
        <FlyoutPanel fly={fly} onEnter={cancelClose} onLeave={scheduleClose}>
          {fly.key === '__user' ? (
            <div className="w-[220px]">
              <div className="px-3.5 pt-3 pb-2.5 border-b border-gray-100">
                <p className="text-[13px] font-semibold text-gray-800 truncate">{user?.name}</p>
                <p className="text-[11px] text-gray-400 truncate">{roleLabel(user?.role)}</p>
              </div>
              <div className="p-1.5">
                <button onClick={onExpand} className="w-full flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-[12.5px] font-medium text-gray-600 hover:bg-[#F7F5F0] hover:text-[#102638]">
                  <PanelLeftOpen size={14} /> Expand sidebar
                </button>
                <button onClick={handleLogout} disabled={signingOut} className="w-full flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-[12.5px] font-medium text-gray-600 hover:bg-[#F7F5F0] hover:text-[#102638] disabled:cursor-wait">
                  {signingOut ? <Spinner size={14} /> : <LogOut size={14} />} {signingOut ? 'Signing out…' : 'Sign out'}
                </button>
              </div>
            </div>
          ) : flyItem?.children ? (
            <div className="w-[230px]" role="menu" aria-label={flyItem.label}>
              <div className="flex items-center gap-2.5 px-3.5 pt-3 pb-2.5 border-b border-gray-100">
                <span className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: IVORY, color: NAVY }}>
                  <flyItem.icon size={14} />
                </span>
                <span className="text-[13px] font-semibold" style={{ color: NAVY }}>{flyItem.label}</span>
                <span className="ml-auto text-[10px] font-semibold text-gray-300">{flyItem.children.length}</span>
              </div>
              <div className="p-1.5 max-h-[60vh] overflow-y-auto scrollbar-none">
                {flyItem.children.map(child => {
                  const active = child.href === activeHref;
                  return (
                    <Link key={child.href} href={child.href} role="menuitem" onClick={() => setFly(null)}
                      className={clsx('relative flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-[12.5px] transition-colors',
                        active ? 'font-semibold' : 'font-medium text-gray-600 hover:bg-[#F7F5F0] hover:text-[#102638]')}
                      style={active ? { background: IVORY, color: NAVY } : undefined}
                    >
                      {active && <span className="absolute left-0 top-2 bottom-2 w-[2px] rounded-full" style={{ background: GOLD }} />}
                      <child.icon size={14} className={active ? '' : 'text-gray-400'} style={active ? { color: GOLD } : undefined} />
                      <span className="truncate">{child.label}</span>
                      <NavBadge href={child.href} />
                    </Link>
                  );
                })}
              </div>
            </div>
          ) : flyItem?.href === '/mail' ? (
            <button type="button" onClick={() => { setFly(null); openMailWindow(); }}
              className="flex items-center gap-2 whitespace-nowrap px-3.5 py-2 text-[12.5px] font-semibold" style={{ color: NAVY }}>
              Mail <MailUnreadBadge /> <ExternalLink size={12} className="text-gray-400" />
            </button>
          ) : flyItem ? (
            <Link href={flyItem.href!} onClick={() => setFly(null)}
              className="block whitespace-nowrap px-3.5 py-2 text-[12.5px] font-semibold" style={{ color: NAVY }}>
              {flyItem.label}
            </Link>
          ) : null}
        </FlyoutPanel>,
        document.body,
      )}
    </>
  );
}

/** Fixed-position panel beside the rail, kept inside the viewport. */
function FlyoutPanel({ fly, onEnter, onLeave, children }: {
  fly: Flyout; onEnter: () => void; onLeave: () => void; children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(fly.top);

  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 0;
    const margin = 12;
    let t = fly.top - 6;
    if (t + h > window.innerHeight - margin) t = Math.max(margin, fly.bottomAnchor - h + 6);
    setTop(t);
  }, [fly]);

  return (
    <div ref={ref} onMouseEnter={onEnter} onMouseLeave={onLeave}
      className="fixed z-[60] animate-[sbfly_.14s_ease-out]"
      style={{ top, left: fly.left }}>
      {/* invisible bridge so the pointer can travel from the rail into the panel */}
      <span aria-hidden className="absolute -left-3 top-0 bottom-0 w-3" />
      <div className="bg-white rounded-2xl border border-gray-100 shadow-[0_18px_40px_-12px_rgba(16,38,56,0.28)] overflow-hidden">
        {children}
      </div>
      <style>{`@keyframes sbfly{from{opacity:0;transform:translateX(-4px)}to{opacity:1;transform:none}}`}</style>
    </div>
  );
}
