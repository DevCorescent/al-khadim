'use client';
import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { mailApi, mailKeys } from './api';
import type { MailNotification } from './types';

const SEEN_KEY = 'ak-mail-notified';

/**
 * Polls GET /mail/notifications every 30 s. New items raise a toast (sender + subject) and,
 * if the user granted permission, a browser Notification. The newest seen timestamp is shared
 * through localStorage so the admin window and the mail window don't both announce the same mail.
 */
export function useMailNotifications({ enabled, onItems, onClick }: {
  enabled: boolean;
  onItems?: (items: MailNotification[]) => void;
  onClick?: (n: MailNotification) => void;
}) {
  const qc = useQueryClient();
  const since = useRef<string>(new Date().toISOString());
  const cb = useRef({ onItems, onClick });
  cb.current = { onItems, onClick };

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    const tick = async () => {
      if (document.visibilityState === 'hidden' && typeof Notification !== 'undefined' && Notification.permission !== 'granted') return;
      try {
        const res = await mailApi.notifications(since.current);
        if (stopped) return;
        if (res.counts) qc.setQueryData(mailKeys.counts, res.counts);
        const items = res.items || [];
        const newest = items.reduce((m, n) => (n.date > m ? n.date : m), since.current);
        since.current = res.serverTime || newest;
        if (!items.length) return;
        // Ids already announced (by this or another window), so each mail is announced once.
        let seen: string[] = [];
        try { seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch { /* ignore */ }
        const fresh = items.filter((n) => !seen.includes(n.id));
        try { localStorage.setItem(SEEN_KEY, JSON.stringify([...fresh.map((n) => n.id), ...seen].slice(0, 100))); } catch { /* ignore */ }
        cb.current.onItems?.(items);
        qc.invalidateQueries({ queryKey: ['mail', 'messages'] });
        if (!fresh.length) return;
        const first = fresh[0];
        const who = first.fromName || first.fromEmail || 'New message';
        toast(`${who}: ${first.subject || '(no subject)'}${fresh.length > 1 ? ` · +${fresh.length - 1} more` : ''}`, { icon: '✉️', id: `mail-new-${first.id}`, duration: 5000 });
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
          const n = new Notification(who, { body: first.subject || first.snippet || '', tag: `ak-mail-${first.id}`, icon: '/brand/logo-96.png' });
          n.onclick = () => { window.focus(); cb.current.onClick?.(first); n.close(); };
        }
      } catch { /* offline or no access: stay quiet */ }
    };
    const t = setInterval(tick, 30_000);
    const first = setTimeout(tick, 4000);
    return () => { stopped = true; clearInterval(t); clearTimeout(first); };
  }, [enabled, qc]);
}
