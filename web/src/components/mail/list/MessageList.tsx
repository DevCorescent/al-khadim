'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Archive, Bell, Check, ChevronDown, Clock, FolderInput, Inbox, Mail, MailOpen, Megaphone, Minus, MoreHorizontal, RefreshCw, Star, Tag,
  Trash2, Users, X, ShieldAlert, Menu, CircleSlash, Sparkles,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { errorText, useMailAccounts, useMailCounts, useMessageAction } from '@/lib/mail/api';
import { useMail } from '@/lib/mail/store';
import type { MailCategory, MessageListItem } from '@/lib/mail/types';
import { CATEGORY_LABELS } from '@/lib/mail/format';
import { Skeleton } from '@/components/ui/Loaders';
import { IconButton, MenuItem, Popover, cx } from '../ui';
import { LabelMenu, MoveMenu, TimePicker } from '../menus';
import { useAccountMap, useCurrentList, type Layout } from '../hooks';
import MessageRow from './MessageRow';
import OutboxList from './OutboxList';
import EmptyState from '../EmptyState';
import { FilterChips } from '../MailTopBar';
import ConfirmDialog from '@/components/admin/ConfirmDialog';

const CATEGORY_ICONS: Record<MailCategory, typeof Inbox> = { primary: Inbox, updates: Bell, promotions: Megaphone, social: Users, notifications: Sparkles };

export const VIEW_TITLES: Record<string, string> = {
  inbox: 'Inbox', unread: 'Unread', starred: 'Starred', snoozed: 'Snoozed', sent: 'Sent', drafts: 'Drafts', scheduled: 'Scheduled',
  archive: 'Archive', trash: 'Trash', spam: 'Spam', folder: 'Folder', all: 'All mail',
};

export default function MessageList({ layout, wide, onMenu, onOpenDraft }: { layout: Layout; wide: boolean; onMenu?: () => void; onOpenDraft: (id: string) => void }) {
  const { view, accountId, label, category, setCategory, filters, openId, open, selected, setSelected, toggleSelect, density, focusIndex, setFocusIndex, kbdNav } = useMail();
  const { items, isLoading, isError, error, fetchNextPage, hasNextPage, isFetchingNextPage, refetch, isRefetching } = useCurrentList();
  const accountMap = useAccountMap();
  const { data: accounts = [] } = useMailAccounts();
  const { data: counts } = useMailCounts();
  const act = useMessageAction();
  const qc = useQueryClient();
  const scroller = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const lastToggled = useRef<string | null>(null);

  const searching = !!(filters.q || filters.from || filters.hasAttachments || filters.after || filters.before || filters.accountId);
  const showTabs = view === 'inbox' && !label && !searching;
  const showAccount = !accountId && accounts.length > 1 && !filters.accountId;
  const sentView = view === 'sent' || view === 'drafts';

  // Infinite scroll
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasNextPage) return;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting && !isFetchingNextPage) fetchNextPage(); }, { root: scroller.current, rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, items.length]);

  // Keep the keyboard-focused row in view.
  useEffect(() => {
    const id = items[focusIndex]?.id;
    if (!id) return;
    scroller.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [focusIndex, items]);

  useEffect(() => { scroller.current?.scrollTo({ top: 0 }); }, [view, accountId, label, category, filters]);

  const onOpen = useCallback((m: MessageListItem) => {
    const i = items.findIndex((x) => x.id === m.id);
    if (i >= 0) setFocusIndex(i);
    if (view === 'drafts') { onOpenDraft(m.id); return; }
    open(m.id);
  }, [items, open, setFocusIndex, view, onOpenDraft]);

  const onToggle = useCallback((m: MessageListItem, shift: boolean) => {
    if (shift && lastToggled.current) {
      const a = items.findIndex((x) => x.id === lastToggled.current);
      const b = items.findIndex((x) => x.id === m.id);
      if (a >= 0 && b >= 0) {
        const range = items.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.id);
        setSelected(Array.from(new Set([...useMail.getState().selected, ...range])));
        return;
      }
    }
    lastToggled.current = m.id;
    toggleSelect(m.id);
  }, [items, setSelected, toggleSelect]);

  const onAction = useCallback((m: MessageListItem, action: string, value?: string) => {
    if (['archive', 'trash', 'spam', 'snooze', 'delete'].includes(action) && openId === m.id) open(null);
    act.mutate({ ids: [m.id], action: action as any, value });
  }, [act, open, openId]);

  // Pull to refresh (touch)
  const pull = useRef<{ y: number; active: boolean }>({ y: 0, active: false });
  const [pullPx, setPullPx] = useState(0);
  const onTouchStart = (e: React.TouchEvent) => { if ((scroller.current?.scrollTop || 0) <= 0) pull.current = { y: e.touches[0].clientY, active: true }; };
  const onTouchMove = (e: React.TouchEvent) => { if (pull.current.active) setPullPx(Math.max(0, Math.min(80, (e.touches[0].clientY - pull.current.y) * 0.5))); };
  const onTouchEnd = () => {
    if (pull.current.active && pullPx > 56) { refetch(); qc.invalidateQueries({ queryKey: ['mail', 'counts'] }); }
    pull.current.active = false; setPullPx(0);
  };

  const title = label ? label : view === 'folder' ? 'Folder' : VIEW_TITLES[view];
  const scopeAccount = accountId ? accountMap[accountId] : null;
  const allSelected = items.length > 0 && selected.length === items.length;

  if (view === 'scheduled') return (
    <Shell title="Scheduled" sub={scopeAccount?.email} layout={layout} onMenu={onMenu}>
      <OutboxList />
    </Shell>
  );

  const errorStatus = (error as any)?.response?.status;

  return (
    <Shell title={searching ? 'Search results' : title} sub={scopeAccount ? scopeAccount.email : searching ? undefined : accounts.length > 1 ? 'All accounts' : undefined}
      accent={scopeAccount?.color} layout={layout} onMenu={onMenu}
      tools={
        <>
          <IconButton label="Refresh" onClick={() => { refetch(); qc.invalidateQueries({ queryKey: ['mail', 'counts'] }); }}>
            <RefreshCw size={15} className={cx(isRefetching && 'animate-spin')} />
          </IconButton>
          {view === 'trash' || view === 'spam' ? (
            <EmptyFolderButton view={view} disabled={!items.length} ids={items.map((m) => m.id)} />
          ) : null}
        </>
      }>
      {/* Bulk bar / select-all row */}
      <div className={cx('h-11 shrink-0 items-center gap-1 px-3 sm:px-4 border-b border-slate-200/70 bg-white', layout === 'mobile' && !selected.length ? 'hidden' : 'flex')}>
        <button type="button" role="checkbox" aria-checked={allSelected ? true : selected.length ? 'mixed' : false} aria-label="Select all"
          onClick={() => setSelected(allSelected || selected.length ? [] : items.map((m) => m.id))}
          className={cx('w-[18px] h-[18px] rounded-md border flex items-center justify-center mr-2 shrink-0',
            selected.length ? 'bg-[#102638] border-[#102638] text-white' : 'border-slate-300 bg-white hover:border-[#102638]')}>
          {allSelected ? <Check size={12} strokeWidth={3} /> : selected.length ? <Minus size={12} strokeWidth={3} /> : null}
        </button>
        <AnimatePresence mode="wait" initial={false}>
          {selected.length ? (
            <motion.div key="bulk" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}
              className="flex items-center gap-0.5 min-w-0 flex-1">
              <span className="text-[12.5px] font-semibold text-[#102638] mr-2 whitespace-nowrap">{selected.length} selected</span>
              <BulkActions ids={selected} view={view} onDone={() => setSelected([])} />
              <IconButton label="Clear selection" className="ml-auto" onClick={() => setSelected([])}><X size={15} /></IconButton>
            </motion.div>
          ) : (
            <motion.div key="info" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}
              className="flex items-center gap-2 min-w-0 flex-1 text-[12px] text-slate-400">
              <span className="truncate">{isLoading ? 'Loading…' : items.length ? `${items.length}${hasNextPage ? '+' : ''} conversation${items.length === 1 ? '' : 's'}` : ''}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {showTabs && <CategoryTabs value={category} onChange={setCategory} counts={counts?.categories} compact={!wide} />}

      <div ref={scroller} role="listbox" aria-label={`${title} messages`} aria-multiselectable
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain"
        onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
        {pullPx > 0 && (
          <div className="flex items-center justify-center text-slate-400" style={{ height: pullPx }}>
            <RefreshCw size={16} style={{ transform: `rotate(${pullPx * 4}deg)` }} className={cx(pullPx > 56 && 'text-[#102638]')} />
          </div>
        )}
        {isLoading ? <ListSkeleton density={density} wide={wide} /> : isError ? (
          <EmptyState icon={<CircleSlash size={26} />} title={errorStatus === 404 ? 'Mail isn’t available yet' : 'Couldn’t load messages'}
            body={errorText(error, 'Check your connection and try again.')} action={{ label: 'Try again', onClick: () => refetch() }} />
        ) : items.length === 0 ? (
          <ViewEmpty view={view} searching={searching} category={showTabs ? category : null} />
        ) : (
          <>
            {items.map((m, i) => (
              <MessageRow key={m.id} m={m} account={accountMap[m.accountId]} showAccount={showAccount} density={density} wide={wide}
                selected={selected.includes(m.id)} selecting={selected.length > 0} active={openId === m.id} focused={kbdNav && focusIndex === i && !openId}
                sentView={sentView} onOpen={onOpen} onToggle={onToggle} onAction={onAction} />
            ))}
            <div ref={sentinel} className="h-px" />
            {isFetchingNextPage && <ListSkeleton density={density} wide={wide} rows={3} />}
            {!hasNextPage && items.length > 12 && <p className="text-center text-[11.5px] text-slate-400 py-6">That’s everything.</p>}
          </>
        )}
      </div>
    </Shell>
  );
}

function Shell({ title, sub, accent, tools, children, layout, onMenu }: {
  title: string; sub?: string; accent?: string; tools?: React.ReactNode; children: React.ReactNode; layout: Layout; onMenu?: () => void;
}) {
  return (
    <section aria-label={title} className="h-full flex flex-col min-w-0 bg-white">
      <header className="h-14 shrink-0 flex items-center gap-2 px-3 sm:px-4 border-b border-slate-200/70">
        {layout !== 'desktop' && onMenu && <IconButton label="Folders" onClick={onMenu} className="-ml-1"><Menu size={18} /></IconButton>}
        {accent && <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: accent }} />}
        <div className="min-w-0 flex-1">
          <h1 className="text-[15.5px] font-bold text-[#102638] leading-tight truncate">{title}</h1>
          {sub && <p className="text-[11.5px] text-slate-400 leading-tight truncate">{sub}</p>}
        </div>
        <div className="flex items-center gap-0.5">{tools}</div>
      </header>
      <FilterChips />
      {children}
    </section>
  );
}

function CategoryTabs({ value, onChange, counts, compact }: { value: MailCategory; onChange: (c: MailCategory) => void; counts?: Partial<Record<MailCategory, number>>; compact: boolean }) {
  const cats = Object.keys(CATEGORY_LABELS) as MailCategory[];
  return (
    <div role="tablist" aria-label="Inbox categories" className="shrink-0 flex items-stretch gap-1 px-2 sm:px-3 border-b border-slate-200/70 bg-white overflow-x-auto scrollbar-hide">
      {cats.map((c) => {
        const Icon = CATEGORY_ICONS[c];
        const on = value === c;
        const n = counts?.[c] || 0;
        return (
          <button key={c} role="tab" aria-selected={on} onClick={() => onChange(c)} title={CATEGORY_LABELS[c]}
            className={cx('relative flex items-center gap-1.5 h-10 px-2.5 text-[12.5px] whitespace-nowrap transition-colors shrink-0',
              on ? 'text-[#102638] font-semibold' : 'text-slate-500 hover:text-[#102638]')}>
            <Icon size={14} className={on ? 'text-[#C3A16A]' : 'text-slate-400'} />
            <span className={cx(compact && !on && 'sr-only')}>{CATEGORY_LABELS[c]}</span>
            {n > 0 && (
              <span className={cx('min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-bold leading-[18px] text-center',
                on ? 'bg-[#102638] text-white' : 'bg-slate-100 text-slate-500')}>{n > 99 ? '99+' : n}</span>
            )}
            {on && <motion.span layoutId="mail-cat-underline" className="absolute left-2 right-2 bottom-0 h-[2px] rounded-full bg-[#102638]" />}
          </button>
        );
      })}
    </div>
  );
}

export function BulkActions({ ids, view, onDone }: { ids: string[]; view: string; onDone: () => void }) {
  const act = useMessageAction();
  const run = (action: any, value?: string) => { act.mutate({ ids, action, value }); if (!['read', 'unread', 'star', 'unstar', 'label', 'unlabel'].includes(action)) onDone(); };
  return (
    <div className="flex items-center gap-0.5">
      {view !== 'archive' && <IconButton label="Archive" onClick={() => run('archive')}><Archive size={16} /></IconButton>}
      {view === 'trash'
        ? <IconButton label="Delete forever" onClick={() => run('delete')}><Trash2 size={16} className="text-red-500" /></IconButton>
        : <IconButton label="Delete" onClick={() => run('trash')}><Trash2 size={16} /></IconButton>}
      <IconButton label="Mark as read" onClick={() => run('read')}><MailOpen size={16} /></IconButton>
      <IconButton label="Mark as unread" className="hidden sm:inline-flex" onClick={() => run('unread')}><Mail size={16} /></IconButton>
      <Popover width={260} trigger={({ toggle, ref }) => <IconButton ref={ref} label="Snooze" onClick={toggle}><Clock size={16} /></IconButton>}>
        {(close) => <TimePicker kind="snooze" onPick={(iso) => run('snooze', iso)} onClose={close} />}
      </Popover>
      <Popover width={240} trigger={({ toggle, ref }) => <IconButton ref={ref} label="More actions" onClick={toggle}><MoreHorizontal size={16} /></IconButton>}>
        {(close) => (
          <>
            <MenuItem icon={<Mail size={15} />} onClick={() => { run('unread'); close(); }}>Mark as unread</MenuItem>
            <MenuItem icon={<Star size={15} />} onClick={() => { run('star'); close(); }}>Star</MenuItem>
            <MenuItem icon={<Star size={15} />} onClick={() => { run('unstar'); close(); }}>Remove star</MenuItem>
            {view === 'spam'
              ? <MenuItem icon={<Inbox size={15} />} onClick={() => { run('notspam'); close(); }}>Not spam</MenuItem>
              : <MenuItem icon={<ShieldAlert size={15} />} onClick={() => { run('spam'); close(); }}>Report spam</MenuItem>}
            <Popover width={260} trigger={({ toggle, ref }) => <span ref={ref}><MenuItem icon={<FolderInput size={15} />} hint={<ChevronDown size={13} className="-rotate-90" />} onClick={toggle}>Move to…</MenuItem></span>}>
              {(c2) => <MoveMenu ids={ids} onClose={() => { c2(); close(); }} onDone={onDone} />}
            </Popover>
            <Popover width={260} trigger={({ toggle, ref }) => <span ref={ref}><MenuItem icon={<Tag size={15} />} hint={<ChevronDown size={13} className="-rotate-90" />} onClick={toggle}>Label as…</MenuItem></span>}>
              {(c2) => <LabelMenu ids={ids} onClose={() => { c2(); close(); }} />}
            </Popover>
          </>
        )}
      </Popover>
    </div>
  );
}

function EmptyFolderButton({ view, ids, disabled }: { view: string; ids: string[]; disabled: boolean }) {
  const act = useMessageAction();
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <button disabled={disabled} onClick={() => setConfirm(true)}
        className="h-8 px-2.5 rounded-lg text-[12px] font-semibold text-red-600 hover:bg-red-50 disabled:opacity-40 disabled:pointer-events-none">
        Empty {view === 'trash' ? 'Trash' : 'Spam'}
      </button>
      {confirm && (
        <ConfirmInline title={`Delete ${ids.length} conversation${ids.length === 1 ? '' : 's'} forever?`} body="This can’t be undone. Only the loaded conversations are deleted."
          onCancel={() => setConfirm(false)} onConfirm={() => { act.mutate({ ids, action: 'delete' }); setConfirm(false); }} />
      )}
    </>
  );
}

function ConfirmInline({ title, body, onCancel, onConfirm }: { title: string; body: string; onCancel: () => void; onConfirm: () => void }) {
  return <ConfirmDialog open title={title} tone="danger" confirmLabel="Delete forever" onCancel={onCancel} onConfirm={onConfirm}>{body}</ConfirmDialog>;
}

function ListSkeleton({ density, wide, rows = 9 }: { density: string; wide: boolean; rows?: number }) {
  const compact = density === 'compact';
  return (
    <div role="status" aria-label="Loading messages">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={cx('flex gap-3 px-4 border-b border-slate-100', compact ? 'h-10 items-center' : 'py-3.5 items-start')}>
          {!compact && <Skeleton className="w-9 h-9 rounded-full shrink-0" />}
          {compact && <Skeleton className="w-4 h-4 rounded shrink-0" />}
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex items-center gap-3">
              <Skeleton className="h-3" style={{ width: `${30 + ((i * 17) % 25)}%` }} />
              <Skeleton className="h-2.5 w-10 ml-auto" />
            </div>
            {!compact && <Skeleton className="h-3" style={{ width: `${55 + ((i * 13) % 35)}%` }} />}
            {!compact && !wide && <Skeleton className="h-2.5" style={{ width: `${70 + ((i * 7) % 25)}%` }} />}
          </div>
        </div>
      ))}
    </div>
  );
}

function ViewEmpty({ view, searching, category }: { view: string; searching: boolean; category: MailCategory | null }) {
  const clear = useMail((s) => s.clearFilters);
  if (searching) return <EmptyState icon={<Inbox size={26} />} title="No messages match your search" body="Try different words or remove a filter." action={{ label: 'Clear search', onClick: clear }} />;
  const map: Record<string, [React.ReactNode, string, string]> = {
    inbox: [<Check key="i" size={26} />, category && category !== 'primary' ? `No ${CATEGORY_LABELS[category].toLowerCase()} right now` : 'You’re all caught up', 'New mail will appear here as it arrives.'],
    unread: [<MailOpen key="i" size={26} />, 'No unread mail', 'Everything has been read. Nice work.'],
    starred: [<Star key="i" size={26} />, 'No starred conversations', 'Star important mail to find it quickly here. Press s while reading.'],
    snoozed: [<Clock key="i" size={26} />, 'Nothing snoozed', 'Snoozed mail comes back to your inbox at the time you pick.'],
    sent: [<Mail key="i" size={26} />, 'Nothing sent yet', 'Mail you send appears here.'],
    drafts: [<Mail key="i" size={26} />, 'No drafts', 'Unsent messages are saved here automatically.'],
    archive: [<Archive key="i" size={26} />, 'Archive is empty', 'Archived mail leaves your inbox but stays searchable.'],
    spam: [<ShieldAlert key="i" size={26} />, 'No spam', 'Hooray, nothing suspicious here.'],
    trash: [<Trash2 key="i" size={26} />, 'Trash is empty', 'Deleted mail stays here until you empty it.'],
    folder: [<Inbox key="i" size={26} />, 'This folder is empty', ''],
    all: [<Inbox key="i" size={26} />, 'No mail yet', 'Messages from all your folders appear here.'],
  };
  const [icon, title, body] = map[view] || map.folder;
  return <EmptyState icon={icon} title={title} body={body} tone={view === 'inbox' ? 'gold' : 'navy'} />;
}
