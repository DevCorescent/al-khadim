'use client';
import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Archive, ArrowLeft, Building2, ChevronDown, ChevronLeft, ChevronRight, Clock, Forward, FolderInput, Image as ImageIcon, ListTodo, Mail,
  MailOpen, MoreHorizontal, Printer, Reply, ReplyAll, ShieldAlert, Star, Tag, Trash2, UserRound, Inbox, MailSearch, ExternalLink, Pin,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { errorText, useMailAccounts, useMessage, useMessageAction, useAiAvailability } from '@/lib/mail/api';
import { useMail } from '@/lib/mail/store';
import type { FullMessage, MessageListItem } from '@/lib/mail/types';
import { addrList, CATEGORY_LABELS, displayName, escapeHtml, fullDate, listDate, textToHtml } from '@/lib/mail/format';
import { Skeleton } from '@/components/ui/Loaders';
import { Avatar, IconButton, MenuItem, MenuSep, Popover, cx } from '../ui';
import { LabelMenu, MoveMenu, TimePicker } from '../menus';
import { useAccountMap, useCurrentList, type Layout } from '../hooks';
import EmptyState from '../EmptyState';
import MessageBody from './MessageBody';
import Attachments from './Attachments';
import { AiSummaryCard, SmartReplies } from './AiCard';
import CreateTaskDialog from './CreateTaskDialog';
import { replyDraft } from '../compose/replyBuilder';

export default function ReadingPane({ layout, showBack }: { layout: Layout; showBack: boolean }) {
  const openId = useMail((s) => s.openId);
  const [images, setImages] = useState(false);
  useEffect(() => setImages(false), [openId]);
  const { data: m, isLoading, isError, error, refetch } = useMessage(openId, images);

  if (!openId) {
    return (
      <div className="h-full flex items-center justify-center bg-[#FBFAF7]">
        <EmptyState icon={<MailSearch size={26} />} title="Select a conversation" body="Pick a message from the list to read it here. Press ? to see keyboard shortcuts." />
      </div>
    );
  }
  return (
    <div className="h-full flex flex-col min-w-0 bg-[#FBFAF7]">
      <ReaderToolbar m={m} showBack={showBack} layout={layout} />
      <div className="flex-1 min-h-0 overflow-y-auto" id="mail-reader-scroll">
        {isLoading ? <ReaderSkeleton /> : isError || !m ? (
          <EmptyState icon={<Mail size={26} />} title="Couldn’t open this message" body={errorText(error, 'It may have been moved or deleted.')} action={{ label: 'Try again', onClick: () => refetch() }} />
        ) : (
          <motion.div key={m.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            <Conversation m={m} imagesShown={images} onShowImages={() => setImages(true)} />
          </motion.div>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────── Toolbar ───────────────────────── */

function ReaderToolbar({ m, showBack, layout }: { m?: FullMessage; showBack: boolean; layout: Layout }) {
  const open = useMail((s) => s.open);
  const view = useMail((s) => s.view);
  const { items } = useCurrentList();
  const act = useMessageAction();
  const [taskOpen, setTaskOpen] = useState(false);
  const openId = useMail((s) => s.openId);
  const idx = items.findIndex((x) => x.id === openId);
  const threadIds = m ? Array.from(new Set([m.id, ...(m.thread || []).map((t) => t.id)])) : [];

  const advance = () => {
    if (layout === 'mobile') { open(null); return; }
    const next = items[idx + 1] || items[idx - 1];
    open(next && next.id !== openId ? next.id : null);
  };
  const run = (action: any, value?: string, leaves = true) => {
    if (!m) return;
    act.mutate({ ids: ['star', 'unstar', 'pin', 'unpin'].includes(action) ? [m.id] : threadIds, action, value });
    if (leaves) advance();
  };

  return (
    <div className="h-14 shrink-0 flex items-center gap-0.5 px-2 sm:px-3 border-b border-slate-200/70 bg-white">
      {showBack && <IconButton label="Back to list" onClick={() => open(null)} className="mr-1"><ArrowLeft size={18} /></IconButton>}
      {m && (
        <>
          {view !== 'archive' && <IconButton label="Archive (e)" onClick={() => run('archive')}><Archive size={17} /></IconButton>}
          {view === 'trash'
            ? <IconButton label="Delete forever" onClick={() => run('delete')}><Trash2 size={17} className="text-red-500" /></IconButton>
            : <IconButton label="Delete (#)" onClick={() => run('trash')}><Trash2 size={17} /></IconButton>}
          <IconButton label="Mark as unread (u)" onClick={() => { run('unread', undefined, false); open(null); }}><Mail size={17} /></IconButton>
          <Popover width={260} trigger={({ toggle, ref }) => <IconButton ref={ref} label="Snooze" onClick={toggle}><Clock size={17} /></IconButton>}>
            {(close) => <TimePicker kind="snooze" onPick={(iso) => run('snooze', iso)} onClose={close} />}
          </Popover>
          <span className="w-px h-5 bg-slate-200 mx-1 hidden sm:block" />
          <Popover width={260} trigger={({ toggle, ref }) => <IconButton ref={ref} label="Move to" onClick={toggle} className="hidden sm:inline-flex"><FolderInput size={17} /></IconButton>}>
            {(close) => <MoveMenu ids={threadIds} accountId={m.accountId} onClose={close} onDone={advance} />}
          </Popover>
          <Popover width={250} trigger={({ toggle, ref }) => <IconButton ref={ref} label="Labels" onClick={toggle} className="hidden sm:inline-flex"><Tag size={17} /></IconButton>}>
            {(close) => <LabelMenu ids={threadIds} current={m.labels} onClose={close} />}
          </Popover>
          <IconButton label="Create task" onClick={() => setTaskOpen(true)} className="hidden md:inline-flex"><ListTodo size={17} /></IconButton>
          <Popover align="end" width={240} trigger={({ toggle, ref }) => <IconButton ref={ref} label="More" onClick={toggle}><MoreHorizontal size={17} /></IconButton>}>
            {(close) => (
              <>
                <MenuItem icon={<ListTodo size={15} />} onClick={() => { setTaskOpen(true); close(); }}>Create task</MenuItem>
                <MenuItem icon={<Star size={15} />} hint="s" onClick={() => { run(m.flagged ? 'unstar' : 'star', undefined, false); close(); }}>{m.flagged ? 'Remove star' : 'Star'}</MenuItem>
                <MenuItem icon={<Pin size={15} />} onClick={() => { run(m.pinned ? 'unpin' : 'pin', undefined, false); close(); }}>{m.pinned ? 'Unpin' : 'Pin to top'}</MenuItem>
                <MenuItem icon={<MailOpen size={15} />} onClick={() => { run('read', undefined, false); close(); }}>Mark as read</MenuItem>
                {view === 'spam'
                  ? <MenuItem icon={<Inbox size={15} />} onClick={() => { run('notspam'); close(); }}>Not spam</MenuItem>
                  : <MenuItem icon={<ShieldAlert size={15} />} onClick={() => { run('spam'); close(); }}>Report spam</MenuItem>}
                <MenuSep />
                <MenuItem icon={<Printer size={15} />} onClick={() => { printMessage(m); close(); }}>Print</MenuItem>
              </>
            )}
          </Popover>
          <div className="ml-auto flex items-center gap-0.5">
            {idx >= 0 && items.length > 1 && (
              <>
                <span className="hidden lg:inline text-[11.5px] text-slate-400 tabular-nums mr-1">{idx + 1} of {items.length}</span>
                <IconButton label="Newer (k)" disabled={idx <= 0} onClick={() => open(items[idx - 1].id)}><ChevronLeft size={17} /></IconButton>
                <IconButton label="Older (j)" disabled={idx >= items.length - 1} onClick={() => open(items[idx + 1].id)}><ChevronRight size={17} /></IconButton>
              </>
            )}
            <IconButton label="Print" onClick={() => printMessage(m)} className="hidden lg:inline-flex"><Printer size={17} /></IconButton>
          </div>
          <CreateTaskDialog message={m} open={taskOpen} onClose={() => setTaskOpen(false)} />
        </>
      )}
    </div>
  );
}

/* ───────────────────────── Conversation ───────────────────────── */

function Conversation({ m, imagesShown, onShowImages }: { m: FullMessage; imagesShown: boolean; onShowImages: () => void }) {
  const accountMap = useAccountMap();
  const { data: accounts = [] } = useMailAccounts();
  const compose = useMail((s) => s.compose);
  const act = useMessageAction();
  const aiOn = useAiAvailability((s) => s.available);
  const account = accountMap[m.accountId];
  const mine = useMemo(() => new Set(accounts.map((a) => a.email.toLowerCase())), [accounts]);

  const earlier = useMemo(() => (m.thread || []).filter((t) => t.id !== m.id).sort((a, b) => +new Date(a.date) - +new Date(b.date)), [m]);
  const [expandAll, setExpandAll] = useState(false);
  const hiddenCount = !expandAll && earlier.length > 3 ? earlier.length - 2 : 0;
  const visibleEarlier = hiddenCount ? [earlier[0], ...earlier.slice(-1)] : earlier;

  const reply = (mode: 'reply' | 'replyAll' | 'forward', body = '') => compose(replyDraft(m, mode, accounts, body));
  const blocked = !imagesShown && !m.imagesShown && (!!m.remoteImages || /\sdata-src=/i.test(m.bodyHtml || ''));
  const recipients = (m.to?.length || 0) + (m.cc?.length || 0);
  const fromMe = mine.has(m.fromEmail.toLowerCase());

  return (
    <article className="max-w-[920px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6">
      {/* Subject */}
      <div className="flex items-start gap-3 mb-4">
        <h1 className="flex-1 text-[19px] sm:text-[21px] font-bold text-[#102638] leading-snug break-words">{m.subject || '(no subject)'}</h1>
        <button type="button" aria-label={m.flagged ? 'Unstar' : 'Star'} aria-pressed={m.flagged} onClick={() => act.mutate({ ids: [m.id], action: m.flagged ? 'unstar' : 'star', silent: true })}
          className={cx('mt-1 w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors', m.flagged ? 'text-[#C3A16A]' : 'text-slate-300 hover:text-slate-500 hover:bg-slate-100')}>
          <Star size={18} fill={m.flagged ? 'currentColor' : 'none'} />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 mb-4 -mt-2">
        {account && (
          <span className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md bg-white ring-1 ring-slate-200 text-[11.5px] font-medium text-slate-600">
            <span className="w-2 h-2 rounded-full" style={{ background: account.color }} />{account.email}
          </span>
        )}
        {m.category && m.category !== 'primary' && <span className="h-6 px-2 rounded-md bg-slate-100 text-[11.5px] font-medium text-slate-500 leading-6">{CATEGORY_LABELS[m.category]}</span>}
        {m.labels?.map((l) => (
          <span key={l} className="inline-flex items-center gap-1 h-6 pl-2 pr-1 rounded-md bg-[#C3A16A]/15 text-[11.5px] font-semibold text-[#7A5E2E]">
            {l}
            <button aria-label={`Remove label ${l}`} onClick={() => act.mutate({ ids: [m.id], action: 'unlabel', value: l })} className="w-4 h-4 rounded hover:bg-[#C3A16A]/25 flex items-center justify-center">×</button>
          </span>
        ))}
        <CrmChip m={m} />
      </div>

      {aiOn && <div className="mb-4"><AiSummaryCard messageId={m.id} cached={m.aiSummary} /></div>}

      {/* Earlier messages in the thread */}
      {visibleEarlier.length > 0 && (
        <div className="mb-3 rounded-2xl bg-white ring-1 ring-slate-200/70 overflow-hidden divide-y divide-slate-100">
          {visibleEarlier.map((t, i) => (
            <div key={t.id}>
              <ThreadItem item={t} />
              {hiddenCount > 0 && i === 0 && (
                <button onClick={() => setExpandAll(true)} className="w-full flex items-center justify-center gap-2 h-9 text-[12px] font-semibold text-slate-500 hover:bg-slate-50 border-t border-slate-100">
                  <span className="w-6 h-6 rounded-full bg-slate-100 flex items-center justify-center text-[11px] font-bold text-slate-600">{hiddenCount}</span> older messages
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* The open message */}
      <div className="rounded-2xl bg-white ring-1 ring-slate-200/70 shadow-[0_1px_2px_rgba(16,38,56,0.04),0_12px_32px_-20px_rgba(16,38,56,0.25)]">
        <div className="flex items-start gap-3 p-4 sm:p-5 pb-3">
          <Avatar name={m.fromName} email={m.fromEmail} size={40} />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-x-2 flex-wrap">
              <span className="text-[14px] font-bold text-slate-900">{displayName(m)}</span>
              <span className="text-[12.5px] text-slate-400 truncate">&lt;{m.fromEmail}&gt;</span>
            </div>
            <Recipients m={m} count={recipients} />
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <time className="hidden sm:block text-[12px] text-slate-400 mr-1 mt-1.5" dateTime={m.date}>{fullDate(m.date)}</time>
            <IconButton label="Reply (r)" onClick={() => reply('reply')}><Reply size={17} /></IconButton>
          </div>
        </div>
        <time className="sm:hidden block px-4 -mt-1 mb-2 text-[11.5px] text-slate-400" dateTime={m.date}>{fullDate(m.date)}</time>

        {blocked && (
          <div className="mx-4 sm:mx-5 mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-[#F7F5F0] ring-1 ring-[#C3A16A]/25 px-3 py-2 text-[12.5px] text-slate-600">
            <ImageIcon size={15} className="text-[#C3A16A]" />
            <span className="flex-1 min-w-[180px]">Images are hidden to protect your privacy.</span>
            <button onClick={onShowImages} className="font-semibold text-[#102638] hover:underline">Show images</button>
          </div>
        )}

        <div className="px-4 sm:px-5 pb-5">
          <MessageBody html={m.bodyHtml} text={m.bodyText} />
          <Attachments messageId={m.id} items={m.attachments || []} />
        </div>
      </div>

      {/* Reply area */}
      <div className="mt-4 space-y-3">
        {!fromMe && <SmartReplies messageId={m.id} onPick={(r) => reply('reply', textToHtml(r.text))} />}
        <div className="flex flex-wrap gap-2">
          <ReplyButton icon={<Reply size={15} />} label="Reply" onClick={() => reply('reply')} />
          {recipients > 1 && <ReplyButton icon={<ReplyAll size={15} />} label="Reply all" onClick={() => reply('replyAll')} />}
          <ReplyButton icon={<Forward size={15} />} label="Forward" onClick={() => reply('forward')} />
        </div>
      </div>
    </article>
  );
}

function ReplyButton({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-white ring-1 ring-slate-200 text-[13px] font-semibold text-slate-700 hover:ring-[#102638]/30 hover:text-[#102638] hover:shadow-[0_4px_14px_-8px_rgba(16,38,56,0.35)] transition">
      {icon}{label}
    </button>
  );
}

function Recipients({ m, count }: { m: FullMessage; count: number }) {
  const [open, setOpen] = useState(false);
  const first = addrList(m.to?.slice(0, 2));
  return (
    <div className="text-[12.5px] text-slate-500">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center gap-1 hover:text-slate-700 max-w-full">
        <span className="truncate">to {first || 'undisclosed recipients'}{count > 2 ? ` +${count - 2}` : ''}</span>
        <ChevronDown size={13} className={cx('transition-transform shrink-0', open && 'rotate-180')} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.dl initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden mt-2 grid grid-cols-[56px_1fr] gap-x-2 gap-y-1 text-[12px] rounded-xl bg-slate-50 p-3">
            <dt className="text-slate-400">From</dt><dd className="text-slate-700 break-all">{displayName(m)} &lt;{m.fromEmail}&gt;</dd>
            {!!m.to?.length && <><dt className="text-slate-400">To</dt><dd className="text-slate-700 break-all">{m.to.map((a) => a.name ? `${a.name} <${a.email}>` : a.email).join(', ')}</dd></>}
            {!!m.cc?.length && <><dt className="text-slate-400">Cc</dt><dd className="text-slate-700 break-all">{m.cc.map((a) => a.name ? `${a.name} <${a.email}>` : a.email).join(', ')}</dd></>}
            {!!m.replyTo?.length && <><dt className="text-slate-400">Reply-to</dt><dd className="text-slate-700 break-all">{m.replyTo.map((a) => a.email).join(', ')}</dd></>}
            <dt className="text-slate-400">Date</dt><dd className="text-slate-700">{fullDate(m.date)}</dd>
          </motion.dl>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Collapsed earlier message; expands to its full body (fetched with ?peek=1). */
function ThreadItem({ item }: { item: MessageListItem }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({
    queryKey: ['mail', 'message', item.id, 'peek'],
    queryFn: () => api.get<FullMessage>(`/mail/messages/${item.id}`, { params: { peek: 1 } }).then((r) => r.data),
    enabled: open,
    staleTime: 5 * 60_000,
  });
  return (
    <div>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-slate-50/70">
        <Avatar name={item.fromName} email={item.fromEmail} size={30} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="text-[13px] font-semibold text-slate-800 truncate">{displayName(item)}</span>
            <span className="ml-auto text-[11.5px] text-slate-400 shrink-0">{listDate(item.date)}</span>
          </span>
          {!open && <span className="block text-[12.5px] text-slate-500 truncate">{item.snippet}</span>}
        </span>
      </button>
      {open && (
        <div className="px-4 pb-4 pl-[58px]">
          {q.isLoading ? <div className="space-y-2"><Skeleton className="h-3 w-full" /><Skeleton className="h-3 w-3/4" /></div>
            : q.data ? <><MessageBody html={q.data.bodyHtml} text={q.data.bodyText} /><Attachments messageId={q.data.id} items={q.data.attachments || []} /></>
              : <p className="text-[12.5px] text-slate-400">Couldn’t load this message.</p>}
        </div>
      )}
    </div>
  );
}

function CrmChip({ m }: { m: FullMessage }) {
  const c = m.crm || {};
  const chips: { href: string; label: string; kind: string; icon: React.ReactNode }[] = [];
  if (c.client) chips.push({ href: `/admin/crm/clients/${c.client.id}`, label: c.client.name, kind: 'Client', icon: <Building2 size={12} /> });
  else if (c.contact?.clientId) chips.push({ href: `/admin/crm/clients/${c.contact.clientId}`, label: c.contact.name, kind: 'Contact', icon: <UserRound size={12} /> });
  if (c.candidate) chips.push({ href: `/admin/candidates/${c.candidate.id}`, label: c.candidate.name, kind: 'Candidate', icon: <UserRound size={12} /> });
  return (
    <>
      {chips.map((ch) => (
        <a key={ch.href} href={ch.href} target="_blank" rel="noopener noreferrer" title={`Open ${ch.kind.toLowerCase()} in a new tab`}
          className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md bg-[#102638] text-white text-[11.5px] font-semibold hover:bg-[#0B1B29]">
          {ch.icon}<span className="text-[#C3A16A]">{ch.kind}</span><span className="max-w-[160px] truncate">{ch.label}</span><ExternalLink size={11} className="opacity-60" />
        </a>
      ))}
    </>
  );
}

function ReaderSkeleton() {
  return (
    <div role="status" aria-label="Loading message" className="max-w-[920px] mx-auto px-4 sm:px-8 py-6 space-y-5">
      <Skeleton className="h-6 w-3/4" />
      <div className="flex gap-2"><Skeleton className="h-6 w-40 rounded-md" /><Skeleton className="h-6 w-20 rounded-md" /></div>
      <div className="rounded-2xl bg-white ring-1 ring-slate-200/70 p-5 space-y-5">
        <div className="flex items-center gap-3"><Skeleton className="w-10 h-10 rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-3 w-1/3" /><Skeleton className="h-2.5 w-1/4" /></div></div>
        <div className="space-y-2.5">{[100, 96, 88, 92, 60].map((w, i) => <Skeleton key={i} className="h-3" style={{ width: `${w}%` }} />)}</div>
        <div className="space-y-2.5">{[94, 80, 40].map((w, i) => <Skeleton key={i} className="h-3" style={{ width: `${w}%` }} />)}</div>
      </div>
    </div>
  );
}

/** Prints the open message through a hidden iframe (no scripts in the message itself). */
export function printMessage(m?: FullMessage) {
  if (!m) return;
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);
  const d = frame.contentDocument!;
  const meta = [['From', `${displayName(m)} <${m.fromEmail}>`], ['To', addrList(m.to)], ...(m.cc?.length ? [['Cc', addrList(m.cc)]] : []), ['Date', fullDate(m.date)]];
  d.open();
  d.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(m.subject || 'Message')}</title><style>
    body{font:13px/1.55 -apple-system,'Segoe UI',Arial,sans-serif;color:#111;margin:32px}
    h1{font-size:18px;margin:0 0 12px} table{border-collapse:collapse;margin-bottom:16px} td{padding:2px 12px 2px 0;vertical-align:top} td:first-child{color:#666}
    hr{border:0;border-top:1px solid #ddd;margin:16px 0} img{max-width:100%}
  </style></head><body><h1>${escapeHtml(m.subject || '(no subject)')}</h1><table>${meta.map(([k, v]) => `<tr><td>${k}</td><td>${escapeHtml(v)}</td></tr>`).join('')}</table><hr>${m.bodyHtml || textToHtml(m.bodyText || '')}${
    m.attachments?.filter((a) => !a.inline).length ? `<hr><p>Attachments: ${m.attachments.filter((a) => !a.inline).map((a) => escapeHtml(a.filename)).join(', ')}</p>` : ''
  }</body></html>`);
  d.close();
  setTimeout(() => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 1000);
  }, 250);
}
