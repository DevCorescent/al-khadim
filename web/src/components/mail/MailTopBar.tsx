'use client';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  Bell, BellOff, Check, Keyboard, LayoutDashboard, LogOut, Paperclip, PanelBottom, PanelRight, Rows3, Rows4, Search, Settings2, SlidersHorizontal, Square, X, Calendar, AtSign,
} from 'lucide-react';
import { format } from 'date-fns';
import { useRouter } from 'next/navigation';
import { useMailAccounts } from '@/lib/mail/api';
import { useMail, type MailFilters } from '@/lib/mail/store';
import { useAuth } from '@/lib/auth';
import { Avatar, Button, Field, IconButton, MenuItem, MenuLabel, MenuSep, Popover, cx, inputCls } from './ui';
import type { Layout } from './hooks';

export interface TopBarHandle { focusSearch: () => void }

const MailTopBar = forwardRef<TopBarHandle, { layout: Layout }>(function MailTopBar({ layout }, ref) {
  const { filters, setFilters, clearFilters, readingPane, setReadingPane, density, setDensity, setOverlay } = useMail();
  const [q, setQ] = useState(filters.q);
  const input = useRef<HTMLInputElement>(null);
  const user = useAuth((s) => s.user);
  const logout = useAuth((s) => s.logout);
  const router = useRouter();
  const [perm, setPerm] = useState<NotificationPermission | 'unsupported'>('unsupported');

  useImperativeHandle(ref, () => ({ focusSearch: () => { input.current?.focus(); input.current?.select(); } }));
  useEffect(() => { setQ(filters.q); }, [filters.q]);
  useEffect(() => {
    if (q === filters.q) return;
    const t = setTimeout(() => setFilters({ q: q.trim() }), 350);
    return () => clearTimeout(t);
  }, [q, filters.q, setFilters]);
  useEffect(() => { if (typeof Notification !== 'undefined') setPerm(Notification.permission); }, []);

  const activeCount = [filters.from, filters.accountId, filters.hasAttachments, filters.after, filters.before].filter(Boolean).length;

  return (
    <header className="h-14 sm:h-16 shrink-0 flex items-center gap-2 sm:gap-3 px-3 sm:px-4 bg-[#102638] text-white relative z-30">
      <div className="flex items-center gap-2.5 shrink-0 lg:w-[232px]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/logo-96.png" alt="" className="w-8 h-8 rounded-lg ring-1 ring-white/10" />
        <span className="hidden sm:block leading-none">
          <span className="block text-[14px] font-bold tracking-[0.06em]">AL KHADIM</span>
          <span className="block text-[10px] font-semibold uppercase tracking-[0.22em] text-[#C3A16A] mt-1">Mail</span>
        </span>
      </div>

      {/* Search */}
      <div className="flex-1 min-w-0 max-w-[720px]">
        <div className="relative flex items-center h-10 rounded-xl bg-white/[0.08] ring-1 ring-white/10 focus-within:bg-white focus-within:ring-[#C3A16A] transition group">
          <Search size={16} className="absolute left-3 text-white/50 group-focus-within:text-slate-400" />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search mail" aria-label="Search mail" data-tour="mail-search"
            onKeyDown={(e) => {
              if (e.key === 'Enter') setFilters({ q: q.trim() });
              if (e.key === 'Escape') { setQ(''); clearFilters(); input.current?.blur(); }
            }}
            className="w-full h-full bg-transparent pl-9 pr-20 text-[14px] text-white placeholder:text-white/50 group-focus-within:text-slate-800 group-focus-within:placeholder:text-slate-400 outline-none" />
          <div className="absolute right-1.5 flex items-center gap-0.5">
            {(q || activeCount > 0) && (
              <button type="button" aria-label="Clear search" onClick={() => { setQ(''); clearFilters(); }}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-white/60 hover:text-white group-focus-within:text-slate-400 group-focus-within:hover:text-slate-700"><X size={15} /></button>
            )}
            <Popover align="end" width={340} trigger={({ toggle, ref: r }) => (
              <button ref={r} type="button" onClick={toggle} aria-label="Search filters" title="Search filters"
                className={cx('relative w-8 h-8 rounded-lg flex items-center justify-center transition-colors',
                  activeCount ? 'text-[#C3A16A]' : 'text-white/60 hover:text-white group-focus-within:text-slate-400 group-focus-within:hover:text-slate-700')}>
                <SlidersHorizontal size={16} />
                {activeCount > 0 && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[#C3A16A]" />}
              </button>
            )}>
              {(close) => <FilterForm filters={filters} onApply={(f) => { setFilters(f); close(); }} onClose={close} />}
            </Popover>
          </div>
        </div>
      </div>

      {/* Right tools */}
      <div className="flex items-center gap-0.5 sm:gap-1 shrink-0 ml-auto">
        {layout !== 'mobile' && (
          <Popover align="end" width={240} trigger={({ toggle, ref: r }) => <IconButton ref={r} tone="onDark" label="Layout & density" onClick={toggle}><PanelRight size={18} /></IconButton>}>
            {(close) => (
              <>
                <MenuLabel>Reading pane</MenuLabel>
                {([['right', 'Right of list', <PanelRight key="r" size={15} />], ['bottom', 'Below list', <PanelBottom key="b" size={15} />], ['off', 'No split', <Square key="o" size={15} />]] as const).map(([v, l, icon]) => (
                  <MenuItem key={v} icon={icon} active={readingPane === v} hint={readingPane === v ? <Check size={14} className="text-[#102638]" /> : undefined}
                    onClick={() => { setReadingPane(v); close(); }}>{l}{v === 'bottom' && layout !== 'desktop' ? ' (wide screens)' : ''}</MenuItem>
                ))}
                <MenuSep />
                <MenuLabel>Density</MenuLabel>
                {([['comfortable', 'Comfortable', <Rows3 key="c" size={15} />], ['compact', 'Compact', <Rows4 key="k" size={15} />]] as const).map(([v, l, icon]) => (
                  <MenuItem key={v} icon={icon} active={density === v} hint={density === v ? <Check size={14} className="text-[#102638]" /> : undefined}
                    onClick={() => { setDensity(v); close(); }}>{l}</MenuItem>
                ))}
              </>
            )}
          </Popover>
        )}
        {perm === 'default' && (
          <IconButton tone="onDark" label="Turn on desktop notifications" className="hidden sm:inline-flex"
            onClick={() => Notification.requestPermission().then(setPerm)}><BellOff size={18} /></IconButton>
        )}
        <IconButton tone="onDark" label="Keyboard shortcuts (?)" className="hidden md:inline-flex" onClick={() => setOverlay('shortcuts')}><Keyboard size={18} /></IconButton>
        <IconButton tone="onDark" label="Mail accounts" onClick={() => setOverlay('accounts')}><Settings2 size={18} /></IconButton>
        <Popover align="end" width={250} trigger={({ toggle, ref: r }) => (
          <button ref={r} type="button" onClick={toggle} aria-label="Account menu" className="ml-1 rounded-full ring-2 ring-white/15 hover:ring-[#C3A16A] transition">
            <Avatar name={user?.name} email={user?.email} size={32} />
          </button>
        )}>
          {(close) => (
            <>
              <div className="px-3 pt-1.5 pb-2.5 border-b border-slate-100 mb-1">
                <p className="text-[13px] font-semibold text-slate-800 truncate">{user?.name}</p>
                <p className="text-[11.5px] text-slate-400 truncate">{user?.email}</p>
              </div>
              <MenuItem icon={<LayoutDashboard size={15} />} onClick={() => { close(); if (window.opener && !window.opener.closed) { try { window.opener.focus(); return; } catch { /* fall through */ } } router.push('/admin'); }}>Admin console</MenuItem>
              <MenuItem icon={<Settings2 size={15} />} onClick={() => { setOverlay('accounts'); close(); }}>Mail accounts</MenuItem>
              <MenuItem icon={<Keyboard size={15} />} hint="?" onClick={() => { setOverlay('shortcuts'); close(); }}>Keyboard shortcuts</MenuItem>
              {perm !== 'unsupported' && (
                <MenuItem icon={<Bell size={15} />} hint={perm === 'granted' ? 'On' : perm === 'denied' ? 'Blocked' : undefined}
                  onClick={() => { if (perm === 'default') Notification.requestPermission().then(setPerm); close(); }}>Desktop notifications</MenuItem>
              )}
              <MenuSep />
              <MenuItem icon={<LogOut size={15} />} onClick={async () => { close(); await logout(); router.replace('/login?next=/mail'); }}>Sign out</MenuItem>
            </>
          )}
        </Popover>
      </div>
    </header>
  );
});

export default MailTopBar;

function FilterForm({ filters, onApply, onClose }: { filters: MailFilters; onApply: (f: Partial<MailFilters>) => void; onClose: () => void }) {
  const { data: accounts = [] } = useMailAccounts();
  const [f, setF] = useState<MailFilters>(filters);
  const set = (p: Partial<MailFilters>) => setF((x) => ({ ...x, ...p }));
  return (
    <form className="px-3 pt-1 pb-2 space-y-3" onSubmit={(e) => { e.preventDefault(); onApply(f); }}>
      <p className="text-[12.5px] font-bold text-[#102638]">Search filters</p>
      <Field label="From"><input value={f.from || ''} onChange={(e) => set({ from: e.target.value || undefined })} placeholder="Name or email" className={inputCls + ' h-9 text-[13px]'} /></Field>
      {accounts.length > 1 && (
        <Field label="Account">
          <select value={f.accountId || ''} onChange={(e) => set({ accountId: e.target.value || undefined })} className={inputCls + ' h-9 text-[13px]'}>
            <option value="">All accounts</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)}
          </select>
        </Field>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Field label="After"><input type="date" value={f.after?.slice(0, 10) || ''} onChange={(e) => set({ after: e.target.value || undefined })} className={inputCls + ' h-9 text-[13px] px-2'} /></Field>
        <Field label="Before"><input type="date" value={f.before?.slice(0, 10) || ''} onChange={(e) => set({ before: e.target.value || undefined })} className={inputCls + ' h-9 text-[13px] px-2'} /></Field>
      </div>
      <label className="flex items-center gap-2.5 text-[13px] text-slate-700 cursor-pointer select-none">
        <input type="checkbox" checked={!!f.hasAttachments} onChange={(e) => set({ hasAttachments: e.target.checked || undefined })} className="w-4 h-4 accent-[#102638]" />
        Has attachment
      </label>
      <div className="flex justify-end gap-2 pt-1">
        <Button size="sm" variant="ghost" onClick={() => { onApply({ from: undefined, accountId: undefined, after: undefined, before: undefined, hasAttachments: undefined }); onClose(); }}>Reset</Button>
        <Button size="sm" variant="primary" type="submit">Apply</Button>
      </div>
    </form>
  );
}

/** Active filter chips under the top bar. */
export function FilterChips() {
  const { filters, setFilters } = useMail();
  const { data: accounts = [] } = useMailAccounts();
  const chips: { key: keyof MailFilters; label: string; icon: React.ReactNode }[] = [];
  if (filters.from) chips.push({ key: 'from', label: `From: ${filters.from}`, icon: <AtSign size={12} /> });
  if (filters.accountId) {
    const a = accounts.find((x) => x.id === filters.accountId);
    chips.push({ key: 'accountId', label: a?.email || 'Account', icon: <span className="w-2 h-2 rounded-full" style={{ background: a?.color }} /> });
  }
  if (filters.hasAttachments) chips.push({ key: 'hasAttachments', label: 'Has attachment', icon: <Paperclip size={12} /> });
  if (filters.after) chips.push({ key: 'after', label: `After ${format(new Date(filters.after), 'd MMM yyyy')}`, icon: <Calendar size={12} /> });
  if (filters.before) chips.push({ key: 'before', label: `Before ${format(new Date(filters.before), 'd MMM yyyy')}`, icon: <Calendar size={12} /> });
  if (!chips.length) return null;
  return (
    <div className="shrink-0 flex items-center gap-1.5 px-3 sm:px-4 py-2 bg-white border-b border-slate-200/70 overflow-x-auto scrollbar-hide">
      {chips.map((c) => (
        <span key={c.key} className="inline-flex items-center gap-1.5 h-7 pl-2.5 pr-1 rounded-full bg-[#102638]/[0.06] text-[12px] font-semibold text-[#102638] whitespace-nowrap">
          {c.icon}{c.label}
          <button type="button" aria-label={`Remove filter ${c.label}`} onClick={() => setFilters({ [c.key]: undefined } as any)}
            className="w-5 h-5 rounded-full flex items-center justify-center hover:bg-[#102638]/10"><X size={12} /></button>
        </span>
      ))}
    </div>
  );
}
