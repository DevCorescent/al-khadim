'use client';
/**
 * Data layer for the mail app: thin wrappers over /api/mail (docs/mail/CONTRACT.md)
 * plus the react-query hooks the components use.
 */
import { create } from 'zustand';
import {
  useInfiniteQuery, useMutation, useQueries, useQuery, useQueryClient, type InfiniteData, type QueryClient,
} from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import type {
  AiSummary, Contact, DetectResult, FullMessage, MailAccount, MailCounts, MailFolder, MailSettings, MessageAction,
  MessageListItem, MessagesPage, OutboxItem, ProviderPreset, SmartReply, TestResult, UploadedFile, MailNotification,
} from './types';
import type { MailFilters } from './store';

export const mailKeys = {
  all: ['mail'] as const,
  accounts: ['mail', 'accounts'] as const,
  folders: (accountId: string) => ['mail', 'folders', accountId] as const,
  counts: ['mail', 'counts'] as const,
  messages: (p: Record<string, unknown>) => ['mail', 'messages', p] as const,
  message: (id: string, images?: boolean) => ['mail', 'message', id, !!images] as const,
  outbox: ['mail', 'outbox'] as const,
  providers: ['mail', 'providers'] as const,
  summary: (id: string) => ['mail', 'ai-summary', id] as const,
  replies: (id: string) => ['mail', 'ai-replies', id] as const,
};

export const errorText = (e: any, fallback = 'Something went wrong') =>
  e?.response?.data?.error || e?.response?.data?.message || e?.message || fallback;

/* ───────────────────────── AI availability ───────────────────────── */

/** Flips to false after the first 503 from an /ai endpoint; the AI buttons then hide. */
export const useAiAvailability = create<{ available: boolean; setUnavailable: () => void }>((set) => ({
  available: true,
  setUnavailable: () => set({ available: false }),
}));

async function aiPost<T>(path: string, body: unknown): Promise<T> {
  try {
    const { data } = await api.post(`/mail/ai/${path}`, body);
    return data as T;
  } catch (e: any) {
    if (e?.response?.status === 503) useAiAvailability.getState().setUnavailable();
    throw e;
  }
}

export const mailAi = {
  summarize: (messageId: string) => aiPost<AiSummary>('summarize', { messageId }),
  replies: (messageId: string) => aiPost<{ replies: SmartReply[] }>('replies', { messageId }),
  compose: (body: { prompt: string; tone?: string; replyToMessageId?: string; language?: string }) =>
    aiPost<{ subject?: string; html: string }>('compose', body),
  rewrite: (body: { html: string; mode: string; language?: string }) => aiPost<{ html: string }>('rewrite', body),
  extractTask: (messageId: string) => aiPost<{ title: string; dueDate?: string; notes?: string }>('extract-task', { messageId }),
};

/* ───────────────────────── Queries ───────────────────────── */

export function useMailAccounts() {
  return useQuery({
    queryKey: mailKeys.accounts,
    queryFn: () => api.get<MailAccount[]>('/mail/accounts', { forbiddenToast: false }).then((r) => (Array.isArray(r.data) ? r.data : (r.data as any)?.items || [])),
    staleTime: 30_000,
  });
}

export function useAccountFolders(accounts: MailAccount[] | undefined) {
  return useQueries({
    queries: (accounts || []).map((a) => ({
      queryKey: mailKeys.folders(a.id),
      queryFn: () => api.get<MailFolder[]>('/mail/folders', { params: { accountId: a.id } }).then((r) => r.data),
      staleTime: 60_000,
    })),
  });
}

export function useMailCounts(enabled = true) {
  return useQuery({
    queryKey: mailKeys.counts,
    queryFn: () => api.get<MailCounts>('/mail/counts', { forbiddenToast: false }).then((r) => r.data),
    refetchInterval: 30_000,
    staleTime: 10_000,
    enabled,
  });
}

export interface ListParams {
  view: string;
  accountId?: string | null;
  folderId?: string | null;
  category?: string | null;
  label?: string | null;
  filters: MailFilters;
}

export function listQueryParams({ view, accountId, folderId, category, label, filters }: ListParams) {
  const p: Record<string, string> = { view, threaded: '1' };
  const acc = filters.accountId || accountId;
  if (acc) p.accountId = acc;
  if (view === 'folder' && folderId) p.folderId = folderId;
  if (view === 'inbox' && category && !filters.q) p.category = category;
  if (label) p.label = label;
  if (filters.q) p.q = filters.q;
  if (filters.from) p.from = filters.from;
  if (filters.hasAttachments) p.hasAttachments = '1';
  if (filters.after) p.after = filters.after;
  if (filters.before) p.before = filters.before;
  return p;
}

export function useMessages(params: Record<string, string>, enabled = true) {
  return useInfiniteQuery({
    queryKey: mailKeys.messages(params),
    queryFn: ({ pageParam }) =>
      api.get<MessagesPage>('/mail/messages', { params: { ...params, limit: 50, ...(pageParam ? { cursor: pageParam } : {}) } }).then((r) => r.data),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor || undefined,
    staleTime: 20_000,
    refetchInterval: 60_000,
    enabled,
  });
}

export function useMessage(id: string | null, images = false) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: mailKeys.message(id || '', images),
    queryFn: async () => {
      const { data } = await api.get<FullMessage>(`/mail/messages/${id}`, { params: images ? { images: 1 } : {} });
      // Opening marks it read on the server: mirror that in the lists and badges.
      patchListItems(qc, [id!], { seen: true });
      qc.invalidateQueries({ queryKey: mailKeys.counts });
      return data;
    },
    enabled: !!id,
    staleTime: 5 * 60_000,
  });
}

export function useOutbox(enabled = true) {
  return useQuery({
    queryKey: mailKeys.outbox,
    queryFn: () => api.get<OutboxItem[]>('/mail/outbox').then((r) => (Array.isArray(r.data) ? r.data : (r.data as any)?.items || [])),
    enabled,
    refetchInterval: 30_000,
  });
}

export function useProviders(enabled = true) {
  return useQuery({
    queryKey: mailKeys.providers,
    queryFn: () => api.get<ProviderPreset[]>('/mail/providers').then((r) => (Array.isArray(r.data) ? r.data : (r.data as any)?.items || [])),
    staleTime: 60 * 60_000,
    enabled,
  });
}

/* ───────────────────────── Cache helpers ───────────────────────── */

type ListCache = InfiniteData<MessagesPage, string | null>;

/** Applies `patch` to every cached list row with one of `ids` (also matched by thread). */
export function patchListItems(qc: QueryClient, ids: string[], patch: Partial<MessageListItem>) {
  const set = new Set(ids);
  qc.setQueriesData<ListCache>({ queryKey: ['mail', 'messages'] }, (old) => old && ({
    ...old,
    pages: old.pages.map((pg) => ({ ...pg, items: pg.items.map((m) => (set.has(m.id) ? { ...m, ...patch } : m)) })),
  }));
}

function removeListItems(qc: QueryClient, ids: string[]) {
  const set = new Set(ids);
  qc.setQueriesData<ListCache>({ queryKey: ['mail', 'messages'] }, (old) => old && ({
    ...old,
    pages: old.pages.map((pg) => ({ ...pg, items: pg.items.filter((m) => !set.has(m.id)) })),
  }));
}

const REMOVING: MessageAction[] = ['archive', 'trash', 'delete', 'spam', 'notspam', 'move', 'snooze', 'unsnooze', 'category'];
const PATCHES: Partial<Record<MessageAction, (v?: string) => Partial<MessageListItem>>> = {
  read: () => ({ seen: true }),
  unread: () => ({ seen: false }),
  star: () => ({ flagged: true }),
  unstar: () => ({ flagged: false }),
  pin: () => ({ pinned: true }),
  unpin: () => ({ pinned: false }),
};

const ACTION_TOAST: Partial<Record<MessageAction, string>> = {
  archive: 'Archived', trash: 'Moved to Trash', delete: 'Deleted forever', spam: 'Marked as spam', notspam: 'Moved to Inbox',
  move: 'Moved', snooze: 'Snoozed', unsnooze: 'Unsnoozed', label: 'Label added', unlabel: 'Label removed', category: 'Moved to tab',
};

export interface ActionVars { ids: string[]; action: MessageAction; value?: string; silent?: boolean }

export function useMessageAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ ids, action, value }: ActionVars) => api.post('/mail/messages/actions', { ids, action, value }).then((r) => r.data),
    onMutate: async ({ ids, action, value }) => {
      await qc.cancelQueries({ queryKey: ['mail', 'messages'] });
      const snapshot = qc.getQueriesData<ListCache>({ queryKey: ['mail', 'messages'] });
      const p = PATCHES[action];
      if (p) patchListItems(qc, ids, p(value));
      if (REMOVING.includes(action)) removeListItems(qc, ids);
      if (action === 'label' || action === 'unlabel') {
        const set = new Set(ids);
        qc.setQueriesData<ListCache>({ queryKey: ['mail', 'messages'] }, (old) => old && ({
          ...old,
          pages: old.pages.map((pg) => ({
            ...pg,
            items: pg.items.map((m) => (!set.has(m.id) ? m : {
              ...m, labels: action === 'label' ? Array.from(new Set([...(m.labels || []), value!])) : (m.labels || []).filter((l) => l !== value),
            })),
          })),
        }));
      }
      return { snapshot };
    },
    onError: (e, _v, ctx) => {
      ctx?.snapshot.forEach(([key, data]) => qc.setQueryData(key, data));
      toast.error(errorText(e, 'Could not update the message'));
    },
    onSuccess: (_d, { ids, action, silent }) => {
      const msg = ACTION_TOAST[action];
      if (msg && !silent) toast.success(ids.length > 1 ? `${msg} · ${ids.length} conversations` : msg, { id: 'mail-action' });
    },
    onSettled: (_d, _e, { ids }) => {
      qc.invalidateQueries({ queryKey: mailKeys.counts });
      qc.invalidateQueries({ queryKey: ['mail', 'folders'] });
      ids.forEach((id) => qc.invalidateQueries({ queryKey: ['mail', 'message', id] }));
      // Refresh lists a moment later so optimistic removals don't flicker back.
      setTimeout(() => qc.invalidateQueries({ queryKey: ['mail', 'messages'] }), 600);
    },
  });
}

/* ───────────────────────── Plain calls ───────────────────────── */

export const mailApi = {
  detect: (email: string) => api.post<DetectResult>('/mail/detect', { email }).then((r) => r.data),
  test: (body: unknown) => api.post<TestResult>('/mail/accounts/test', body).then((r) => r.data),
  createAccount: (body: unknown) => api.post<MailAccount>('/mail/accounts', body).then((r) => r.data),
  updateAccount: (id: string, body: unknown) => api.put<MailAccount>(`/mail/accounts/${id}`, body).then((r) => r.data),
  deleteAccount: (id: string) => api.delete(`/mail/accounts/${id}`).then((r) => r.data),
  syncAccount: (id: string) => api.post(`/mail/accounts/${id}/sync`).then((r) => r.data),
  oauthStart: async (provider: 'google' | 'microsoft', email?: string) => {
    // The start endpoint authenticates with the bearer token, so fetch it and follow the
    // returned consent URL ourselves (the API may answer with JSON { url } or a redirect).
    const res = await api.get(`/mail/oauth/${provider}/start`, {
      params: { ...(email ? { email } : {}), format: 'json' },
      headers: { Accept: 'application/json' },
      maxRedirects: 0,
      validateStatus: (s) => s < 400,
    });
    const url = res.data?.url || res.headers?.location || (res.request as XMLHttpRequest | undefined)?.responseURL;
    if (!url) throw new Error('Could not start sign-in');
    return url as string;
  },
  send: (body: unknown) => api.post<{ outboxId: string; sendAt: string }>('/mail/send', body).then((r) => r.data),
  cancelSend: (outboxId: string) => api.post(`/mail/send/${outboxId}/cancel`).then((r) => r.data),
  saveDraft: (id: string | undefined, body: unknown) =>
    (id ? api.put(`/mail/drafts/${id}`, body) : api.post('/mail/drafts', body)).then((r) => r.data as { id: string }),
  deleteDraft: (id: string) => api.delete(`/mail/drafts/${id}`).then((r) => r.data),
  /** Copies an attachment of an existing message into a new upload (used when forwarding). */
  reupload: async (messageId: string, attId: string, filename: string) => {
    const res = await api.get(`/mail/messages/${messageId}/attachments/${attId}`, { responseType: 'blob' });
    const file = new File([res.data], filename, { type: String(res.headers?.['content-type'] || 'application/octet-stream').split(';')[0] });
    return mailApi.upload(file);
  },
  upload: (file: File, onProgress?: (pct: number) => void) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post<UploadedFile>('/mail/uploads', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (e) => onProgress?.(e.total ? Math.round((e.loaded / e.total) * 100) : 0),
    }).then((r) => (Array.isArray(r.data) ? r.data[0] : r.data) as UploadedFile);
  },
  contacts: (q: string) => api.get<Contact[]>('/mail/contacts', { params: { q } }).then((r) => (Array.isArray(r.data) ? r.data : (r.data as any)?.items || [])),
  notifications: (since: string) =>
    api.get<{ items: MailNotification[]; counts: MailCounts; serverTime?: string }>('/mail/notifications', { params: { since }, forbiddenToast: false }).then((r) => r.data),
  getSettings: () => api.get<MailSettings>('/mail/settings').then((r) => r.data),
  putSettings: (body: unknown) => api.put<MailSettings>('/mail/settings', body).then((r) => r.data),
  attachmentUrl: (messageId: string, attId: string) => `/mail/messages/${messageId}/attachments/${attId}`,
};
