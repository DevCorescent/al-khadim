'use client';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Address, MailCategory, MailView } from './types';

export type ReadingPane = 'right' | 'bottom' | 'off';
export type Density = 'comfortable' | 'compact';

export interface MailFilters {
  q: string;
  from?: string;
  accountId?: string;
  hasAttachments?: boolean;
  after?: string;
  before?: string;
}

export interface ComposeDraft {
  key: string;
  accountId?: string;
  to: Address[];
  cc: Address[];
  bcc: Address[];
  subject: string;
  html: string;
  inReplyTo?: string;
  references?: string;
  draftId?: string;
  /** Message this draft replies to / forwards (used by AI tools). */
  replyToMessageId?: string;
  attachments?: { id: string; filename: string; size: number; contentType: string }[];
  mode?: 'new' | 'reply' | 'replyAll' | 'forward';
  minimized?: boolean;
  maximized?: boolean;
}

interface MailUiState {
  view: MailView;
  accountId: string | null;
  folderId: string | null;
  label: string | null;
  category: MailCategory;
  filters: MailFilters;
  openId: string | null;
  selected: string[];
  focusIndex: number;
  /** True once the user navigates with j/k (shows the focus ring). */
  kbdNav: boolean;

  readingPane: ReadingPane;
  density: Density;
  railCollapsed: boolean;
  /** Mobile/tablet: the rail drawer. */
  railOpen: boolean;

  composes: ComposeDraft[];
  overlay: null | 'shortcuts' | 'connect' | 'accounts';

  navigate: (p: { view: MailView; accountId?: string | null; folderId?: string | null; label?: string | null }) => void;
  setCategory: (c: MailCategory) => void;
  setFilters: (f: Partial<MailFilters>) => void;
  clearFilters: () => void;
  open: (id: string | null) => void;
  toggleSelect: (id: string) => void;
  setSelected: (ids: string[]) => void;
  setFocusIndex: (i: number, kbd?: boolean) => void;
  setReadingPane: (p: ReadingPane) => void;
  setDensity: (d: Density) => void;
  setRailCollapsed: (v: boolean) => void;
  setRailOpen: (v: boolean) => void;
  setOverlay: (o: MailUiState['overlay']) => void;

  compose: (d?: Partial<ComposeDraft>) => string;
  updateCompose: (key: string, patch: Partial<ComposeDraft>) => void;
  closeCompose: (key: string) => void;
}

const newKey = () => Math.random().toString(36).slice(2, 10);

export const useMail = create<MailUiState>()(
  persist(
    (set, get) => ({
      view: 'inbox',
      accountId: null,
      folderId: null,
      label: null,
      category: 'primary',
      filters: { q: '' },
      openId: null,
      selected: [],
      focusIndex: 0,
      kbdNav: false,
      readingPane: 'right',
      density: 'comfortable',
      railCollapsed: false,
      railOpen: false,
      composes: [],
      overlay: null,

      navigate: ({ view, accountId = null, folderId = null, label = null }) =>
        set({ view, accountId, folderId, label, openId: null, selected: [], focusIndex: 0, railOpen: false }),
      setCategory: (category) => set({ category, openId: null, selected: [], focusIndex: 0 }),
      setFilters: (f) => set((s) => ({ filters: { ...s.filters, ...f }, selected: [], focusIndex: 0 })),
      clearFilters: () => set({ filters: { q: '' }, selected: [], focusIndex: 0 }),
      open: (openId) => set({ openId }),
      toggleSelect: (id) => set((s) => ({ selected: s.selected.includes(id) ? s.selected.filter((x) => x !== id) : [...s.selected, id] })),
      setSelected: (selected) => set({ selected }),
      setFocusIndex: (focusIndex, kbd = false) => set({ focusIndex, kbdNav: kbd }),
      setReadingPane: (readingPane) => set({ readingPane }),
      setDensity: (density) => set({ density }),
      setRailCollapsed: (railCollapsed) => set({ railCollapsed }),
      setRailOpen: (railOpen) => set({ railOpen }),
      setOverlay: (overlay) => set({ overlay }),

      compose: (d = {}) => {
        const key = newKey();
        const draft: ComposeDraft = { key, to: [], cc: [], bcc: [], subject: '', html: '', mode: 'new', ...d };
        // Keep at most 3 windows; older ones minimise so the stack stays tidy.
        const rest = get().composes.map((c) => ({ ...c, minimized: true, maximized: false }));
        set({ composes: [...rest.slice(-2), draft] });
        return key;
      },
      updateCompose: (key, patch) => set((s) => ({ composes: s.composes.map((c) => (c.key === key ? { ...c, ...patch } : c)) })),
      closeCompose: (key) => set((s) => ({ composes: s.composes.filter((c) => c.key !== key) })),
    }),
    {
      name: 'ak-mail-ui',
      partialize: (s) => ({ readingPane: s.readingPane, density: s.density, railCollapsed: s.railCollapsed }),
    },
  ),
);
