'use client';
import { useEffect, useMemo, useState } from 'react';
import { listQueryParams, useMailAccounts, useMessages } from '@/lib/mail/api';
import { useMail } from '@/lib/mail/store';
import type { MailAccount, MessageListItem } from '@/lib/mail/types';

export type Layout = 'mobile' | 'tablet' | 'desktop';

/** mobile < 768 ≤ tablet < 1280 ≤ desktop. */
export function useLayout(): Layout {
  const get = (): Layout => (typeof window === 'undefined' ? 'desktop' : window.innerWidth < 768 ? 'mobile' : window.innerWidth < 1280 ? 'tablet' : 'desktop');
  const [layout, setLayout] = useState<Layout>(get);
  useEffect(() => {
    const on = () => setLayout(get());
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return layout;
}

/** The message list for the current view/filters (shared by the list, the reader and shortcuts). */
export function useCurrentList() {
  const view = useMail((s) => s.view);
  const accountId = useMail((s) => s.accountId);
  const folderId = useMail((s) => s.folderId);
  const label = useMail((s) => s.label);
  const category = useMail((s) => s.category);
  const filters = useMail((s) => s.filters);
  const params = useMemo(() => listQueryParams({ view, accountId, folderId, category, label, filters }), [view, accountId, folderId, category, label, filters]);
  const query = useMessages(params, view !== 'scheduled');
  const items: MessageListItem[] = useMemo(() => {
    const all = query.data?.pages.flatMap((p) => p.items) || [];
    const seen = new Set<string>();
    return all.filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)));
  }, [query.data]);
  return { ...query, items, params };
}

export function useAccountMap() {
  const { data } = useMailAccounts();
  return useMemo(() => {
    const map: Record<string, MailAccount> = {};
    (data || []).forEach((a) => { map[a.id] = a; });
    return map;
  }, [data]);
}
