'use client';
import { memo } from 'react';
import { Archive, Check, Clock, MailOpen, Mail, Paperclip, Pin, Star, Trash2, AlertCircle } from 'lucide-react';
import type { MailAccount, MessageListItem } from '@/lib/mail/types';
import { displayName, listDate } from '@/lib/mail/format';
import type { Density } from '@/lib/mail/store';
import { Avatar, Popover, cx } from '../ui';
import { TimePicker } from '../menus';

export interface RowProps {
  m: MessageListItem;
  account?: MailAccount;
  showAccount: boolean;
  density: Density;
  wide: boolean;
  selected: boolean;
  selecting: boolean;
  active: boolean;
  focused: boolean;
  sentView: boolean;
  onOpen: (m: MessageListItem) => void;
  onToggle: (m: MessageListItem, shift: boolean) => void;
  onAction: (m: MessageListItem, action: string, value?: string) => void;
}

function RowImpl({ m, account, showAccount, density, wide, selected, selecting, active, focused, sentView, onOpen, onToggle, onAction }: RowProps) {
  const unread = !m.seen;
  const compact = density === 'compact';
  const who = sentView ? `To: ${(m.to || []).map((a) => displayName(a)).join(', ') || '(no recipients)'}` : displayName(m);
  const subject = m.subject?.trim() || '(no subject)';

  const check = (
    <span role="checkbox" aria-checked={selected} aria-label={`Select conversation from ${who}`} tabIndex={-1}
      onClick={(e) => { e.stopPropagation(); onToggle(m, e.shiftKey); }}
      className={cx('flex items-center justify-center rounded-md border transition-colors cursor-pointer shrink-0',
        compact ? 'w-4 h-4' : 'w-[18px] h-[18px]',
        selected ? 'bg-[#102638] border-[#102638] text-white' : 'border-slate-300 bg-white hover:border-[#102638]')}>
      {selected && <Check size={12} strokeWidth={3} />}
    </span>
  );

  // Comfortable rows show the avatar, which turns into the checkbox on hover / while selecting.
  const lead = compact ? (
    <span className="w-5 flex items-center justify-center shrink-0">{check}</span>
  ) : (
    <span className="relative w-9 h-9 shrink-0" onClick={(e) => { e.stopPropagation(); onToggle(m, e.shiftKey); }}>
      <span className={cx('absolute inset-0 transition-opacity', (selected || selecting) ? 'opacity-0' : 'group-hover:opacity-0')}>
        <Avatar name={sentView ? displayName(m.to?.[0]) : m.fromName} email={sentView ? m.to?.[0]?.email : m.fromEmail} size={36} />
      </span>
      <span className={cx('absolute inset-0 flex items-center justify-center transition-opacity', (selected || selecting) ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')}>{check}</span>
    </span>
  );

  const star = (
    <button type="button" aria-label={m.flagged ? 'Unstar' : 'Star'} aria-pressed={m.flagged}
      onClick={(e) => { e.stopPropagation(); onAction(m, m.flagged ? 'unstar' : 'star'); }}
      className={cx('w-6 h-6 flex items-center justify-center rounded-md shrink-0 transition-colors', m.flagged ? 'text-[#C3A16A]' : 'text-slate-300 hover:text-slate-500')}>
      <Star size={15} fill={m.flagged ? 'currentColor' : 'none'} />
    </button>
  );

  const meta = (
    <span className="flex items-center gap-1.5 shrink-0">
      {m.priority === 'high' && <AlertCircle size={13} className="text-rose-500" aria-label="High priority" />}
      {m.pinned && <Pin size={12} className="text-slate-400" aria-label="Pinned" />}
      {m.hasAttachments && <Paperclip size={13} className="text-slate-400" aria-label="Has attachments" />}
      {m.snoozedUntil && <Clock size={13} className="text-amber-600" aria-label="Snoozed" />}
      <time dateTime={m.date} className={cx('text-[11.5px] tabular-nums whitespace-nowrap', unread ? 'font-bold text-[#102638]' : 'text-slate-400')}>{listDate(m.date)}</time>
    </span>
  );

  const quick = (
    <span className="absolute right-2 top-1/2 -translate-y-1/2 hidden group-hover:flex items-center gap-0.5 rounded-lg bg-white/95 backdrop-blur px-1 py-0.5 shadow-[0_2px_10px_-2px_rgba(16,38,56,0.18)] ring-1 ring-slate-200/70"
      onClick={(e) => e.stopPropagation()}>
      <Quick label="Archive (e)" onClick={() => onAction(m, 'archive')}><Archive size={15} /></Quick>
      <Quick label="Delete (#)" onClick={() => onAction(m, 'trash')}><Trash2 size={15} /></Quick>
      <Quick label={unread ? 'Mark as read' : 'Mark as unread (u)'} onClick={() => onAction(m, unread ? 'read' : 'unread')}>{unread ? <MailOpen size={15} /> : <Mail size={15} />}</Quick>
      <Popover align="end" width={260} trigger={({ toggle, ref }) => <Quick refEl={ref} label="Snooze" onClick={toggle}><Clock size={15} /></Quick>}>
        {(close) => <TimePicker kind="snooze" onPick={(iso) => onAction(m, 'snooze', iso)} onClose={close} />}
      </Popover>
    </span>
  );

  const labels = m.labels?.length > 0 && (
    <span className="flex items-center gap-1 shrink-0">
      {m.labels.slice(0, 2).map((l) => (
        <span key={l} className="h-[18px] px-1.5 rounded-md bg-[#C3A16A]/15 text-[#7A5E2E] text-[10.5px] font-semibold leading-[18px] max-w-[90px] truncate">{l}</span>
      ))}
    </span>
  );

  const accountDot = showAccount && account && (
    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: account.color }} title={account.email} aria-label={`Account ${account.email}`} />
  );

  return (
    <div role="option" aria-selected={active} data-id={m.id} tabIndex={focused ? 0 : -1}
      onClick={(e) => (e.metaKey || e.ctrlKey ? onToggle(m, false) : onOpen(m))}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(m); }}
      className={cx('group relative flex cursor-pointer select-none border-b border-slate-100 transition-colors outline-none',
        compact ? 'items-center gap-3 px-3 sm:px-4' : 'items-start gap-3 px-3 sm:px-4',
        compact ? (wide ? 'h-10' : 'py-2') : wide ? 'py-3' : 'py-3',
        active ? 'bg-[#102638]/[0.06]' : selected ? 'bg-[#C3A16A]/[0.10]' : unread ? 'bg-white hover:bg-[#F7F5F0]/70' : 'bg-[#FBFAF7] hover:bg-[#F7F5F0]',
        focused && 'ring-2 ring-inset ring-[#C3A16A]/60')}>
      {/* Unread / account accent bar */}
      {unread && <span aria-hidden className="absolute left-0 top-0 bottom-0 w-[3px]" style={{ background: showAccount && account ? account.color : '#C3A16A' }} />}

      {wide ? (
        <>
          <span className={cx('flex items-center gap-2 shrink-0', !compact && 'self-center')}>{lead}{star}</span>
          <span className={cx('w-44 xl:w-52 shrink-0 flex items-center gap-1.5 min-w-0', !compact && 'self-center')}>
            {accountDot}
            <span className={cx('truncate text-[13.5px]', unread ? 'font-bold text-slate-900' : 'text-slate-600')}>{who}</span>
            {m.threadCount > 1 && <span className="text-[11px] text-slate-400 shrink-0">{m.threadCount}</span>}
          </span>
          <span className={cx('flex-1 min-w-0 flex items-center gap-2', !compact && 'self-center')}>
            {labels}
            <span className="truncate text-[13.5px]">
              <span className={unread ? 'font-semibold text-slate-900' : 'text-slate-700'}>{subject}</span>
              <span className="text-slate-400"> — {m.snippet}</span>
            </span>
          </span>
          <span className={cx('shrink-0 group-hover:invisible', !compact && 'self-center')}>{meta}</span>
        </>
      ) : (
        <>
          {lead}
          <span className="flex-1 min-w-0">
            <span className="flex items-center gap-2 min-w-0">
              {accountDot}
              <span className={cx('truncate text-[13.5px] flex-1 min-w-0', unread ? 'font-bold text-slate-900' : 'text-slate-600 font-medium')}>
                {who}{m.threadCount > 1 && <span className="ml-1.5 text-[11px] font-medium text-slate-400">{m.threadCount}</span>}
              </span>
              <span className="group-hover:invisible">{meta}</span>
            </span>
            <span className="flex items-center gap-2 min-w-0 mt-0.5">
              <span className={cx('truncate text-[13px] flex-1 min-w-0', unread ? 'font-semibold text-slate-900' : 'text-slate-700')}>{subject}</span>
              {labels}
              {!compact && <span className="-mr-1">{star}</span>}
            </span>
            {!compact && <span className="block truncate text-[12.5px] text-slate-400 mt-0.5 pr-6">{m.snippet}</span>}
          </span>
        </>
      )}
      {quick}
    </div>
  );
}

function Quick({ label, onClick, children, refEl }: { label: string; onClick: () => void; children: React.ReactNode; refEl?: React.Ref<any> }) {
  return (
    <button ref={refEl} type="button" aria-label={label} title={label} onClick={(e) => { e.stopPropagation(); onClick(); }}
      className="w-7 h-7 flex items-center justify-center rounded-md text-slate-500 hover:text-[#102638] hover:bg-slate-100">
      {children}
    </button>
  );
}

export default memo(RowImpl);
