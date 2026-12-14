'use client';
import { useEffect, useMemo, useState } from 'react';
import {
  Archive, ChevronDown, Clock, Clock3, Mails, File, Folder, Inbox, MailOpen, AlertOctagon, Pencil, Plus, Send, Settings2, Star, Tag, Trash2,
  AlertTriangle,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { useAccountFolders, useMailAccounts, useMailCounts, useOutbox } from '@/lib/mail/api';
import { useMail } from '@/lib/mail/store';
import type { MailFolder, MailView } from '@/lib/mail/types';
import { useAuth } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { cx } from './ui';

const UNIFIED: { view: MailView; label: string; icon: typeof Inbox }[] = [
  { view: 'inbox', label: 'Inbox', icon: Inbox },
  { view: 'unread', label: 'Unread', icon: MailOpen },
  { view: 'starred', label: 'Starred', icon: Star },
  { view: 'snoozed', label: 'Snoozed', icon: Clock },
  { view: 'sent', label: 'Sent', icon: Send },
  { view: 'drafts', label: 'Drafts', icon: File },
  { view: 'scheduled', label: 'Scheduled', icon: Clock3 },
  { view: 'archive', label: 'Archive', icon: Archive },
  { view: 'all', label: 'All mail', icon: Mails },
  { view: 'spam', label: 'Spam', icon: AlertOctagon },
  { view: 'trash', label: 'Trash', icon: Trash2 },
];

const SPECIAL_VIEW: Record<string, MailView> = { inbox: 'inbox', sent: 'sent', drafts: 'drafts', archive: 'archive', junk: 'spam', trash: 'trash' };
const SPECIAL_LABEL: Record<string, string> = { inbox: 'Inbox', sent: 'Sent', drafts: 'Drafts', archive: 'Archive', junk: 'Spam', trash: 'Trash' };
const SPECIAL_ORDER = ['inbox', 'sent', 'drafts', 'archive', 'junk', 'trash'];
const FOLDER_ICON: Record<string, typeof Inbox> = { inbox: Inbox, sent: Send, drafts: File, archive: Archive, junk: AlertOctagon, trash: Trash2, flagged: Star };

const COLLAPSE_KEY = 'ak-mail-rail-accounts';

/** User-defined labels (GET /mail/labels). Falls back to none if the endpoint isn't there. */
export function useLabels() {
  return useQuery({
    queryKey: ['mail', 'labels'],
    queryFn: () => api.get('/mail/labels', { forbiddenToast: false }).then((r) => (Array.isArray(r.data) ? r.data : r.data?.items || []) as { id: string; name: string; color?: string }[]),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export default function MailRail({ onCompose }: { onCompose: () => void }) {
  const { view, accountId, folderId, label, navigate, setOverlay } = useMail();
  const { data: accounts = [] } = useMailAccounts();
  const { data: counts } = useMailCounts();
  const { data: outbox = [] } = useOutbox();
  const folderQueries = useAccountFolders(accounts);
  const { data: labels = [] } = useLabels();
  const user = useAuth((s) => s.user);
  const canConnect = hasPermission(user, 'mailbox', 'connect');

  const [collapsed, setCollapsed] = useState<string[]>([]);
  useEffect(() => { try { setCollapsed(JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '[]')); } catch { /* ignore */ } }, []);
  const toggle = (id: string) => setCollapsed((c) => {
    const next = c.includes(id) ? c.filter((x) => x !== id) : [...c, id];
    try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    return next;
  });

  const scheduled = counts?.scheduled ?? outbox.filter((o) => o.status === 'queued' && +new Date(o.sendAt) > Date.now() + 60_000).length;
  const unifiedCount = (v: MailView) =>
    v === 'inbox' || v === 'unread' ? counts?.total.unread : v === 'snoozed' ? counts?.snoozed : v === 'drafts' ? counts?.drafts : v === 'scheduled' ? scheduled : 0;

  return (
    <nav aria-label="Mail folders" className="h-full flex flex-col">
      <div className="px-3 pt-3 pb-2">
        <button onClick={onCompose} data-tour="mail-compose"
          className="w-full h-11 rounded-xl bg-[#102638] text-white flex items-center gap-2.5 px-4 text-[13.5px] font-semibold shadow-[0_10px_24px_-12px_rgba(16,38,56,0.8)] hover:bg-[#0B1B29] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C3A16A]">
          <Pencil size={16} className="text-[#C3A16A]" /> Compose
          <span className="ml-auto hidden lg:inline text-[10.5px] font-semibold text-white/40 border border-white/15 rounded px-1.5 leading-4">C</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-hide px-2 pb-4">
        <ul className="space-y-px">
          {UNIFIED.map((it) => {
            const active = view === it.view && !accountId && !label;
            return (
              <RailItem key={it.view} icon={<it.icon size={16} />} label={it.label} active={active}
                count={unifiedCount(it.view)} strong={it.view === 'inbox' || it.view === 'unread'}
                onClick={() => navigate({ view: it.view })} />
            );
          })}
        </ul>

        {accounts.length > 0 && <SectionLabel>Accounts</SectionLabel>}
        {accounts.map((a, idx) => {
          const folders: MailFolder[] = folderQueries[idx]?.data || [];
          const special = SPECIAL_ORDER.map((su) => folders.find((f) => f.specialUse === su)).filter(Boolean) as MailFolder[];
          const custom = folders.filter((f) => !f.specialUse || !SPECIAL_ORDER.includes(f.specialUse)).filter((f) => f.specialUse !== 'all');
          const open = !collapsed.includes(a.id);
          const unread = counts?.accounts?.[a.id]?.unread ?? a.unread;
          return (
            <div key={a.id} className="mb-1">
              <button onClick={() => toggle(a.id)} aria-expanded={open}
                className="group w-full flex items-center gap-2 h-9 px-2.5 rounded-lg text-left hover:bg-[#102638]/[0.04] transition-colors">
                <span className="w-2.5 h-2.5 rounded-full shrink-0 ring-2 ring-white shadow-[0_0_0_1px_rgba(16,38,56,0.12)]" style={{ background: a.color }} />
                <span className="flex-1 min-w-0">
                  <span className="block text-[12.5px] font-semibold text-slate-700 truncate leading-tight">{a.displayName || a.email}</span>
                  <span className="block text-[10.5px] text-slate-400 truncate leading-tight">{a.email}</span>
                </span>
                {a.status === 'error' && <AlertTriangle size={13} className="text-amber-500 shrink-0" aria-label="Needs attention" />}
                <ChevronDown size={14} className={cx('text-slate-400 transition-transform shrink-0', !open && '-rotate-90')} />
              </button>
              {open && (
                <ul className="mt-px space-y-px pl-3">
                  {(special.length ? special : [{ id: `${a.id}-inbox`, specialUse: 'inbox', name: 'Inbox' } as MailFolder]).map((f) => {
                    const v = SPECIAL_VIEW[f.specialUse!];
                    const Icon = FOLDER_ICON[f.specialUse!] || Folder;
                    const active = accountId === a.id && view === v;
                    return (
                      <RailItem key={f.id} small icon={<Icon size={14} />} label={SPECIAL_LABEL[f.specialUse!] || f.name} active={active} accent={a.color}
                        count={f.specialUse === 'inbox' ? unread : f.specialUse === 'drafts' ? f.totalCount : undefined}
                        onClick={() => navigate({ view: v, accountId: a.id })} />
                    );
                  })}
                  {custom.map((f) => (
                    <RailItem key={f.id} small icon={<Folder size={14} />} label={f.name} title={f.path} active={view === 'folder' && folderId === f.id} accent={a.color}
                      count={f.unreadCount || undefined} onClick={() => navigate({ view: 'folder', accountId: a.id, folderId: f.id })} />
                  ))}
                </ul>
              )}
            </div>
          );
        })}

        {labels.length > 0 && <SectionLabel>Labels</SectionLabel>}
        <ul className="space-y-px">
          {labels.map((l) => (
            <RailItem key={l.id || l.name} icon={<Tag size={15} style={{ color: l.color || '#94A3B8' }} />} label={l.name} active={label === l.name}
              onClick={() => navigate({ view: 'inbox', label: l.name })} />
          ))}
        </ul>
      </div>

      <div className="border-t border-slate-200/70 p-2 flex items-center gap-1">
        {canConnect && (
          <button onClick={() => setOverlay('connect')} className="flex-1 flex items-center gap-2 h-9 px-2.5 rounded-lg text-[12.5px] font-semibold text-slate-600 hover:bg-[#102638]/[0.05] hover:text-[#102638]">
            <Plus size={15} /> Add account
          </button>
        )}
        <button onClick={() => setOverlay('accounts')} title="Manage accounts" aria-label="Manage accounts"
          className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-500 hover:bg-[#102638]/[0.05] hover:text-[#102638] ml-auto">
          <Settings2 size={16} />
        </button>
      </div>
    </nav>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="px-2.5 pt-5 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-slate-400">{children}</div>;
}

function RailItem({ icon, label, count, active, onClick, small, strong, accent, title }: {
  icon: React.ReactNode; label: string; count?: number; active?: boolean; onClick: () => void; small?: boolean; strong?: boolean; accent?: string; title?: string;
}) {
  const show = !!count && count > 0;
  return (
    <li>
      <button onClick={onClick} aria-current={active ? 'page' : undefined} title={title}
        className={cx('relative w-full flex items-center gap-2.5 rounded-lg px-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C3A16A]/60',
          small ? 'h-8 text-[12.5px]' : 'h-9 text-[13px]',
          active ? 'bg-white text-[#102638] font-semibold shadow-[0_1px_2px_rgba(16,38,56,0.06),0_0_0_1px_rgba(16,38,56,0.06)]' : 'text-slate-600 hover:bg-[#102638]/[0.04] hover:text-[#102638]')}>
        {active && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full" style={{ background: accent || '#C3A16A' }} />}
        <span className={cx('shrink-0', active ? 'text-[#102638]' : 'text-slate-400')}>{icon}</span>
        <span className="flex-1 min-w-0 truncate">{label}</span>
        {show && (
          <span className={cx('text-[11px] tabular-nums shrink-0', strong && !active ? 'font-bold text-[#102638]' : 'font-semibold text-slate-400')}>
            {count! > 999 ? '999+' : count}
          </span>
        )}
      </button>
    </li>
  );
}
