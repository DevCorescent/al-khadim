'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { Pencil, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import toast from 'react-hot-toast';
import { useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { mailKeys, useMailAccounts, useMailCounts } from '@/lib/mail/api';
import { useMail } from '@/lib/mail/store';
import type { FullMessage, MailAccount } from '@/lib/mail/types';
import { useMailNotifications } from '@/lib/mail/useMailNotifications';
import { useAuth } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { Skeleton } from '@/components/ui/Loaders';
import MailTopBar, { type TopBarHandle } from './MailTopBar';
import MailRail from './MailRail';
import MessageList, { VIEW_TITLES } from './list/MessageList';
import ReadingPane from './reader/ReadingPane';
import ComposeManager from './compose/ComposeManager';
import ConnectWizard from './connect/ConnectWizard';
import AccountsPanel from './connect/AccountsPanel';
import ShortcutHelp from './ShortcutHelp';
import { useLayout } from './hooks';
import { useShortcuts } from './useShortcuts';
import { cx } from './ui';


export default function MailApp() {
  const layout = useLayout();
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const { data: accounts, isLoading, isError } = useMailAccounts();
  const { data: counts } = useMailCounts(!!accounts?.length);
  const { view, openId, readingPane, railOpen, setRailOpen, overlay, setOverlay, compose, navigate, open } = useMail();
  const topBar = useRef<TopBarHandle>(null);
  const [reauth, setReauth] = useState<MailAccount | null>(null);
  const canConnect = hasPermission(useAuth((s) => s.user), 'mailbox', 'connect');
  // First run stays on the welcome screen until the wizard's "Open inbox", so the success step is seen.
  const [firstRun, setFirstRun] = useState(false);
  useEffect(() => { if (accounts && accounts.length === 0) setFirstRun(true); }, [accounts]);

  const focusSearch = useCallback(() => topBar.current?.focusSearch(), []);
  useShortcuts({ layout, focusSearch });
  useMailNotifications({ enabled: !!accounts?.length, onClick: (n) => { navigate({ view: 'inbox' }); open(n.id); } });

  // OAuth round-trip: /mail?connected=<id> or /mail?connectError=<msg>
  useEffect(() => {
    const ok = params.get('connected');
    const err = params.get('connectError');
    const openParam = params.get('open');
    if (openParam) { navigate({ view: 'inbox' }); open(openParam); router.replace('/mail'); return; }
    if (params.get('connect')) { setOverlay('connect'); router.replace('/mail'); return; }
    if (!ok && !err) return;
    if (ok) {
      toast.success('Account connected. Fetching your mail…', { id: 'mail-connected' });
      qc.invalidateQueries({ queryKey: mailKeys.all });
      navigate({ view: 'inbox', accountId: ok });
    }
    if (err) { toast.error(err, { id: 'mail-connect-error', duration: 7000 }); setOverlay('connect'); }
    router.replace('/mail');
  }, [params, qc, navigate, setOverlay, router, open]);

  // Unread count in the window title.
  useEffect(() => {
    const n = counts?.total.unread || 0;
    document.title = `${n ? `(${n > 999 ? '999+' : n}) ` : ''}${VIEW_TITLES[view] || 'Mail'} · Al Khadim Mail`;
  }, [counts, view]);

  const openDraft = useCallback(async (id: string) => {
    try {
      const { data } = await api.get<FullMessage>(`/mail/messages/${id}`, { params: { peek: 1 } });
      compose({ accountId: data.accountId, to: data.to || [], cc: data.cc || [], bcc: data.bcc || [], subject: data.subject || '', html: data.bodyHtml || '', draftId: data.id, mode: 'new',
        attachments: (data.attachments || []).filter((a) => !a.inline).map((a) => ({ id: a.id.startsWith('upload:') ? a.id : `fwd:${data.id}:${a.id}`, filename: a.filename, size: a.size, contentType: a.contentType })) });
    } catch { toast.error('Couldn’t open the draft'); }
  }, [compose]);

  if (isLoading) return <ShellSkeleton />;

  if (!isError && accounts && (accounts.length === 0 || firstRun)) {
    return (
      <>
        <EmptyAccounts canConnect={canConnect} onDone={() => setFirstRun(false)} />
        <ConnectWizard open={overlay === 'connect'} onClose={() => setOverlay(null)} />
      </>
    );
  }

  const pane = layout === 'mobile' ? 'off' : layout === 'tablet' && readingPane === 'bottom' ? 'right' : readingPane;
  const readerFull = !!openId && pane === 'off';
  const listHidden = readerFull;

  return (
    <div className="h-full flex flex-col">
      <MailTopBar ref={topBar} layout={layout} />
      <div className="flex-1 min-h-0 flex">
        {/* Rail */}
        {layout === 'desktop' ? (
          <aside className="w-[248px] shrink-0 border-r border-slate-200/70 bg-[#F7F5F0]">
            <MailRail onCompose={() => compose()} />
          </aside>
        ) : (
          <AnimatePresence>
            {railOpen && (
              <div className="fixed inset-0 z-[70]">
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-[#081520]/40" onClick={() => setRailOpen(false)} />
                <motion.aside initial={{ x: -300 }} animate={{ x: 0 }} exit={{ x: -300 }} transition={{ type: 'tween', duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
                  className="absolute left-0 top-0 bottom-0 w-[280px] max-w-[85vw] bg-[#F7F5F0] shadow-2xl" aria-label="Folders">
                  <MailRail onCompose={() => { setRailOpen(false); compose(); }} />
                </motion.aside>
              </div>
            )}
          </AnimatePresence>
        )}

        {/* List + reader */}
        <div className={cx('flex-1 min-w-0 flex', pane === 'bottom' && 'flex-col')}>
          {!listHidden && (
            <ListArea pane={pane} layout={layout} hasOpen={!!openId} onMenu={() => setRailOpen(true)} onOpenDraft={openDraft} />
          )}
          {pane !== 'off' && (
            <div className={cx('min-w-0 min-h-0 flex-1', pane === 'right' ? 'border-l border-slate-200/70' : 'border-t border-slate-200/70')}>
              <ReadingPane layout={layout} showBack={false} />
            </div>
          )}
          {readerFull && (
            <motion.div key="reader-full" initial={{ opacity: 0, x: layout === 'mobile' ? 24 : 0 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.18 }} className="flex-1 min-w-0">
              <ReadingPane layout={layout} showBack />
            </motion.div>
          )}
        </div>
      </div>

      {/* Mobile compose FAB */}
      {layout === 'mobile' && !openId && (
        <motion.button initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} onClick={() => compose()} aria-label="Compose"
          className="fixed right-4 z-40 h-14 pl-5 pr-6 rounded-2xl bg-[#102638] text-white flex items-center gap-2.5 text-[14px] font-semibold shadow-[0_14px_30px_-10px_rgba(16,38,56,0.8)]"
          style={{ bottom: 'calc(16px + env(safe-area-inset-bottom))' }}>
          <Pencil size={18} className="text-[#C3A16A]" /> Compose
        </motion.button>
      )}

      <ComposeManager layout={layout} />
      <ConnectWizard open={overlay === 'connect'} onClose={() => setOverlay(null)} />
      <ConnectWizard open={!!reauth} reauth={reauth} onClose={() => setReauth(null)} />
      <AccountsPanel open={overlay === 'accounts'} onClose={() => setOverlay(null)} onReauth={(a) => { setOverlay(null); setReauth(a); }} />
      <ShortcutHelp open={overlay === 'shortcuts'} onClose={() => setOverlay(null)} />
    </div>
  );
}

/** List column; sizes itself for the reading-pane position and reports "wide" rows. */
function ListArea({ pane, layout, hasOpen, onMenu, onOpenDraft }: { pane: string; layout: any; hasOpen: boolean; onMenu: () => void; onOpenDraft: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width >= 760));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className={cx('min-w-0 min-h-0',
      pane === 'right' ? (layout === 'tablet' ? 'w-[360px] shrink-0' : 'w-[380px] xl:w-[400px] 2xl:w-[460px] shrink-0')
        : pane === 'bottom' ? (hasOpen ? 'h-[42%] shrink-0' : 'flex-1') : 'flex-1')}>
      <MessageList layout={layout} wide={wide} onMenu={onMenu} onOpenDraft={onOpenDraft} />
    </div>
  );
}

function ShellSkeleton() {
  return (
    <div className="h-full flex flex-col" role="status" aria-label="Loading mail">
      <div className="h-14 sm:h-16 bg-[#102638] flex items-center gap-3 px-4">
        <Skeleton className="w-8 h-8 rounded-lg !bg-white/10" /><Skeleton className="h-10 flex-1 max-w-[720px] rounded-xl !bg-white/10" />
      </div>
      <div className="flex-1 flex min-h-0">
        <div className="hidden xl:block w-[248px] p-3 space-y-2 bg-[#F7F5F0] border-r border-slate-200/70">
          <Skeleton className="h-11 rounded-xl" />{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-8 rounded-lg" style={{ width: `${70 + (i * 7) % 25}%` }} />)}
        </div>
        <div className="w-full md:w-[380px] bg-white border-r border-slate-200/70">
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} className="flex gap-3 px-4 py-3.5 border-b border-slate-100">
              <Skeleton className="w-9 h-9 rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-3 w-1/2" /><Skeleton className="h-3 w-4/5" /><Skeleton className="h-2.5 w-3/4" /></div>
            </div>
          ))}
        </div>
        <div className="hidden md:block flex-1 bg-[#FBFAF7]" />
      </div>
    </div>
  );
}

/** Full-screen first-run state: value prop on the left, the connect wizard on the right. */
function EmptyAccounts({ canConnect, onDone }: { canConnect: boolean; onDone: () => void }) {
  const user = useAuth((s) => s.user);
  return (
    <div className="h-full overflow-y-auto bg-[#F7F5F0]">
      <div className="min-h-full grid lg:grid-cols-[1.05fr_1fr]">
        <div className="relative overflow-hidden bg-[#102638] text-white px-6 sm:px-10 lg:px-14 py-7 sm:py-10 lg:py-14 flex flex-col">
          <div aria-hidden className="absolute -right-24 -top-24 w-[420px] h-[420px] rounded-full" style={{ background: 'radial-gradient(circle, rgba(195,161,106,0.28), transparent 65%)' }} />
          <div aria-hidden className="absolute -left-20 bottom-0 w-[360px] h-[360px] rounded-full" style={{ background: 'radial-gradient(circle, rgba(47,75,102,0.6), transparent 65%)' }} />
          <div className="relative flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo-96.png" alt="" className="w-9 h-9 rounded-xl ring-1 ring-white/10" />
            <span className="leading-none"><span className="block text-[14px] font-bold tracking-[0.06em]">AL KHADIM</span><span className="block text-[10px] font-semibold uppercase tracking-[0.22em] text-[#C3A16A] mt-1">Mail</span></span>
          </div>
          <div className="relative mt-6 sm:mt-10 lg:mt-auto lg:mb-auto max-w-md">
            <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-[#C3A16A]">Welcome{user?.name ? `, ${user.name.split(' ')[0]}` : ''}</p>
            <h1 className="mt-2 sm:mt-3 text-[24px] sm:text-[34px] font-bold leading-tight">All your work email, in one calm inbox.</h1>
            <p className="mt-4 text-[14.5px] text-white/70 leading-relaxed hidden sm:block">Connect your professional mailboxes and handle clients, candidates and suppliers without leaving Al Khadim.</p>
            <ul className="mt-8 space-y-4 hidden sm:block">
              {[
                [<ShieldCheck key="a" size={18} />, 'Private to you', 'Nobody else, not even admins, can read your mail.'],
                [<Zap key="b" size={18} />, 'Every account together', 'A unified inbox with a colour for each mailbox.'],
                [<Sparkles key="c" size={18} />, 'AI that helps, never acts alone', 'Summaries, smart replies and tasks from email.'],
              ].map(([icon, t, d]) => (
                <li key={t as string} className="flex gap-3.5">
                  <span className="w-9 h-9 rounded-xl bg-white/[0.08] ring-1 ring-white/10 text-[#C3A16A] flex items-center justify-center shrink-0">{icon}</span>
                  <span><span className="block text-[14px] font-semibold">{t}</span><span className="block text-[13px] text-white/60">{d}</span></span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="flex items-start lg:items-center justify-center px-4 sm:px-8 py-6 sm:py-10">
          <div className="w-full max-w-[480px] bg-white rounded-3xl p-6 sm:p-8 shadow-[0_30px_80px_-30px_rgba(16,38,56,0.35)] ring-1 ring-slate-200/70">
            {canConnect ? <ConnectWizard variant="page" onClose={onDone} /> : (
              <div className="text-center py-6">
                <h2 className="text-[17px] font-bold text-[#102638]">No mailbox connected</h2>
                <p className="text-[13px] text-slate-500 mt-2">Your role can’t connect accounts. Ask an administrator to enable the “Mailbox → connect” permission.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
