'use client';
/**
 * On-page guided tour player. Mount anywhere (once is enough — extra instances
 * render nothing). Reads `activeTour` from the assistant bus, navigates to each
 * step's route, waits for the target, spotlights it and shows a step card.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Check, Lightbulb, Loader2, MessageSquareText, X, Info } from 'lucide-react';
import { useAssistantBus } from '@/lib/assistantBus';
import { useSingleton } from './singleton';
import { getTutorial } from '@/lib/tutorials';
import { CATEGORY_META, GOLD, GOLD_TEXT, NAVY, RichText, markTutorialDone, plain } from './shared';

const FIND_TIMEOUT_MS = 4000;
const PAD = 6;
const CARD_W = 360;
const GAP = 14;
const MARGIN = 12;

type Rect = { x: number; y: number; w: number; h: number };
type Status = 'idle' | 'searching' | 'found' | 'missing';

const cleanPath = (p: string) => (p.split(/[?#]/)[0] || '/').replace(/\/+$/, '') || '/';

/** First visible element matching the selector list. */
function findVisible(selector: string): HTMLElement | null {
  let list: NodeListOf<HTMLElement>;
  try { list = document.querySelectorAll<HTMLElement>(selector); } catch { return null; }
  for (const el of Array.from(list)) {
    if (el.closest('[data-tour-player]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (r.right <= 0 || r.left >= window.innerWidth) continue; // off-canvas drawers
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
    return el;
  }
  return null;
}

const toRect = (el: Element): Rect => {
  const r = el.getBoundingClientRect();
  // Clamp very tall targets to the viewport so the spotlight stays meaningful.
  const top = Math.max(r.top, 4);
  const bottom = Math.min(r.bottom, window.innerHeight - 4);
  return { x: r.left, y: top, w: r.width, h: Math.max(bottom - top, 8) };
};

const sameRect = (a: Rect | null, b: Rect | null) =>
  !!a && !!b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;

function useViewport() {
  const [vp, setVp] = useState(() => (typeof window === 'undefined' ? { w: 1280, h: 800 } : { w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return vp;
}

/** Place the card next to the target without leaving the viewport. */
function placeCard(rect: Rect | null, card: { w: number; h: number }, vp: { w: number; h: number }) {
  const cw = Math.min(card.w, vp.w - MARGIN * 2);
  const ch = card.h;
  if (!rect) return { left: (vp.w - cw) / 2, top: Math.max(MARGIN, (vp.h - ch) / 2) };
  const t = { x: rect.x - PAD, y: rect.y - PAD, w: rect.w + PAD * 2, h: rect.h + PAD * 2 };
  const clampX = (x: number) => Math.min(Math.max(MARGIN, x), vp.w - cw - MARGIN);
  const clampY = (y: number) => Math.min(Math.max(MARGIN, y), vp.h - ch - MARGIN);
  const cx = t.x + t.w / 2 - cw / 2;
  const cy = t.y + t.h / 2 - ch / 2;
  const options = [
    { fits: t.y + t.h + GAP + ch <= vp.h - MARGIN, left: clampX(cx), top: t.y + t.h + GAP },       // below
    { fits: t.y - GAP - ch >= MARGIN, left: clampX(cx), top: t.y - GAP - ch },                     // above
    { fits: t.x + t.w + GAP + cw <= vp.w - MARGIN, left: t.x + t.w + GAP, top: clampY(cy) },       // right
    { fits: t.x - GAP - cw >= MARGIN, left: t.x - GAP - cw, top: clampY(cy) },                     // left
  ];
  const best = options.find((o) => o.fits);
  if (best) return { left: best.left, top: best.top };
  // Target fills the screen: pin to the bottom-right corner.
  return { left: vp.w - cw - MARGIN, top: vp.h - ch - MARGIN };
}

export default function TourPlayer() {
  const owner = useSingleton('tour-player');
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!owner || !mounted) return null;
  return createPortal(<Player />, document.body);
}

function Player() {
  const activeTour = useAssistantBus((s) => s.activeTour);
  const assistantOpen = useAssistantBus((s) => s.assistantOpen);
  const setTourStep = useAssistantBus((s) => s.setTourStep);
  const endTour = useAssistantBus((s) => s.endTour);
  const openAssistant = useAssistantBus((s) => s.openAssistant);
  const router = useRouter();
  const pathname = usePathname() || '/';
  const reduced = useReducedMotion();
  const vp = useViewport();
  const mobile = vp.w < 640;

  const tutorial = getTutorial(activeTour?.tutorialId);
  const total = tutorial?.steps.length ?? 0;
  const idx = Math.min(Math.max(activeTour?.step ?? 0, 0), Math.max(total - 1, 0));
  const step = tutorial?.steps[idx];
  const stepKey = tutorial && step ? `${tutorial.id}:${idx}` : '';

  const [status, setStatus] = useState<Status>('idle');
  const [rect, setRect] = useState<Rect | null>(null);
  const elRef = useRef<HTMLElement | null>(null);
  const pushedFor = useRef<string>('');
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardSize, setCardSize] = useState({ w: CARD_W, h: 260 });
  const lastFocus = useRef<HTMLElement | null>(null);

  // Unknown tutorial → end.
  useEffect(() => { if (activeTour && !tutorial) endTour(); }, [activeTour, tutorial, endTour]);

  // Remember focus on start, restore on end.
  const running = !!tutorial;
  useEffect(() => {
    if (!running) return;
    lastFocus.current = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => cardRef.current?.focus({ preventScroll: true }), 60);
    return () => { clearTimeout(t); try { lastFocus.current?.focus?.({ preventScroll: true }); } catch { /* ignore */ } };
  }, [running]);

  // Navigate to the step's route when needed.
  useEffect(() => {
    if (!step || !stepKey) return;
    if (step.route && cleanPath(step.route) !== cleanPath(pathname) && pushedFor.current !== stepKey) {
      pushedFor.current = stepKey;
      router.push(step.route);
    }
  }, [stepKey, step, pathname, router]);

  // Find the target (MutationObserver + polling), then track its position.
  useEffect(() => {
    elRef.current = null;
    setRect(null);
    if (!step || !stepKey) { setStatus('idle'); return; }
    const onRoute = !step.route || cleanPath(step.route) === cleanPath(pathname);
    if (!step.target) { setStatus(onRoute ? 'found' : 'searching'); return; }
    setStatus('searching');
    if (!onRoute) return; // wait for navigation; this effect re-runs on pathname change

    let disposed = false;
    let mo: MutationObserver | null = null;
    let ro: ResizeObserver | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let track: ReturnType<typeof setInterval> | null = null;
    let raf = 0;
    const started = Date.now();

    const measure = () => {
      raf = 0;
      const el = elRef.current;
      if (!el) return;
      if (!el.isConnected) { elRef.current = null; setRect(null); setStatus('searching'); attach(); return; }
      const r = toRect(el);
      setRect((prev) => (sameRect(prev, r) ? prev : r));
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(measure); };

    const lock = (el: HTMLElement) => {
      elRef.current = el;
      mo?.disconnect(); mo = null;
      if (poll) { clearInterval(poll); poll = null; }
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
      setStatus('found');
      measure();
      ro = new ResizeObserver(schedule);
      ro.observe(el);
      track = setInterval(measure, 400); // catches layout shifts and smooth scrolling
      window.addEventListener('scroll', schedule, true);
      window.addEventListener('resize', schedule);
    };

    const tryFind = () => {
      if (disposed || elRef.current) return;
      const el = findVisible(step.target!);
      if (el) lock(el);
      else if (Date.now() - started > FIND_TIMEOUT_MS) setStatus((s) => (s === 'searching' ? 'missing' : s));
    };

    function attach() {
      if (disposed) return;
      mo = new MutationObserver(() => tryFind());
      mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'data-tour'] });
      poll = setInterval(tryFind, 250); // keeps looking after the timeout so late elements still get spotlit
      tryFind();
    }
    attach();

    return () => {
      disposed = true;
      mo?.disconnect(); ro?.disconnect();
      if (poll) clearInterval(poll);
      if (track) clearInterval(track);
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
    };
  }, [stepKey, step, pathname, reduced]);

  // Measure the card for placement.
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const upd = () => setCardSize((s) => (Math.abs(s.w - el.offsetWidth) < 1 && Math.abs(s.h - el.offsetHeight) < 1 ? s : { w: el.offsetWidth, h: el.offsetHeight }));
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    return () => ro.disconnect();
  });

  const finish = useCallback(() => {
    if (tutorial) markTutorialDone(tutorial.id);
    endTour();
  }, [tutorial, endTour]);
  const next = useCallback(() => { if (idx < total - 1) setTourStep(idx + 1); else finish(); }, [idx, total, setTourStep, finish]);
  const back = useCallback(() => { if (idx > 0) setTourStep(idx - 1); }, [idx, setTourStep]);

  // Keyboard: ← → Esc
  useEffect(() => {
    if (!tutorial || assistantOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); endTour(); return; }
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tutorial, assistantOpen, next, back, endTour]);

  if (!tutorial || !step) return null;
  // Hide (but keep the tour) while the AI panel is open.
  const hidden = assistantOpen;

  const spot = status === 'found' && rect ? rect : null;
  const pos = mobile ? null : placeCard(spot, cardSize, vp);
  // Bottom sheet on phones; flip to the top when the target sits low on the screen.
  const sheetTop = mobile && !!spot && spot.y + spot.h / 2 > vp.h * 0.55;
  const spring = reduced ? { duration: 0 } : { type: 'spring' as const, stiffness: 320, damping: 34, mass: 0.9 };
  const Icon = CATEGORY_META[tutorial.category]?.icon;
  const last = idx === total - 1;

  const askAi = () => {
    openAssistant({
      tutorialId: tutorial.id,
      prompt: `Help me with step ${idx + 1} of "${tutorial.title}": ${step.title} — ${plain(step.body)}`,
    });
  };

  return (
    <div data-tour-player="" className={hidden ? 'hidden' : ''}>
      {/* Dim layer + spotlight. Pointer events pass through so the page stays usable. */}
      <AnimatePresence>
        {!spot && (
          <motion.div
            key="dim"
            className="fixed inset-0 z-[9998] pointer-events-none"
            style={{ background: 'rgba(16,38,56,0.55)' }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.25 }}
            aria-hidden
          />
        )}
      </AnimatePresence>
      {spot && (
        <motion.div
          className="fixed left-0 top-0 z-[9998] pointer-events-none rounded-xl"
          style={{ boxShadow: `0 0 0 2px ${GOLD}, 0 0 0 9999px rgba(16,38,56,0.55)` }}
          initial={reduced ? false : { opacity: 0, x: spot.x - PAD, y: spot.y - PAD, width: spot.w + PAD * 2, height: spot.h + PAD * 2 }}
          animate={{ opacity: 1, x: spot.x - PAD, y: spot.y - PAD, width: spot.w + PAD * 2, height: spot.h + PAD * 2 }}
          transition={spring}
          aria-hidden
        >
          {!reduced && (
            <motion.span
              className="absolute inset-0 rounded-xl"
              style={{ boxShadow: `0 0 0 2px ${GOLD}` }}
              animate={{ opacity: [0.9, 0], scale: [1, 1.08] }}
              transition={{ duration: 1.6, repeat: Infinity, ease: 'easeOut' }}
            />
          )}
        </motion.div>
      )}

      {/* Step card */}
      <motion.div
        ref={cardRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="false"
        aria-labelledby="tour-step-title"
        aria-describedby="tour-step-body"
        className={
          mobile
            ? `fixed inset-x-0 z-[9999] bg-white shadow-2xl outline-none max-h-[60vh] overflow-y-auto ${sheetTop ? 'top-0 rounded-b-2xl' : 'bottom-0 rounded-t-2xl'}`
            : 'fixed left-0 top-0 z-[9999] bg-white rounded-2xl shadow-2xl outline-none border border-gray-100'
        }
        style={mobile ? { paddingBottom: sheetTop ? undefined : 'env(safe-area-inset-bottom)' } : { width: Math.min(CARD_W, vp.w - MARGIN * 2) }}
        initial={reduced ? false : mobile ? { y: sheetTop ? -40 : 40, opacity: 0 } : { opacity: 0, scale: 0.96, x: pos!.left, y: pos!.top }}
        animate={mobile ? { x: 0, y: 0, opacity: 1, scale: 1 } : { opacity: 1, scale: 1, x: pos!.left, y: pos!.top }}
        transition={spring}
      >
        {/* progress */}
        <div className={`h-1 bg-gray-100 overflow-hidden ${mobile ? (sheetTop ? '' : 'rounded-t-2xl') : 'rounded-t-2xl'}`}>
          <motion.div className="h-full" style={{ background: GOLD }} initial={false} animate={{ width: `${((idx + 1) / total) * 100}%` }} transition={{ duration: reduced ? 0 : 0.35 }} />
        </div>
        <div className="p-4">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wide truncate" style={{ color: GOLD_TEXT }}>
              {Icon && <Icon size={11} />} <span className="truncate">{tutorial.title}</span>
            </span>
            <span className="ml-auto shrink-0 text-[11px] font-semibold text-gray-400" aria-live="polite">Step {idx + 1} of {total}</span>
            <button type="button" onClick={endTour} className="shrink-0 -mr-1 h-7 w-7 rounded-lg flex items-center justify-center text-gray-400 hover:bg-gray-100 hover:text-gray-600" aria-label="Close tour (Esc)">
              <X size={15} />
            </button>
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={stepKey}
              initial={reduced ? false : { opacity: 0, x: 8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduced ? undefined : { opacity: 0, x: -8 }}
              transition={{ duration: 0.18 }}
            >
              <h2 id="tour-step-title" className="mt-2 text-[15px] font-bold text-[#102638] leading-snug">{step.title}</h2>
              <p id="tour-step-body" className="mt-1 text-[13px] text-gray-600 leading-relaxed"><RichText text={step.body} /></p>
              {step.tip && (
                <div className="mt-2.5 flex gap-2 rounded-xl px-2.5 py-2 text-[12px] leading-snug" style={{ background: '#F7F5F0', color: '#6f5a37' }}>
                  <Lightbulb size={13} className="shrink-0 mt-0.5" /> <span><RichText text={step.tip} /></span>
                </div>
              )}
              {status === 'searching' && step.target && (
                <div className="mt-2.5 flex items-center gap-2 text-[12px] text-gray-500">
                  <Loader2 size={13} className="animate-spin" /> {step.route && cleanPath(step.route) !== cleanPath(pathname) ? 'Opening the page…' : 'Finding it on the page…'}
                </div>
              )}
              {status === 'missing' && (
                <div className="mt-2.5 flex gap-2 rounded-xl px-2.5 py-2 text-[12px] leading-snug border border-gray-200 text-gray-600">
                  <Info size={13} className="shrink-0 mt-0.5 text-gray-400" />
                  <span>This part isn&apos;t on screen right now — it may appear after you open a record, a tab or a dialog. Follow the instruction above; it will be highlighted as soon as it appears.</span>
                </div>
              )}
            </motion.div>
          </AnimatePresence>

          <div className="mt-3 flex items-center gap-2">
            <button type="button" onClick={askAi} className="inline-flex items-center gap-1.5 text-[12px] font-semibold rounded-lg px-2 py-1.5 -ml-2 hover:bg-[#F7F5F0]" style={{ color: GOLD_TEXT }}>
              <MessageSquareText size={14} /> <span className="hidden min-[380px]:inline">Ask AI about this step</span><span className="min-[380px]:hidden">Ask AI</span>
            </button>
            <div className="ml-auto flex items-center gap-1.5">
              <button type="button" onClick={back} disabled={idx === 0} className="h-9 px-3 rounded-xl border border-gray-200 text-[13px] font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40 inline-flex items-center gap-1" aria-label="Previous step">
                <ArrowLeft size={14} /> Back
              </button>
              <button type="button" onClick={next} className="h-9 px-3.5 rounded-xl text-[13px] font-semibold text-white inline-flex items-center gap-1 shadow-sm hover:opacity-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#C3A16A]" style={{ background: NAVY }}>
                {last ? <>Done <Check size={14} /></> : <>Next <ArrowRight size={14} /></>}
              </button>
            </div>
          </div>
          <div className="mt-2 hidden sm:flex items-center justify-center gap-1" aria-hidden>
            {tutorial.steps.map((_, i) => (
              <span key={i} className="h-1.5 rounded-full transition-all" style={{ width: i === idx ? 14 : 6, background: i <= idx ? GOLD : '#E5E7EB' }} />
            ))}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
