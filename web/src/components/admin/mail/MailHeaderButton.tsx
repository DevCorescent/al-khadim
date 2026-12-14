'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, ExternalLink, Inbox, Mail, Plus, Paperclip } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import { useMailAccounts, useMailCounts } from '@/lib/mail/api';
import { useMailNotifications } from '@/lib/mail/useMailNotifications';
import { openMailWindow } from '@/lib/mail/openWindow';
import { displayName, listDate, avatarColor, initials } from '@/lib/mail/format';
import type { MessagesPage } from '@/lib/mail/types';
import { Skeleton } from '@/components/ui/Loaders';

const NAVY = '#102638';
const GOLD = '#C3A16A';

/**
 * Admin header mail icon: unread badge, a dropdown with the latest unread messages,
 * "Open Mail" (separate window) and new-mail toasts / desktop notifications (30 s poll).
 */
export default function MailHeaderButton() {
  const can = useCan();
  if (!can('mailbox', 'view')) return null;
  return <MailHeaderButtonInner />;
}

function MailHeaderButtonInner() {
  const can = useCan();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, right: 0 });
  const { data: accounts, isLoading: accLoading } = useMailAccounts();
  const hasAccounts = !!accounts?.length;
  const { data: counts } = useMailCounts(hasAccounts);
  const unread = counts?.total?.unread || 0;
  const [perm, setPerm] = useState<NotificationPermission | 'unsupported'>('unsupported');
  useEffect(() => { if (typeof Notification !== 'undefined') setPerm(Notification.permission); }, []);

  useMailNotifications({ enabled: hasAccounts, onClick: (n) => openMailWindow(`?open=${encodeURIComponent(n.id)}`) });

  const latest = useQuery({
    queryKey: ['mail', 'messages', { view: 'unread', header: true }],
    queryFn: () => api.get<MessagesPage>('/mail/messages', { params: { view: 'unread', limit: 5, threaded: 1 }, forbiddenToast: false }).then((r) => r.data.items.slice(0, 5)),
    enabled: open && hasAccounts,
    staleTime: 15_000,
  });

  useEffect(() => {
    if (!open) return;
    const r = btn.current?.getBoundingClientRect();
    if (r) {
      const w = Math.min(360, window.innerWidth - 16);
      setPos({ top: r.bottom + 8, right: Math.max(8, Math.min(window.innerWidth - r.right - 8, window.innerWidth - 8 - w)) });
    }
    const onDown = (e: MouseEvent) => { if (!panel.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const accountColor = (id: string) => accounts?.find((a) => a.id === id)?.color;

  return (
    <>
      <button ref={btn} type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" aria-expanded={open}
        aria-label={unread ? `Mail, ${unread} unread` : 'Mail'} title="Mail" data-tour="mail-header"
        className="relative w-9 h-9 flex items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 hover:text-[#102638] transition-colors">
        <Mail size={18} />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold leading-[18px] text-center ring-2 ring-white"
            style={{ background: GOLD, color: NAVY }}>{unread > 99 ? '99+' : unread}</span>
        )}
      </button>
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {open && (
            <motion.div ref={panel} role="dialog" aria-label="Mail"
              initial={{ opacity: 0, y: -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.14 }}
              className="fixed z-[70] w-[360px] max-w-[calc(100vw-16px)] bg-white rounded-2xl border border-gray-100 shadow-[0_24px_60px_-16px_rgba(16,38,56,0.35)] overflow-hidden"
              style={{ top: pos.top, right: pos.right }}>
              <div className="flex items-center gap-2 px-4 h-12 border-b border-gray-100">
                <Inbox size={16} style={{ color: GOLD }} />
                <span className="text-[13.5px] font-bold" style={{ color: NAVY }}>Mail</span>
                {unread > 0 && <span className="text-[11.5px] font-semibold text-gray-400">{unread} unread</span>}
                {hasAccounts && (
                  <button onClick={() => { setOpen(false); openMailWindow(); }}
                    className="ml-auto inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-semibold text-white hover:opacity-90" style={{ background: NAVY }}>
                    Open Mail <ExternalLink size={12} />
                  </button>
                )}
              </div>

              {accLoading ? (
                <div className="p-4 space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 rounded-lg" />)}</div>
              ) : !hasAccounts ? (
                <div className="px-6 py-8 text-center">
                  <div className="mx-auto w-12 h-12 rounded-2xl flex items-center justify-center mb-3" style={{ background: '#F7F5F0', color: NAVY }}><Mail size={22} /></div>
                  <p className="text-[14px] font-bold" style={{ color: NAVY }}>Bring your email here</p>
                  <p className="text-[12.5px] text-gray-500 mt-1 leading-relaxed">Connect your work mailbox to read and reply without leaving Al Khadim. Only you can see it.</p>
                  {can('mailbox', 'connect') && (
                    <button onClick={() => { setOpen(false); openMailWindow('?connect=1'); }}
                      className="mt-4 inline-flex items-center gap-1.5 h-9 px-4 rounded-xl text-[12.5px] font-semibold text-white" style={{ background: NAVY }}>
                      <Plus size={14} /> Connect an account
                    </button>
                  )}
                </div>
              ) : latest.isLoading ? (
                <div className="p-3 space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 rounded-lg" />)}</div>
              ) : !latest.data?.length ? (
                <div className="px-6 py-8 text-center text-[13px] text-gray-500">
                  <p className="font-semibold" style={{ color: NAVY }}>You’re all caught up</p>
                  <p className="mt-1">No unread mail.</p>
                </div>
              ) : (
                <ul className="py-1 max-h-[360px] overflow-y-auto">
                  {latest.data.map((m) => (
                    <li key={m.id}>
                      <button onClick={() => { setOpen(false); openMailWindow(`?open=${encodeURIComponent(m.id)}`); }}
                        className="w-full flex items-start gap-3 px-4 py-2.5 text-left hover:bg-[#F7F5F0] transition-colors">
                        <span className="relative w-8 h-8 rounded-full text-white text-[11px] font-semibold flex items-center justify-center shrink-0" style={{ background: avatarColor(m.fromEmail) }}>
                          {initials(m.fromName || m.fromEmail)}
                          {accounts!.length > 1 && <span className="absolute -right-0.5 -bottom-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-white" style={{ background: accountColor(m.accountId) }} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="text-[12.5px] font-bold text-gray-900 truncate flex-1">{displayName(m)}</span>
                            {m.hasAttachments && <Paperclip size={11} className="text-gray-400" />}
                            <span className="text-[11px] text-gray-400 shrink-0">{listDate(m.date)}</span>
                          </span>
                          <span className="block text-[12.5px] font-semibold text-gray-700 truncate">{m.subject || '(no subject)'}</span>
                          <span className="block text-[11.5px] text-gray-400 truncate">{m.snippet}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {hasAccounts && perm === 'default' && (
                <button onClick={() => Notification.requestPermission().then(setPerm)}
                  className="w-full flex items-center justify-center gap-2 h-10 border-t border-gray-100 text-[12px] font-semibold text-gray-500 hover:bg-gray-50 hover:text-[#102638]">
                  <Bell size={13} /> Turn on desktop alerts for new mail
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
