'use client';
/**
 * Animated, illustrated step-by-step walkthrough of a tutorial: a mini mock UI
 * (built from divs) where a cursor performs each step's action, plus a numbered
 * timeline, play/pause and step dots.
 */
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, ChevronLeft, ChevronRight, MousePointer2, Pause, Play, RotateCcw, Lightbulb } from 'lucide-react';
import type { Tutorial, TutorialStep } from '@/lib/tutorials';
import { RichText, firstBold, NAVY, GOLD, IVORY } from './tokens';

const STEP_MS = 4200;

// ─── Mock scene ──────────────────────────────────────────────────────────

type SceneProps = { step: TutorialStep; route: string; animate: boolean; size?: 'sm' | 'md' };

/** Label shown on the mock control: first **bold** phrase, else the step title. */
const labelFor = (s: TutorialStep) => (firstBold(s.body) || s.title).replace(/[*]/g, '').slice(0, 26);

function Cursor({ from, to, animate, delay = 0.25, press = true }: { from: [number, number]; to: [number, number]; animate: boolean; delay?: number; press?: boolean }) {
  return (
    <motion.div
      className="absolute z-20 pointer-events-none"
      initial={animate ? { left: `${from[0]}%`, top: `${from[1]}%`, opacity: 0 } : false}
      animate={{ left: `${to[0]}%`, top: `${to[1]}%`, opacity: 1, scale: animate && press ? [1, 1, 0.82, 1] : 1 }}
      transition={animate ? { duration: 1.1, delay, ease: [0.22, 1, 0.36, 1], scale: { duration: 1.5, delay, times: [0, 0.7, 0.82, 1] } } : { duration: 0 }}
      style={{ left: `${to[0]}%`, top: `${to[1]}%` }}
      aria-hidden
    >
      <MousePointer2 size={16} className="drop-shadow-md" style={{ color: NAVY, fill: 'white' }} strokeWidth={2.2} />
    </motion.div>
  );
}

function Ring({ animate, delay = 1.2, className = '' }: { animate: boolean; delay?: number; className?: string }) {
  return (
    <motion.span
      aria-hidden
      className={`absolute -inset-1 rounded-[9px] pointer-events-none ${className}`}
      style={{ boxShadow: `0 0 0 2px ${GOLD}` }}
      initial={animate ? { opacity: 0, scale: 1.15 } : false}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay: animate ? delay : 0, duration: animate ? 0.35 : 0 }}
    />
  );
}

function ClickStage({ step, animate }: { step: TutorialStep; animate: boolean }) {
  return (
    <div className="relative h-full flex flex-col">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="h-2 w-16 rounded-full bg-gray-200" />
        <div className="flex items-center gap-1.5">
          <div className="h-5 w-10 rounded-md border border-gray-200 bg-white" />
          <motion.div
            className="relative h-5 px-2 rounded-md text-[8.5px] font-semibold text-white flex items-center whitespace-nowrap max-w-[120px] overflow-hidden"
            style={{ background: NAVY }}
            initial={false}
            animate={animate ? { scale: [1, 1, 0.92, 1] } : { scale: 1 }}
            transition={{ duration: 1.5, delay: 0.25, times: [0, 0.7, 0.8, 1] }}
          >
            <span className="truncate">{labelFor(step)}</span>
            <Ring animate={animate} delay={1.25} />
          </motion.div>
        </div>
      </div>
      <div className="space-y-1.5 flex-1">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-4 rounded-md bg-gray-50 border border-gray-100 flex items-center gap-1.5 px-1.5">
            <div className="h-1.5 w-1.5 rounded-full bg-gray-300" />
            <div className="h-1.5 rounded-full bg-gray-200" style={{ width: `${40 + ((i * 17) % 35)}%` }} />
          </div>
        ))}
      </div>
      {animate && (
        <motion.span
          aria-hidden
          className="absolute rounded-full pointer-events-none"
          style={{ right: '9%', top: '4%', width: 22, height: 22, border: `2px solid ${GOLD}` }}
          initial={{ opacity: 0, scale: 0.3 }}
          animate={{ opacity: [0, 0.9, 0], scale: [0.3, 1.6, 2] }}
          transition={{ delay: 1.3, duration: 0.7 }}
        />
      )}
      <Cursor from={[30, 85]} to={[84, 6]} animate={animate} />
    </div>
  );
}

function TypeStage({ step, animate }: { step: TutorialStep; animate: boolean }) {
  const text = labelFor(step);
  return (
    <div className="relative h-full flex flex-col gap-2">
      {[0, 1].map((i) => (
        <div key={i} className="space-y-1">
          <div className="h-1.5 w-14 rounded-full bg-gray-300" />
          <div className="relative h-6 rounded-md border bg-white flex items-center px-1.5 overflow-hidden" style={{ borderColor: i === 0 ? GOLD : '#E5E7EB' }}>
            {i === 0 ? (
              <>
                <motion.span
                  className="block overflow-hidden whitespace-nowrap text-[9px] font-medium text-gray-700"
                  initial={animate ? { width: 0 } : false}
                  animate={{ width: 'auto' }}
                  transition={{ delay: animate ? 1.1 : 0, duration: animate ? 1.4 : 0, ease: 'linear' }}
                >
                  {text}
                </motion.span>
                <motion.span
                  className="inline-block w-px h-3 ml-px"
                  style={{ background: NAVY }}
                  animate={animate ? { opacity: [1, 0, 1] } : { opacity: 1 }}
                  transition={{ repeat: animate ? Infinity : 0, duration: 0.9 }}
                />
                <Ring animate={animate} delay={0.9} />
              </>
            ) : (
              <div className="h-1.5 w-1/3 rounded-full bg-gray-200" />
            )}
          </div>
        </div>
      ))}
      <div className="mt-auto flex justify-end">
        <div className="h-5 w-14 rounded-md" style={{ background: NAVY }} />
      </div>
      <Cursor from={[80, 90]} to={[50, 22]} animate={animate} />
    </div>
  );
}

function SelectStage({ step, animate }: { step: TutorialStep; animate: boolean }) {
  return (
    <div className="relative h-full">
      <div className="h-1.5 w-14 rounded-full bg-gray-300 mb-1" />
      <div className="relative h-6 w-[70%] rounded-md border bg-white flex items-center justify-between px-1.5" style={{ borderColor: GOLD }}>
        <span className="text-[9px] font-medium text-gray-700 truncate">{labelFor(step)}</span>
        <ChevronRight size={10} className="rotate-90 text-gray-400" />
        <Ring animate={animate} delay={0.9} />
      </div>
      <motion.div
        className="absolute left-0 w-[70%] mt-1 rounded-md border border-gray-200 bg-white shadow-lg overflow-hidden z-10"
        initial={animate ? { opacity: 0, y: -4 } : false}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: animate ? 1.1 : 0, duration: animate ? 0.25 : 0 }}
      >
        {[0, 1, 2].map((i) => (
          <motion.div
            key={i}
            className="h-5 flex items-center px-1.5"
            initial={false}
            animate={{ backgroundColor: i === 1 ? 'rgba(195,161,106,0.18)' : 'rgba(255,255,255,0)' }}
            transition={{ delay: animate ? 1.6 : 0 }}
          >
            <div className="h-1.5 rounded-full bg-gray-300" style={{ width: `${35 + i * 15}%` }} />
            {i === 1 && <Check size={9} className="ml-auto" style={{ color: GOLD }} />}
          </motion.div>
        ))}
      </motion.div>
      <Cursor from={[85, 85]} to={[40, 48]} animate={animate} delay={0.6} />
    </div>
  );
}

function DragStage({ animate }: { animate: boolean }) {
  return (
    <div className="relative h-full grid grid-cols-3 gap-1.5">
      {[0, 1, 2].map((c) => (
        <div key={c} className="rounded-md bg-gray-50 border border-gray-100 p-1 space-y-1" style={c === 1 ? { boxShadow: `inset 0 0 0 1.5px ${GOLD}55` } : undefined}>
          <div className="h-1.5 w-8 rounded-full bg-gray-300" />
          {Array.from({ length: c === 2 ? 1 : 2 }).map((_, i) => (
            <div key={i} className="h-5 rounded bg-white border border-gray-200" />
          ))}
        </div>
      ))}
      <motion.div
        className="absolute h-5 rounded bg-white border shadow-md z-10"
        style={{ width: '30%', borderColor: GOLD }}
        initial={animate ? { left: '1.5%', top: '58%', rotate: 0 } : false}
        animate={{ left: '35%', top: '58%', rotate: animate ? [0, -3, 0] : 0 }}
        transition={{ delay: animate ? 0.9 : 0, duration: animate ? 1.2 : 0, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="h-1.5 w-2/3 rounded-full m-1.5" style={{ background: GOLD }} />
      </motion.div>
      <motion.div
        className="absolute z-20 pointer-events-none"
        initial={animate ? { left: '60%', top: '95%' } : false}
        animate={animate ? { left: ['60%', '18%', '50%'], top: ['95%', '65%', '65%'] } : { left: '50%', top: '65%' }}
        transition={{ duration: 2.1, times: [0, 0.4, 1], ease: 'easeInOut' }}
        aria-hidden
      >
        <MousePointer2 size={16} style={{ color: NAVY, fill: 'white' }} strokeWidth={2.2} />
      </motion.div>
    </div>
  );
}

function ReviewStage({ animate }: { animate: boolean }) {
  return (
    <div className="relative h-full flex flex-col gap-1.5">
      <div className="grid grid-cols-3 gap-1.5">
        {[0, 1, 2].map((i) => (
          <div key={i} className="relative rounded-md border border-gray-100 bg-white p-1.5">
            <div className="h-1 w-6 rounded-full bg-gray-200 mb-1" />
            <div className="h-2 w-9 rounded-full" style={{ background: i === 0 ? NAVY : '#D1D5DB' }} />
            {animate && (
              <motion.span
                aria-hidden
                className="absolute -inset-0.5 rounded-[7px]"
                style={{ boxShadow: `0 0 0 2px ${GOLD}` }}
                initial={{ opacity: 0 }}
                animate={{ opacity: [0, 1, 0] }}
                transition={{ delay: 0.4 + i * 0.6, duration: 0.8 }}
              />
            )}
          </div>
        ))}
      </div>
      <div className="flex-1 rounded-md border border-gray-100 bg-white p-1.5 flex items-end gap-1">
        {[45, 70, 55, 85, 62, 95, 78].map((h, i) => (
          <motion.div
            key={i}
            className="flex-1 rounded-t-sm"
            style={{ background: i === 5 ? GOLD : `${NAVY}cc` }}
            initial={animate ? { height: '8%' } : false}
            animate={{ height: `${h}%` }}
            transition={{ delay: animate ? 0.3 + i * 0.07 : 0, duration: animate ? 0.5 : 0 }}
          />
        ))}
      </div>
    </div>
  );
}

export function MockScene({ step, route, animate, size = 'md' }: SceneProps) {
  const action = step.action ?? (step.target ? 'click' : 'review');
  const sm = size === 'sm';
  return (
    <div className={`relative w-full overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm ${sm ? 'aspect-[16/8.5]' : 'aspect-[16/9]'}`} aria-hidden>
      {/* window chrome */}
      <div className="flex items-center gap-1 px-2 h-[11%] border-b border-gray-100" style={{ background: IVORY }}>
        <span className="h-1.5 w-1.5 rounded-full bg-gray-300" />
        <span className="h-1.5 w-1.5 rounded-full bg-gray-300" />
        <span className="h-1.5 w-1.5 rounded-full bg-gray-300" />
        {!sm && <span className="ml-2 px-1.5 rounded-full bg-white border border-gray-200 text-[7.5px] text-gray-400 truncate max-w-[60%]">{(step.route || route).replace('/admin', '') || '/'}</span>}
      </div>
      <div className="flex h-[89%]">
        <div className="w-[14%] h-full p-1 space-y-1" style={{ background: NAVY }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-1.5 rounded-full" style={{ background: i === 1 ? GOLD : 'rgba(255,255,255,0.22)', width: i === 1 ? '90%' : '70%' }} />
          ))}
        </div>
        <div className="flex-1 p-2 min-w-0">
          {action === 'type' ? <TypeStage step={step} animate={animate} />
            : action === 'select' ? <SelectStage step={step} animate={animate} />
            : action === 'drag' ? <DragStage animate={animate} />
            : action === 'review' ? <ReviewStage animate={animate} />
            : <ClickStage step={step} animate={animate} />}
        </div>
      </div>
    </div>
  );
}

// ─── Walkthrough player ──────────────────────────────────────────────────

export function Walkthrough({ tutorial, autoPlay = true, compact = false }: { tutorial: Tutorial; autoPlay?: boolean; compact?: boolean }) {
  const reduced = useReducedMotion();
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(autoPlay && !reduced);
  const [cycle, setCycle] = useState(0); // restarts the scene animation
  const total = tutorial.steps.length;
  const step = tutorial.steps[idx];
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => { setIdx(0); setPlaying(autoPlay && !reduced); }, [tutorial.id, autoPlay, reduced]);

  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => {
      if (idx < total - 1) setIdx(idx + 1);
      else setPlaying(false);
    }, STEP_MS);
    return () => clearTimeout(t);
  }, [playing, idx, total]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-step="${idx}"]`);
    el?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  }, [idx, reduced]);

  const go = (n: number) => { setIdx(Math.max(0, Math.min(total - 1, n))); setPlaying(false); setCycle((c) => c + 1); };
  const togglePlay = () => {
    if (!playing && idx === total - 1) setIdx(0);
    setPlaying((p) => !p);
    setCycle((c) => c + 1);
  };

  return (
    <div className="space-y-3">
      <div className="relative max-w-[560px] mx-auto">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${idx}-${cycle}`}
            initial={reduced ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.22 }}
          >
            <MockScene step={step} route={tutorial.route} animate={!reduced} />
          </motion.div>
        </AnimatePresence>
        <div className="absolute left-2 bottom-2 px-2 py-0.5 rounded-full text-[10px] font-semibold text-white" style={{ background: `${NAVY}e6` }}>
          Step {idx + 1} of {total}
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center gap-2">
        <button type="button" onClick={togglePlay} className="h-8 w-8 shrink-0 rounded-full flex items-center justify-center text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2" style={{ background: NAVY }} aria-label={playing ? 'Pause walkthrough' : idx === total - 1 ? 'Replay walkthrough' : 'Play walkthrough'}>
          {playing ? <Pause size={14} /> : idx === total - 1 ? <RotateCcw size={14} /> : <Play size={14} className="ml-0.5" />}
        </button>
        <div className="flex-1 flex items-center gap-1.5 min-w-0" role="tablist" aria-label="Walkthrough steps">
          {tutorial.steps.map((s, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === idx}
              aria-label={`Step ${i + 1}: ${s.title}`}
              onClick={() => go(i)}
              className="relative h-1.5 flex-1 rounded-full overflow-hidden bg-gray-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1"
              style={{ ['--tw-ring-color' as any]: GOLD }}
            >
              {i < idx && <span className="absolute inset-0" style={{ background: GOLD }} />}
              {i === idx && (
                <motion.span
                  key={`${idx}-${cycle}-${playing}`}
                  className="absolute inset-y-0 left-0"
                  style={{ background: GOLD }}
                  initial={{ width: playing ? '0%' : '100%' }}
                  animate={{ width: '100%' }}
                  transition={{ duration: playing ? STEP_MS / 1000 : 0, ease: 'linear' }}
                />
              )}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => go(idx - 1)} disabled={idx === 0} className="h-8 w-8 shrink-0 rounded-full border border-gray-200 flex items-center justify-center text-gray-600 disabled:opacity-40 hover:bg-gray-50" aria-label="Previous step"><ChevronLeft size={15} /></button>
        <button type="button" onClick={() => go(idx + 1)} disabled={idx === total - 1} className="h-8 w-8 shrink-0 rounded-full border border-gray-200 flex items-center justify-center text-gray-600 disabled:opacity-40 hover:bg-gray-50" aria-label="Next step"><ChevronRight size={15} /></button>
      </div>

      {/* Timeline */}
      <ol ref={listRef} className={`relative space-y-1 ${compact ? '' : ''}`} aria-label="Steps">
        {tutorial.steps.map((s, i) => {
          const active = i === idx;
          const done = i < idx;
          return (
            <li key={i} data-step={i} className="relative">
              {i < total - 1 && <span aria-hidden className="absolute left-[15px] top-8 bottom-[-6px] w-px" style={{ background: done ? GOLD : '#E5E7EB' }} />}
              <button
                type="button"
                onClick={() => go(i)}
                aria-current={active ? 'step' : undefined}
                className={`w-full text-left flex gap-3 rounded-xl p-1.5 pr-2 transition-colors ${active ? 'bg-[#F7F5F0]' : 'hover:bg-gray-50'}`}
              >
                <motion.span
                  className="relative z-[1] h-[30px] w-[30px] shrink-0 rounded-full flex items-center justify-center text-[12px] font-bold border-2"
                  initial={false}
                  animate={{
                    backgroundColor: active ? NAVY : done ? GOLD : '#FFFFFF',
                    borderColor: active ? NAVY : done ? GOLD : '#E5E7EB',
                    color: active || done ? '#FFFFFF' : '#6B7280',
                    scale: active && !reduced ? 1.06 : 1,
                  }}
                  transition={{ duration: reduced ? 0 : 0.25 }}
                >
                  {done ? <Check size={14} strokeWidth={3} /> : i + 1}
                </motion.span>
                <span className="min-w-0 flex-1 pt-1">
                  <span className={`block text-[13px] font-semibold leading-snug ${active ? 'text-[#102638]' : 'text-gray-700'}`}>{s.title}</span>
                  <AnimatePresence initial={false}>
                    {active && (
                      <motion.span
                        className="block overflow-hidden"
                        initial={reduced ? false : { height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={reduced ? undefined : { height: 0, opacity: 0 }}
                        transition={{ duration: 0.22 }}
                      >
                        <span className="block text-[12.5px] text-gray-600 leading-relaxed mt-0.5"><RichText text={s.body} /></span>
                        {s.tip && (
                          <span className="mt-1.5 flex gap-1.5 text-[11.5px] text-[#7a6440] leading-snug">
                            <Lightbulb size={12} className="shrink-0 mt-0.5" /> <RichText text={s.tip} />
                          </span>
                        )}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
