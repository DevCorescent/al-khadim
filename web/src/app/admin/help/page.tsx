'use client';
/** Help library: search, categories, popular guides and tutorial detail with animated walkthroughs. */
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, GraduationCap, PlayCircle, Search, Sparkles, X, Star } from 'lucide-react';
import { useAssistantBus } from '@/lib/assistantBus';
import { POPULAR_TUTORIAL_IDS, WELCOME_TOUR_ID, getTutorial, searchTutorials, tutorialsByCategory, type TutorialCategory } from '@/lib/tutorials';
import { CATEGORY_META, GOLD, GOLD_TEXT, IVORY, NAVY, TutorialCard, TutorialDetail, useCompleted, useVisibleTutorials } from '@/components/admin/help/shared';
import { PageSkeleton } from '@/components/ui/Loaders';

const SUGGESTED = ['Create an invoice', 'Record a payment', 'Approve leave', 'Add an employee', 'Schedule an interview', 'Send a campaign'];
const slug = (c: string) => c.toLowerCase().replace(/[^a-z]+/g, '-');

export default function HelpPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="list" />}>
      <HelpLibrary />
    </Suspense>
  );
}

function HelpLibrary() {
  const router = useRouter();
  const pathname = usePathname() || '/admin/help';
  const params = useSearchParams();
  const reduced = useReducedMotion();
  const startTour = useAssistantBus((s) => s.startTour);
  const openAssistant = useAssistantBus((s) => s.openAssistant);
  const visible = useVisibleTutorials();
  const visibleIds = useMemo(() => new Set(visible.map((t) => t.id)), [visible]);
  const done = useCompleted();
  const [q, setQ] = useState(params.get('q') ?? '');
  const searchRef = useRef<HTMLInputElement>(null);

  const detailId = params.get('t');
  const detail = detailId && visibleIds.has(detailId) ? getTutorial(detailId) : undefined;
  const groups = useMemo(() => tutorialsByCategory(visible), [visible]);
  const popular = useMemo(() => POPULAR_TUTORIAL_IDS.filter((id) => visibleIds.has(id)).slice(0, 6).map((id) => getTutorial(id)!), [visibleIds]);
  const results = useMemo(() => (q.trim() ? searchTutorials(q, 40).filter((t) => visibleIds.has(t.id)) : null), [q, visibleIds]);

  const open = (id: string | null) => {
    const sp = new URLSearchParams(params.toString());
    if (id) sp.set('t', id); else sp.delete('t');
    router.push(`${pathname}${sp.toString() ? `?${sp}` : ''}`, { scroll: false });
  };

  // Scroll the admin <main> scroller to top when switching views.
  useEffect(() => {
    document.querySelector('main')?.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  }, [detailId, reduced]);

  const jumpTo = (c: TutorialCategory) => {
    setQ('');
    setTimeout(() => document.getElementById(`help-cat-${slug(c)}`)?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' }), 30);
  };

  if (detail) {
    return (
      <div className="max-w-3xl mx-auto pb-10">
        <button type="button" onClick={() => open(null)} className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-gray-600 hover:text-[#102638]">
          <ArrowLeft size={15} /> All guides
        </button>
        <motion.div
          key={detail.id}
          initial={reduced ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-3xl bg-white border border-gray-100 shadow-sm p-4 sm:p-6"
        >
          <TutorialDetail tutorial={detail} onOpen={(id) => open(id)} visibleIds={visibleIds} />
        </motion.div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto pb-10 space-y-6">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl px-5 py-7 sm:px-10 sm:py-10 text-white" style={{ background: `linear-gradient(135deg, ${NAVY} 0%, #1b3a52 100%)` }}>
        <div aria-hidden className="absolute -right-16 -top-16 h-56 w-56 rounded-full opacity-20" style={{ background: GOLD }} />
        <div aria-hidden className="absolute right-24 -bottom-20 h-40 w-40 rounded-full opacity-10" style={{ background: GOLD }} />
        <div className="relative max-w-2xl">
          <div className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold" style={{ background: 'rgba(195,161,106,0.18)', color: GOLD }}>
            <GraduationCap size={13} /> Help & tutorials
          </div>
          <h1 className="mt-3 text-2xl sm:text-3xl font-bold leading-tight">How can we help?</h1>
          <p className="mt-1.5 text-[13.5px] sm:text-[14.5px] text-white/75">Step-by-step guides for every part of the console. Watch the walkthrough, then play it as a guided tour on the real page.</p>
          <label data-tour="help-search" className="mt-5 flex items-center gap-2 h-12 rounded-2xl bg-white px-4 shadow-lg focus-within:ring-2 focus-within:ring-[#C3A16A]">
            <Search size={18} className="text-gray-400 shrink-0" />
            <input
              ref={searchRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search guides — e.g. “record a payment”"
              className="flex-1 min-w-0 bg-transparent text-[14.5px] text-gray-800 outline-none placeholder:text-gray-400"
              aria-label="Search help guides"
            />
            {q && <button type="button" onClick={() => { setQ(''); searchRef.current?.focus(); }} className="text-gray-400 hover:text-gray-600" aria-label="Clear search"><X size={16} /></button>}
          </label>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {SUGGESTED.map((s) => (
              <button key={s} type="button" onClick={() => setQ(s)} className="rounded-full px-2.5 py-1 text-[12px] font-medium text-white/85 border border-white/20 hover:bg-white/10">{s}</button>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            {visibleIds.has(WELCOME_TOUR_ID) && (
              <button type="button" onClick={() => startTour(WELCOME_TOUR_ID, 0)} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl text-[13px] font-semibold" style={{ background: GOLD, color: NAVY }}>
                <PlayCircle size={16} /> Take the welcome tour
              </button>
            )}
            <button type="button" onClick={() => openAssistant()} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl text-[13px] font-semibold border border-white/25 hover:bg-white/10">
              <Sparkles size={15} /> Ask the AI assistant
            </button>
          </div>
        </div>
      </section>

      <AnimatePresence mode="wait" initial={false}>
        {results ? (
          <motion.section key="results" initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={reduced ? undefined : { opacity: 0 }} aria-label="Search results">
            <h2 className="text-[13px] font-semibold text-gray-500 mb-3" aria-live="polite">{results.length} guide{results.length === 1 ? '' : 's'} for “{q}”</h2>
            {results.length ? (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {results.map((t) => <TutorialCard key={t.id} tutorial={t} onOpen={open} done={done.has(t.id)} variant="tile" />)}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-8 text-center">
                <p className="text-[14px] text-gray-600">No guides match that yet.</p>
                <button type="button" onClick={() => openAssistant({ prompt: q })} className="mt-3 inline-flex items-center gap-2 h-9 px-4 rounded-xl text-[13px] font-semibold text-white" style={{ background: NAVY }}>
                  <Sparkles size={14} /> Ask AI instead
                </button>
              </div>
            )}
          </motion.section>
        ) : (
          <motion.div key="browse" className="space-y-8" initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={reduced ? undefined : { opacity: 0 }}>
            {/* Categories */}
            <section aria-label="Categories">
              <h2 className="text-[15px] font-bold text-[#102638] mb-3">Browse by topic</h2>
              <div data-tour="help-categories" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                {groups.map((g, i) => {
                  const Icon = CATEGORY_META[g.category].icon;
                  return (
                    <motion.button
                      key={g.category}
                      type="button"
                      onClick={() => jumpTo(g.category)}
                      initial={reduced ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: reduced ? 0 : i * 0.03 }}
                      whileHover={reduced ? undefined : { y: -2 }}
                      className="text-left rounded-2xl border border-gray-100 bg-white p-3 sm:p-4 hover:border-[#C3A16A]/60 hover:shadow-md transition-[border-color,box-shadow] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C3A16A]"
                    >
                      <span className="h-9 w-9 rounded-xl flex items-center justify-center" style={{ background: IVORY, color: GOLD_TEXT }}><Icon size={18} /></span>
                      <span className="mt-2 block text-[13.5px] font-bold text-[#102638]">{g.category}</span>
                      <span className="block text-[11.5px] text-gray-500 leading-snug line-clamp-2">{CATEGORY_META[g.category].blurb}</span>
                      <span className="mt-1.5 block text-[11px] font-semibold" style={{ color: GOLD_TEXT }}>{g.tutorials.length} guide{g.tutorials.length === 1 ? '' : 's'}</span>
                    </motion.button>
                  );
                })}
              </div>
            </section>

            {/* Popular */}
            {popular.length > 0 && (
              <section aria-label="Popular guides">
                <h2 className="text-[15px] font-bold text-[#102638] mb-3 inline-flex items-center gap-1.5"><Star size={15} style={{ color: GOLD }} /> Popular</h2>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {popular.map((t) => <TutorialCard key={t.id} tutorial={t} onOpen={open} done={done.has(t.id)} variant="tile" />)}
                </div>
              </section>
            )}

            {/* Per category */}
            {groups.map((g) => {
              const Icon = CATEGORY_META[g.category].icon;
              return (
                <section key={g.category} id={`help-cat-${slug(g.category)}`} className="scroll-mt-4" aria-label={g.category}>
                  <div className="flex items-center gap-2 mb-3">
                    <span className="h-7 w-7 rounded-lg flex items-center justify-center" style={{ background: IVORY, color: GOLD_TEXT }}><Icon size={15} /></span>
                    <h2 className="text-[15px] font-bold text-[#102638]">{g.category}</h2>
                    <span className="text-[12px] text-gray-400">{g.tutorials.length}</span>
                  </div>
                  <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                    {g.tutorials.map((t) => <TutorialCard key={t.id} tutorial={t} onOpen={open} done={done.has(t.id)} />)}
                  </div>
                </section>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
