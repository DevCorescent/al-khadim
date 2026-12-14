'use client';
import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useMailAccounts, useMessageAction, mailKeys } from '@/lib/mail/api';
import { useMail } from '@/lib/mail/store';
import type { FullMessage } from '@/lib/mail/types';
import { replyDraft } from './compose/replyBuilder';
import { useCurrentList, type Layout } from './hooks';

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
};

/** Gmail-style single-key shortcuts for the mail app. */
export function useShortcuts({ layout, focusSearch }: { layout: Layout; focusSearch: () => void }) {
  const { items } = useCurrentList();
  const act = useMessageAction();
  const qc = useQueryClient();
  const { data: accounts = [] } = useMailAccounts();
  const state = useRef({ items, layout, accounts });
  state.current = { items, layout, accounts };
  const pendingG = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      const s = useMail.getState();
      if (document.querySelector('[role="dialog"][aria-modal="true"], [role="alertdialog"]') && e.key !== 'Escape') return;
      const { items: list, layout: lay, accounts: accs } = state.current;
      const key = e.key;
      const tag = (e.target as HTMLElement)?.tagName;
      if ((key === 'Enter' || key === ' ') && (tag === 'BUTTON' || tag === 'A')) return;
      const openIdx = s.openId ? list.findIndex((m) => m.id === s.openId) : -1;
      const cur = s.openId ? list[openIdx] || { id: s.openId } : list[s.focusIndex];
      const curFull = s.openId ? (qc.getQueryData<FullMessage>(mailKeys.message(s.openId, false)) || qc.getQueryData<FullMessage>(mailKeys.message(s.openId, true))) : undefined;
      const targets = s.selected.length ? s.selected : cur ? [cur.id] : [];
      const leave = () => {
        if (!s.openId) return;
        if (lay === 'mobile' || s.readingPane === 'off') { s.open(null); return; }
        const next = list[openIdx + 1] || list[openIdx - 1];
        s.open(next && next.id !== s.openId ? next.id : null);
      };
      const run = (action: any, leaves = false) => {
        if (!targets.length) return;
        act.mutate({ ids: targets, action });
        if (s.selected.length) s.setSelected([]);
        if (leaves) leave();
      };

      if (pendingG.current && Date.now() - pendingG.current < 1200) {
        pendingG.current = 0;
        const map: Record<string, any> = { i: 'inbox', s: 'starred', t: 'sent', d: 'drafts', a: 'archive' };
        if (map[key]) { e.preventDefault(); s.navigate({ view: map[key] }); }
        return;
      }

      switch (key) {
        case 'j': case 'k': {
          e.preventDefault();
          const dir = key === 'j' ? 1 : -1;
          if (s.openId && openIdx >= 0) {
            const n = list[openIdx + dir];
            if (n) { s.open(n.id); s.setFocusIndex(openIdx + dir, true); }
          } else s.setFocusIndex(Math.max(0, Math.min(list.length - 1, s.focusIndex + (s.kbdNav ? dir : 0))), true);
          break;
        }
        case 'Enter': case 'o':
          if (!s.openId && list[s.focusIndex]) { e.preventDefault(); s.open(list[s.focusIndex].id); }
          break;
        case 'Escape':
          if (s.overlay) s.setOverlay(null);
          else if (s.selected.length) s.setSelected([]);
          else if (s.openId) s.open(null);
          break;
        case 'e': e.preventDefault(); if (s.view !== 'archive') run('archive', true); break;
        case '#': e.preventDefault(); run(s.view === 'trash' ? 'delete' : 'trash', true); break;
        case 's': {
          e.preventDefault();
          const m = list.find((x) => x.id === cur?.id);
          run(m?.flagged ? 'unstar' : 'star');
          break;
        }
        case 'u': e.preventDefault(); run('unread'); if (s.openId) s.open(null); break;
        case 'I': e.preventDefault(); run('read'); break;
        case 'x': if (cur) { e.preventDefault(); s.toggleSelect(cur.id); } break;
        case 'c': e.preventDefault(); s.compose(); break;
        case '/': e.preventDefault(); focusSearch(); break;
        case '?': e.preventDefault(); s.setOverlay(s.overlay === 'shortcuts' ? null : 'shortcuts'); break;
        case 'g': pendingG.current = Date.now(); break;
        case 'r': case 'a': case 'f':
          if (curFull) { e.preventDefault(); s.compose(replyDraft(curFull, key === 'r' ? 'reply' : key === 'a' ? 'replyAll' : 'forward', accs)); }
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [act, qc, focusSearch]);
}
