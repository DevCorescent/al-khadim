'use client';
/**
 * Help centre drawer (right side; full screen on phones). Reads `helpOpen` from
 * the assistant bus. Search, "For this page", categories, tutorial detail with
 * an animated walkthrough, "Start guided tour" and "Ask AI to guide me".
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, BookOpen, GraduationCap, MapPin, Search, X } from 'lucide-react';
import { useAssistantBus } from '@/lib/assistantBus';
import { useSingleton } from './singleton';
import { getTutorial, searchTutorials, tutorialsByCategory, tutorialsForPath, type TutorialCategory } from '@/lib/tutorials';
import { CATEGORY_META, GOLD_TEXT, IVORY, NAVY, TutorialCard, TutorialDetail, useCompleted, useVisibleTutorials } from './shared';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function HelpCenter() {
  const open = useAssistantBus((s) => s.helpOpen);
  const owner = useSingleton('help-center');
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || !owner) return null;
  return createPortal(<AnimatePresence>{open && <Drawer key="help" />}</AnimatePresence>, document.body);
}

function Drawer() {
  const setHelpOpen = useAssistantBus((s) => s.setHelpOpen);
  const close = () => setHelpOpen(false);
  const pathname = usePathname() || '/admin';
  const reduced = useReducedMotion();
  const visible = useVisibleTutorials();
  const visibleIds = useMemo(() => new Set(visible.map((t) => t.id)), [visible]);
  const done = useCompleted();

  const [q, setQ] = useState('');
  const [cat, setCat] = useState<TutorialCategory | 'All'>('All');
  const [detailId, setDetailId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const forPage = useMemo(() => tutorialsForPath(pathname).filter((t) => visibleIds.has(t.id)).slice(0, 4), [pathname, visibleIds]);
  const results = useMemo(() => (q.trim() ? searchTutorials(q, 40).filter((t) => visibleIds.has(t.id)) : null), [q, visibleIds]);
  const groups = useMemo(() => tutorialsByCategory(visible), [visible]);
  const detail = detailId ? getTutorial(detailId) : undefined;

  // Focus management: remember the opener, focus search, restore on close.
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => searchRef.current?.focus({ preventScroll: true }), 50);
    return () => { clearTimeout(t); try { prev?.focus?.({ preventScroll: true }); } catch { /* ignore */ } };
  }, []);

  useEffect(() => { bodyRef.current?.scrollTo({ top: 0 }); }, [detailId]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      if (detailId) setDetailId(null);
      else close();
      return;
    }
    if (e.key !== 'Tab' || !panelRef.current) return;
    const nodes = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null);
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const list = results ?? (cat === 'All' ? null : visible.filter((t) => t.category === cat));

  return (
    <div className="fixed inset-0 z-[120]" onKeyDown={onKeyDown}>
      <motion.div
        className="absolute inset-0"
        style={{ background: 'rgba(16,38,56,0.35)' }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: reduced ? 0 : 0.2 }}
        onClick={close}
        aria-hidden
      />
      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Help centre"
        className="absolute inset-y-0 right-0 w-full sm:w-[460px] sm:max-w-[92vw] bg-white shadow-2xl flex flex-col sm:rounded-l-2xl overflow-hidden"
        initial={reduced ? { opacity: 0 } : { x: '100%' }}
        animate={reduced ? { opacity: 1 } : { x: 0 }}
        exit={reduced ? { opacity: 0 } : { x: '100%' }}
        transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 38 }}
      >
        {/* Header */}
        <div className="shrink-0 px-4 pt-4 pb-3 border-b border-gray-100" style={{ background: IVORY }}>
          <div className="flex items-center gap-2">
            {detail ? (
              <button type="button" onClick={() => setDetailId(null)} className="h-8 w-8 -ml-1 rounded-lg flex items-center justify-center text-gray-600 hover:bg-white" aria-label="Back to all guides">
                <ArrowLeft size={17} />
              </button>
            ) : (
              <span className="h-8 w-8 rounded-lg flex items-center justify-center text-white" style={{ background: NAVY }} aria-hidden><GraduationCap size={16} /></span>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-bold text-[#102638] leading-tight">Help centre</div>
              <div className="text-[11.5px] text-gray-500">Guides and guided tours for every feature</div>
            </div>
            <button type="button" onClick={close} className="h-8 w-8 rounded-lg flex items-center justify-center text-gray-500 hover:bg-white" aria-label="Close help centre">
              <X size={17} />
            </button>
          </div>
          {!detail && (
            <label className="mt-3 flex items-center gap-2 h-10 rounded-xl bg-white border border-gray-200 px-3 focus-within:border-[#C3A16A] focus-within:ring-2 focus-within:ring-[#C3A16A]/25">
              <Search size={15} className="text-gray-400 shrink-0" />
              <input
                ref={searchRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="What do you want to do?"
                className="flex-1 min-w-0 bg-transparent text-[13.5px] outline-none placeholder:text-gray-400"
                aria-label="Search help"
              />
              {q && <button type="button" onClick={() => setQ('')} className="text-gray-400 hover:text-gray-600" aria-label="Clear search"><X size={14} /></button>}
            </label>
          )}
        </div>

        {/* Body */}
        <div ref={bodyRef} className="flex-1 overflow-y-auto overscroll-contain">
          <AnimatePresence mode="wait" initial={false}>
            {detail ? (
              <motion.div key={`d-${detail.id}`} className="p-4" initial={reduced ? false : { opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={reduced ? undefined : { opacity: 0, x: 16 }} transition={{ duration: 0.18 }}>
                <TutorialDetail tutorial={detail} onOpen={setDetailId} visibleIds={visibleIds} />
              </motion.div>
            ) : (
              <motion.div key="list" className="p-4 space-y-5" initial={reduced ? false : { opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={reduced ? undefined : { opacity: 0, x: -16 }} transition={{ duration: 0.18 }}>
                {/* Category chips */}
                <div className="-mx-4 px-4 flex gap-1.5 overflow-x-auto pb-1 scrollbar-thin" role="tablist" aria-label="Categories">
                  {(['All', ...groups.map((g) => g.category)] as (TutorialCategory | 'All')[]).map((c) => {
                    const on = cat === c && !results;
                    const Icon = c === 'All' ? BookOpen : CATEGORY_META[c].icon;
                    return (
                      <button
                        key={c}
                        type="button"
                        role="tab"
                        aria-selected={on}
                        onClick={() => { setCat(c); setQ(''); }}
                        className={`shrink-0 inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-semibold border transition-colors ${on ? 'text-white border-transparent' : 'text-gray-600 border-gray-200 hover:border-[#C3A16A]'}`}
                        style={on ? { background: NAVY } : undefined}
                      >
                        <Icon size={12} /> {c}
                      </button>
                    );
                  })}
                </div>

                {list ? (
                  <section aria-label={results ? 'Search results' : cat}>
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 mb-2">
                      {results ? `${results.length} result${results.length === 1 ? '' : 's'}` : `${cat} · ${list.length} guides`}
                    </div>
                    {list.length ? (
                      <div className="space-y-2">{list.map((t) => <TutorialCard key={t.id} tutorial={t} onOpen={setDetailId} done={done.has(t.id)} />)}</div>
                    ) : (
                      <div className="text-center py-10 text-[13px] text-gray-500">
                        No guides match “{q}”. Try other words, or ask the AI assistant.
                      </div>
                    )}
                  </section>
                ) : (
                  <>
                    {forPage.length > 0 && (
                      <section aria-label="For this page">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide mb-2" style={{ color: GOLD_TEXT }}>
                          <MapPin size={12} /> For this page
                        </div>
                        <div className="space-y-2">{forPage.map((t) => <TutorialCard key={t.id} tutorial={t} onOpen={setDetailId} done={done.has(t.id)} />)}</div>
                      </section>
                    )}
                    {groups.map((g) => {
                      const Icon = CATEGORY_META[g.category].icon;
                      return (
                        <section key={g.category} aria-label={g.category}>
                          <div className="flex items-center gap-2 mb-2">
                            <span className="h-6 w-6 rounded-lg flex items-center justify-center" style={{ background: IVORY, color: GOLD_TEXT }}><Icon size={13} /></span>
                            <span className="text-[13px] font-bold text-[#102638]">{g.category}</span>
                            <span className="text-[11px] text-gray-400">{g.tutorials.length}</span>
                            {g.tutorials.length > 3 && (
                              <button type="button" onClick={() => setCat(g.category)} className="ml-auto text-[12px] font-semibold hover:underline" style={{ color: GOLD_TEXT }}>See all</button>
                            )}
                          </div>
                          <div className="space-y-2">{g.tutorials.slice(0, 3).map((t) => <TutorialCard key={t.id} tutorial={t} onOpen={setDetailId} done={done.has(t.id)} />)}</div>
                        </section>
                      );
                    })}
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="shrink-0 border-t border-gray-100 px-4 py-2.5 flex items-center justify-between text-[12px]" style={{ paddingBottom: 'max(0.625rem, env(safe-area-inset-bottom))' }}>
          <span className="text-gray-400">{visible.length} guides</span>
          <Link href="/admin/help" onClick={close} className="font-semibold hover:underline inline-flex items-center gap-1" style={{ color: GOLD_TEXT }}>
            <BookOpen size={13} /> Open help library
          </Link>
        </div>
      </motion.div>
      <span className="sr-only" aria-live="polite">{results ? `${results.length} guides found` : ''}</span>
    </div>
  );
}
