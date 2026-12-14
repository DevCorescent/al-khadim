'use client';
/**
 * Global search: header trigger + command palette (⌘K / Ctrl+K / "/").
 *
 * - Records come from /api/search, which only queries modules the user may view.
 * - Pages and actions are matched locally from the admin nav / quick actions,
 *   filtered with canViewPath — so every result is something the user can open.
 * - Help tutorials come from the tutorial registry (also permission-filtered).
 * - "Ask AI" hands the query to the assistant.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft, ArrowRight, Clock, CornerDownLeft, FileText, GraduationCap, History, Loader2, Search,
  Sparkles, X, Zap, Users, Briefcase, Building2, Contact, Handshake, ListTodo, Inbox, Receipt,
  Wallet, UserCheck, FolderOpen, CalendarClock, Banknote, Send, Globe, Shield, LayoutGrid,
} from 'lucide-react';
import { clsx } from 'clsx';
import api from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { canViewPath } from '@/lib/permissions';
import { navItems } from '@/lib/adminNav';
import { openMailWindow } from '@/lib/mail/openWindow';
import { QUICK_ACTIONS, canUseQuickAction } from '@/lib/quickActions';
import { useAssistantBus } from '@/lib/assistantBus';
import { searchTutorials } from '@/lib/tutorials';
import { Skeleton } from '@/components/ui/Loaders';

const NAVY = '#102638';
const GOLD = '#C3A16A';
const IVORY = '#F7F5F0';
const GOLD_TEXT = '#8A6D42';

type Hit = { id: string; type: string; title: string; subtitle?: string; meta?: string; badge?: string; href: string };
type Group = { type: string; label: string; total: number; items: Hit[] };
type Resp = { q: string; groups: Group[]; total: number; scopes?: { type: string; label: string }[] };

type Row =
  | { kind: 'record'; key: string; hit: Hit; group: string }
  | { kind: 'page'; key: string; label: string; parent?: string; href: string; icon: any }
  | { kind: 'action'; key: string; label: string; href: string; icon: any }
  | { kind: 'help'; key: string; id: string; title: string; summary: string }
  | { kind: 'ai'; key: string; q: string }
  | { kind: 'recent'; key: string; q: string };

const TYPE_ICON: Record<string, any> = {
  candidates: Users, jobs: Briefcase, clients: Building2, contacts: Contact, deals: Handshake, tasks: ListTodo,
  enquiries: Inbox, invoices: Receipt, expenses: Wallet, employees: UserCheck, documents: FolderOpen,
  interviews: CalendarClock, payroll: Banknote, campaigns: Send, pages: Globe, users: Shield,
};

const RECENT_KEY = 'gs-recent';
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

function useDebounced<T>(v: T, ms: number) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

/** Wraps every query token occurrence in <mark>. */
function Highlight({ text, q }: { text?: string; q: string }) {
  if (!text) return null;
  const tokens = Array.from(new Set(norm(q).split(/\s+/).filter(t => t.length > 0))).sort((a, b) => b.length - a.length);
  if (!tokens.length) return <>{text}</>;
  const re = new RegExp(`(${tokens.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  const parts = text.split(re);
  return <>{parts.map((p, i) => re.test(p) && (re.lastIndex = 0, true)
    ? <mark key={i} className="bg-transparent font-bold" style={{ color: NAVY, boxShadow: `inset 0 -0.42em 0 ${GOLD}55` }}>{p}</mark>
    : <span key={i}>{p}</span>)}</>;
}

/** Simple local scorer for pages/actions. */
function localScore(q: string, ...fields: string[]) {
  const nq = norm(q).trim(); if (!nq) return 0;
  const toks = nq.split(/\s+/);
  const hay = fields.map(norm).join(' ');
  if (!toks.every(t => hay.includes(t))) return 0;
  let s = 1;
  const first = norm(fields[0]);
  if (first === nq) s += 50; else if (first.startsWith(nq)) s += 30; else if (first.includes(nq)) s += 15;
  return s;
}

/* ───────────────────────── Trigger (header) ───────────────────────── */

export function SearchTrigger() {
  const setOpen = useAssistantBus(s => s.setSearchOpen);
  const [mac, setMac] = useState(true);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)), []);
  return (
    <>
      <button onClick={() => setOpen(true)} data-tour="global-search"
        className="hidden md:flex items-center gap-2.5 h-9 w-full max-w-[440px] px-3 rounded-xl border border-[#102638]/10 bg-white/80 text-left text-[12.5px] text-gray-400 hover:border-[#C3A16A]/60 hover:bg-white hover:shadow-[0_6px_18px_-12px_rgba(16,38,56,0.45)] transition-all">
        <Search size={14} className="shrink-0" style={{ color: NAVY }} />
        <span className="flex-1 truncate">Search candidates, clients, invoices, employees…</span>
        <kbd className="shrink-0 text-[10.5px] font-semibold text-gray-500 border border-gray-200 bg-gray-50 rounded-md px-1.5 py-0.5">{mac ? '⌘' : 'Ctrl'} K</kbd>
      </button>
      <button onClick={() => setOpen(true)} aria-label="Search"
        className="md:hidden w-9 h-9 flex items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100">
        <Search size={17} />
      </button>
    </>
  );
}

/* ───────────────────────── Palette ───────────────────────── */

export default function GlobalSearch() {
  const open = useAssistantBus(s => s.searchOpen);
  const setOpen = useAssistantBus(s => s.setSearchOpen);
  const openAssistant = useAssistantBus(s => s.openAssistant);
  const startTour = useAssistantBus(s => s.startTour);
  const user = useAuth(s => s.user);
  const router = useRouter();
  const [q, setQ] = useState('');
  const [scope, setScope] = useState<string>('all');
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const [mounted, setMounted] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => setMounted(true), []);

  // Global shortcuts: ⌘K / Ctrl+K anywhere; "/" when not typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = /INPUT|TEXTAREA|SELECT/.test(t?.tagName) || t?.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(!useAssistantBus.getState().searchOpen); }
      else if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) { e.preventDefault(); setOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);

  useEffect(() => {
    if (!open) return;
    try { setRecent(JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')); } catch { /* ignore */ }
    setActive(0);
    const t = setTimeout(() => inputRef.current?.focus(), 30);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { clearTimeout(t); document.body.style.overflow = prev; };
  }, [open]);

  const close = useCallback(() => { setOpen(false); }, [setOpen]);
  const remember = (term: string) => {
    const t = term.trim(); if (t.length < 2) return;
    const next = [t, ...recent.filter(r => r.toLowerCase() !== t.toLowerCase())].slice(0, 6);
    setRecent(next); try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };

  // Prefix modes: ">" actions only, "?" help only.
  const mode = q.startsWith('>') ? 'actions' : q.startsWith('?') ? 'help' : 'all';
  const term = mode === 'all' ? q : q.slice(1);
  const dq = useDebounced(term.trim(), 180);
  const remoteEnabled = open && mode === 'all' && dq.length >= 2;

  const { data, isFetching, isError } = useQuery<Resp>({
    queryKey: ['global-search', dq, scope],
    queryFn: ({ signal }) => api.get('/search', { params: { q: dq, type: scope === 'all' || ['pages', 'actions', 'help'].includes(scope) ? undefined : scope }, signal }).then(r => r.data),
    enabled: remoteEnabled && !['pages', 'actions', 'help'].includes(scope),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

  const pages = useMemo(() => navItems.flatMap(item => item.children
    ? item.children.map(c => ({ label: c.label, parent: item.label, href: c.href, icon: c.icon }))
    : [{ label: item.label, parent: undefined as string | undefined, href: item.href!, icon: item.icon }])
    .filter(p => canViewPath(user, p.href))
    // Payroll is listed under both Finance and HR — keep one row per page (unique React keys).
    .filter((p, i, all) => all.findIndex(q => q.href === p.href) === i), [user]);
  const actions = useMemo(() => QUICK_ACTIONS.filter(a => canUseQuickAction(user, a)), [user]);

  const rows: { section: string; rows: Row[] }[] = useMemo(() => {
    const t = term.trim();
    const out: { section: string; rows: Row[] }[] = [];
    const showLocal = (s: string) => scope === 'all' || scope === s;

    if (!t) {
      if (mode === 'all' && recent.length) out.push({ section: 'Recent searches', rows: recent.map(r => ({ kind: 'recent', key: `r:${r}`, q: r })) });
      if (mode !== 'help') out.push({ section: 'Quick actions', rows: actions.slice(0, mode === 'actions' ? 20 : 6).map(a => ({ kind: 'action', key: `a:${a.href}`, label: a.label, href: a.href, icon: a.icon })) });
      if (mode === 'all') out.push({ section: 'Go to', rows: pages.slice(0, 8).map(p => ({ kind: 'page', key: `p:${p.href}`, label: p.label, parent: p.parent, href: p.href, icon: p.icon })) });
      if (mode === 'help') {
        const help = safeTutorials('', user).slice(0, 8);
        out.push({ section: 'Tutorials', rows: help.map(h => ({ kind: 'help', key: `h:${h.id}`, id: h.id, title: h.title, summary: h.summary })) });
      }
      return out;
    }

    if (mode === 'all' && showLocal('pages')) {
      const ps = pages.map(p => ({ p, s: localScore(t, p.label, p.parent ?? '') })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, scope === 'pages' ? 20 : 4);
      if (ps.length) out.push({ section: 'Pages', rows: ps.map(({ p }) => ({ kind: 'page', key: `p:${p.href}`, label: p.label, parent: p.parent, href: p.href, icon: p.icon })) });
    }
    if ((mode === 'all' && showLocal('actions')) || mode === 'actions') {
      const as = actions.map(a => ({ a, s: localScore(t, a.label, a.keywords) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, mode === 'actions' || scope === 'actions' ? 20 : 3);
      if (as.length) out.push({ section: 'Actions', rows: as.map(({ a }) => ({ kind: 'action', key: `a:${a.href}`, label: a.label, href: a.href, icon: a.icon })) });
    }
    if (mode === 'all' && data && !['pages', 'actions', 'help'].includes(scope)) {
      for (const g of data.groups) {
        out.push({ section: g.total > g.items.length ? `${g.label} · top ${g.items.length}` : g.label, rows: g.items.map(h => ({ kind: 'record', key: `${g.type}:${h.id}`, hit: h, group: g.type })) });
      }
    }
    if ((mode === 'all' && showLocal('help')) || mode === 'help') {
      const hs = safeTutorials(t, user).slice(0, mode === 'help' || scope === 'help' ? 12 : 3);
      if (hs.length) out.push({ section: 'Help & tutorials', rows: hs.map(h => ({ kind: 'help', key: `h:${h.id}`, id: h.id, title: h.title, summary: h.summary })) });
    }
    if (mode !== 'actions') out.push({ section: 'Ask AI', rows: [{ kind: 'ai', key: 'ai', q: t }] });
    return out;
  }, [term, mode, scope, recent, actions, pages, data, user]);

  const flat = useMemo(() => rows.flatMap(s => s.rows), [rows]);
  useEffect(() => { setActive(0); }, [q, scope]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const run = (row: Row) => {
    switch (row.kind) {
      case 'recent': setQ(row.q); inputRef.current?.focus(); return;
      case 'ai': remember(row.q); close(); openAssistant({ prompt: row.q }); return;
      case 'help': remember(term); close(); startTour(row.id); return;
      case 'record': remember(term); close(); router.push(row.hit.href); return;
      default:
        if (term.trim()) remember(term); close();
        // Mail lives in its own window.
        if (row.href === '/mail') { openMailWindow(); return; }
        router.push(row.href);
    }
  };

  const scopes = [{ type: 'all', label: 'All' }, ...(data?.scopes ?? []), { type: 'pages', label: 'Pages' }, { type: 'actions', label: 'Actions' }, { type: 'help', label: 'Help' }];

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(flat.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); const r = flat[active]; if (r) run(r); }
    else if (e.key === 'Escape') { e.preventDefault(); if (q) setQ(''); else close(); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const i = scopes.findIndex(s => s.type === scope);
      setScope(scopes[(i + (e.shiftKey ? -1 : 1) + scopes.length) % scopes.length].type);
    }
  };

  const loading = remoteEnabled && isFetching;
  // Previous results kept on screen while a new query loads — dimmed so they don't read as matches.
  const stale = mode === 'all' && !!data && term.trim().length >= 2 && data.q !== term.trim();
  // Records search in flight (incl. the debounce gap) and nothing current on screen yet → show a "Searching…" row.
  const searchingRecords = open && mode === 'all' && !isError && !['pages', 'actions', 'help'].includes(scope)
    && term.trim().length >= 2 && (isFetching || dq !== term.trim()) && (!data || data.q !== term.trim());
  const noRecords = mode === 'all' && dq.length >= 2 && data && !isFetching && data.total === 0 && rows.filter(r => r.section !== 'Ask AI').length === 0;
  let idx = -1;

  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label="Search">
          <motion.div className="absolute inset-0" style={{ background: 'rgba(16,38,56,0.35)', backdropFilter: 'blur(6px)' }}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} onClick={close} />
          <div className="absolute inset-0 sm:inset-x-0 sm:top-[9vh] sm:bottom-auto flex justify-center pointer-events-none sm:px-4">
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
            className="pointer-events-auto w-full h-full sm:h-auto sm:w-[720px] sm:max-w-full flex flex-col bg-white sm:rounded-2xl overflow-hidden shadow-[0_40px_80px_-24px_rgba(16,38,56,0.45)] sm:ring-1 sm:ring-[#102638]/10 sm:max-h-[78vh]"
            style={{ paddingTop: 'env(safe-area-inset-top)' }}>
            {/* Input */}
            <div className="flex items-center gap-3 px-4 sm:px-5 h-[60px] border-b border-gray-100 shrink-0">
              <button onClick={close} className="sm:hidden -ml-1 w-8 h-8 flex items-center justify-center rounded-lg text-gray-500" aria-label="Close search"><ArrowLeft size={18} /></button>
              {loading ? <Loader2 size={18} className="animate-spin shrink-0" style={{ color: GOLD }} /> : <Search size={18} className="shrink-0 hidden sm:block" style={{ color: NAVY }} />}
              <input ref={inputRef} value={q} onChange={e => setQ(e.target.value)} onKeyDown={onKeyDown}
                placeholder={mode === 'actions' ? 'Search actions…' : mode === 'help' ? 'Search help & tutorials…' : 'Search anything — names, numbers, emails, pages…'}
                className="flex-1 min-w-0 bg-transparent text-[15px] text-gray-800 placeholder:text-gray-400 outline-none"
                autoComplete="off" spellCheck={false} enterKeyHint="search" aria-autocomplete="list" aria-controls="gs-list" />
              {q && <button onClick={() => { setQ(''); inputRef.current?.focus(); }} className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100" aria-label="Clear"><X size={15} /></button>}
              <kbd className="hidden sm:inline text-[10.5px] font-semibold text-gray-400 border border-gray-200 rounded-md px-1.5 py-0.5">Esc</kbd>
            </div>

            {/* Scopes */}
            {mode === 'all' && (
              <div className="flex gap-1.5 px-4 sm:px-5 py-2.5 overflow-x-auto scrollbar-none border-b border-gray-100 shrink-0">
                {scopes.map(s => (
                  <button key={s.type} onClick={() => { setScope(s.type); inputRef.current?.focus(); }}
                    className={clsx('shrink-0 h-7 px-3 rounded-lg text-[12px] font-semibold transition-colors',
                      scope === s.type ? 'text-white' : 'text-gray-500 bg-gray-50 hover:bg-[#F7F5F0] hover:text-[#102638]')}
                    style={scope === s.type ? { background: NAVY } : undefined}>
                    {s.label}
                  </button>
                ))}
              </div>
            )}

            {/* Results */}
            {searchingRecords && (
              <div role="status" aria-live="polite" className="flex items-center gap-2.5 px-5 sm:px-6 pt-2.5 pb-1 text-[12px] font-medium text-gray-500 shrink-0">
                <Loader2 size={13} className="animate-spin shrink-0" style={{ color: GOLD }} />
                Searching records for “{term.trim()}”…
              </div>
            )}
            <div ref={listRef} id="gs-list" role="listbox" className={clsx('flex-1 overflow-y-auto overscroll-contain px-2 sm:px-3 py-2 transition-opacity duration-150', stale && 'opacity-50')}>
              {isError && <p className="px-3 py-3 text-[12.5px]" style={{ color: GOLD_TEXT }}>Search is unavailable right now. Pages, actions and help still work.</p>}
              {noRecords && (
                <div className="px-3 py-8 text-center">
                  <p className="text-[13px] text-gray-600">No records match “{dq}”{scope !== 'all' ? ` in ${scopes.find(s => s.type === scope)?.label}` : ''}.</p>
                  <p className="text-[12px] text-gray-400 mt-1">Try fewer words, a phone number, an invoice or employee number — or ask AI below.</p>
                </div>
              )}
              {searchingRecords && !data && (
                <div aria-hidden className="px-1 pb-1">
                  {[0, 1, 2].map(i => (
                    <div key={i} className="flex items-center gap-3 px-3 py-2.5">
                      <Skeleton className="w-8 h-8 rounded-lg shrink-0" />
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <Skeleton className="h-3" style={{ width: `${40 + i * 15}%` }} />
                        <Skeleton className="h-2.5 w-1/4" />
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {rows.map(section => (
                <div key={section.section} className="mb-1.5">
                  <p className="px-3 pt-2 pb-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-gray-400">{section.section}</p>
                  {section.rows.map(row => {
                    idx++;
                    const i = idx;
                    const isActive = i === active;
                    return (
                      <button key={row.key} data-idx={i} role="option" aria-selected={isActive}
                        onMouseMove={() => active !== i && setActive(i)} onClick={() => run(row)}
                        className={clsx('w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors', isActive ? 'bg-[#F7F5F0]' : 'hover:bg-gray-50')}>
                        <RowIcon row={row} active={isActive} />
                        <RowBody row={row} q={term} />
                        {isActive && <CornerDownLeft size={14} className="hidden sm:block shrink-0 text-gray-400" />}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>

            {/* Footer */}
            <div className="hidden sm:flex items-center gap-4 px-5 h-10 border-t border-gray-100 text-[11px] text-gray-400 shrink-0" style={{ background: '#FCFBF8' }}>
              <span className="inline-flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span>
              <span className="inline-flex items-center gap-1"><Kbd>↵</Kbd> open</span>
              <span className="inline-flex items-center gap-1"><Kbd>Tab</Kbd> filter</span>
              <span className="inline-flex items-center gap-1"><Kbd>&gt;</Kbd> actions</span>
              <span className="inline-flex items-center gap-1"><Kbd>?</Kbd> help</span>
              <span className="ml-auto inline-flex items-center gap-1"><Shield size={11} /> Results limited to what your role can access</span>
            </div>
          </motion.div>
          </div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

function safeTutorials(q: string, user: any): { id: string; title: string; summary: string }[] {
  try {
    const list = searchTutorials(q, 40) as any[];
    return list.filter(t => canViewPath(user, t.route));
  } catch { return []; }
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="min-w-[18px] text-center font-semibold text-gray-500 border border-gray-200 bg-white rounded px-1 leading-4">{children}</kbd>;
}

function RowIcon({ row, active }: { row: Row; active: boolean }) {
  let Icon: any = FileText;
  if (row.kind === 'record') Icon = TYPE_ICON[row.group] ?? FileText;
  else if (row.kind === 'page') Icon = row.icon ?? LayoutGrid;
  else if (row.kind === 'action') Icon = row.icon ?? Zap;
  else if (row.kind === 'help') Icon = GraduationCap;
  else if (row.kind === 'ai') Icon = Sparkles;
  else if (row.kind === 'recent') Icon = History;
  const ai = row.kind === 'ai';
  return (
    <span className={clsx('w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors', ai && 'shadow-[0_0_0_1px_rgba(195,161,106,0.5),0_6px_16px_-8px_rgba(195,161,106,0.9)]')}
      style={{ background: ai ? `linear-gradient(135deg, ${NAVY}, #24405A)` : active ? '#fff' : IVORY, color: ai ? GOLD : NAVY }}>
      <Icon size={16} />
    </span>
  );
}

function RowBody({ row, q }: { row: Row; q: string }) {
  if (row.kind === 'record') {
    const h = row.hit;
    return (
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="text-[13.5px] font-semibold truncate" style={{ color: NAVY }}><Highlight text={h.title} q={q} /></span>
          {h.badge && <span className="shrink-0 text-[10px] font-semibold rounded-md px-1.5 py-0.5" style={{ background: IVORY, color: GOLD_TEXT }}>{h.badge}</span>}
        </span>
        <span className="block text-[11.5px] text-gray-500 truncate">
          <Highlight text={[h.subtitle, h.meta].filter(Boolean).join(' · ')} q={q} />
        </span>
      </span>
    );
  }
  if (row.kind === 'page') return <Line title={<Highlight text={row.label} q={q} />} sub={row.parent ? `${row.parent} › ${row.label}` : 'Page'} right={<ArrowRight size={13} className="text-gray-300" />} />;
  if (row.kind === 'action') return <Line title={<Highlight text={row.label} q={q} />} sub="Action" />;
  if (row.kind === 'help') return <Line title={<Highlight text={row.title} q={q} />} sub={row.summary} right={<span className="text-[10.5px] font-semibold shrink-0" style={{ color: GOLD_TEXT }}>Guided tour</span>} />;
  if (row.kind === 'recent') return <Line title={row.q} sub="Recent search" right={<Clock size={12} className="text-gray-300" />} />;
  return <Line title={<>Ask AI: <span className="font-normal text-gray-600">“{row.q}”</span></>} sub="Get an answer, a report, or step-by-step help — within your permissions" />;
}

function Line({ title, sub, right }: { title: React.ReactNode; sub?: string; right?: React.ReactNode }) {
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-semibold truncate" style={{ color: NAVY }}>{title}</span>
        {sub && <span className="block text-[11.5px] text-gray-500 truncate">{sub}</span>}
      </span>
      {right}
    </>
  );
}
