'use client';
/** Shared bits for the Help centre, help page and tour player. */
import { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Compass, Sparkles, Building2, Wallet, UserPlus, UserCheck, Mail, Palette, Users, Settings,
  Clock, ListOrdered, PlayCircle, MessageSquareText, CheckCircle2, ChevronRight,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { canViewPath } from '@/lib/permissions';
import { useAssistantBus } from '@/lib/assistantBus';
import { TUTORIALS, getTutorial, type Tutorial, type TutorialCategory } from '@/lib/tutorials';
import { MockScene, Walkthrough } from './Walkthrough';
import { NAVY, GOLD, GOLD_TEXT } from './tokens';
export { NAVY, GOLD, IVORY, GOLD_TEXT, RichText, firstBold, plain } from './tokens';

export const CATEGORY_META: Record<TutorialCategory, { icon: typeof Compass; blurb: string }> = {
  'Getting started': { icon: Compass, blurb: 'Find your way around the console' },
  AI: { icon: Sparkles, blurb: 'Ask questions and get reports' },
  CRM: { icon: Building2, blurb: 'Clients, deals, tasks and enquiries' },
  Finance: { icon: Wallet, blurb: 'Invoices, payments, expenses and reports' },
  Recruitment: { icon: UserPlus, blurb: 'Candidates, jobs, interviews and shares' },
  HR: { icon: UserCheck, blurb: 'Employees, attendance, leave and payroll' },
  Emails: { icon: Mail, blurb: 'Campaigns, templates and automations' },
  Website: { icon: Palette, blurb: 'Homepage and page builders' },
  Team: { icon: Users, blurb: 'Users, roles and permissions' },
  Settings: { icon: Settings, blurb: 'Company, email and AI settings' },
};

/** Tutorials the signed-in user can open (by the tutorial's start route). */
export function useVisibleTutorials(): Tutorial[] {
  const user = useAuth((s) => s.user);
  return useMemo(() => TUTORIALS.filter((t) => canViewPath(user, t.route)), [user]);
}

// ─── Completion (localStorage) ───────────────────────────────────────────

const DONE_KEY = 'akh-help-completed';
const listeners = new Set<() => void>();

function readDone(): string[] {
  try { return JSON.parse(localStorage.getItem(DONE_KEY) || '[]'); } catch { return []; }
}

export function markTutorialDone(id: string) {
  try {
    const cur = readDone();
    if (!cur.includes(id)) localStorage.setItem(DONE_KEY, JSON.stringify([...cur, id]));
    listeners.forEach((l) => l());
  } catch { /* storage unavailable */ }
}

export function useCompleted(): Set<string> {
  const [done, setDone] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    const sync = () => setDone(new Set(readDone()));
    sync();
    listeners.add(sync);
    return () => { listeners.delete(sync); };
  }, []);
  return done;
}

// ─── Card ────────────────────────────────────────────────────────────────

/** Compact tutorial card with an animated step preview that plays on hover/focus. */
export function TutorialCard({ tutorial, onOpen, done, variant = 'row' }: { tutorial: Tutorial; onOpen: (id: string) => void; done?: boolean; variant?: 'row' | 'tile' }) {
  const reduced = useReducedMotion();
  const [hover, setHover] = useState(false);
  const [frame, setFrame] = useState(0);
  const Icon = CATEGORY_META[tutorial.category]?.icon ?? Compass;

  useEffect(() => {
    if (!hover || reduced) { setFrame(0); return; }
    const t = setInterval(() => setFrame((f) => (f + 1) % tutorial.steps.length), 1900);
    return () => clearInterval(t);
  }, [hover, reduced, tutorial.steps.length]);

  const preview = (
    <div className="relative">
      <MockScene key={hover ? frame : 'static'} step={tutorial.steps[frame]} route={tutorial.route} animate={hover && !reduced} size="sm" />
      <div className="absolute bottom-1 left-1/2 -translate-x-1/2 flex gap-0.5">
        {tutorial.steps.map((_, i) => (
          <span key={i} className="h-1 rounded-full transition-all" style={{ width: i === frame ? 10 : 4, background: i === frame ? GOLD : '#D1D5DB' }} />
        ))}
      </div>
    </div>
  );

  return (
    <motion.button
      type="button"
      onClick={() => onOpen(tutorial.id)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      whileHover={reduced ? undefined : { y: -2 }}
      className={`group w-full text-left rounded-2xl border border-gray-100 bg-white hover:border-[#C3A16A]/60 hover:shadow-md transition-[border-color,box-shadow] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C3A16A] ${variant === 'tile' ? 'p-3 flex flex-col gap-3' : 'p-2.5 flex gap-3 items-center'}`}
      aria-label={`${tutorial.title}. ${tutorial.steps.length} steps, about ${tutorial.minutes} minutes${done ? '. Completed' : ''}`}
    >
      <div className={variant === 'tile' ? 'w-full' : 'w-[120px] shrink-0 hidden min-[400px]:block'}>{preview}</div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: GOLD_TEXT }}>
          <Icon size={11} /> {tutorial.category}
          {done && <CheckCircle2 size={12} className="ml-auto text-emerald-600" aria-hidden />}
        </div>
        <div className="mt-0.5 text-[13.5px] font-semibold text-[#102638] leading-snug line-clamp-2">{tutorial.title}</div>
        <div className="mt-0.5 text-[12px] text-gray-500 leading-snug line-clamp-2">{tutorial.summary}</div>
        <div className="mt-1.5 flex items-center gap-3 text-[11px] text-gray-400">
          <span className="inline-flex items-center gap-1"><ListOrdered size={11} /> {tutorial.steps.length} steps</span>
          <span className="inline-flex items-center gap-1"><Clock size={11} /> {tutorial.minutes} min</span>
        </div>
      </div>
    </motion.button>
  );
}

// ─── Detail ──────────────────────────────────────────────────────────────

export function TutorialDetail({ tutorial, onOpen, onStarted, visibleIds }: {
  tutorial: Tutorial;
  onOpen: (id: string) => void;
  /** Called after "Start guided tour" / "Ask AI" (e.g. to close a drawer). */
  onStarted?: () => void;
  visibleIds?: Set<string>;
}) {
  const startTour = useAssistantBus((s) => s.startTour);
  const openAssistant = useAssistantBus((s) => s.openAssistant);
  const setHelpOpen = useAssistantBus((s) => s.setHelpOpen);
  const Icon = CATEGORY_META[tutorial.category]?.icon ?? Compass;
  const related = (tutorial.related ?? []).map((id) => getTutorial(id)).filter((t): t is Tutorial => !!t && (!visibleIds || visibleIds.has(t.id)));

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: GOLD_TEXT }}>
          <Icon size={12} /> {tutorial.category}
        </div>
        <h2 className="mt-1 text-lg sm:text-xl font-bold text-[#102638] leading-tight">{tutorial.title}</h2>
        <p className="mt-1 text-[13px] text-gray-600 leading-relaxed">{tutorial.summary}</p>
        <div className="mt-2 flex items-center gap-3 text-[12px] text-gray-500">
          <span className="inline-flex items-center gap-1"><ListOrdered size={13} /> {tutorial.steps.length} steps</span>
          <span className="inline-flex items-center gap-1"><Clock size={13} /> About {tutorial.minutes} min</span>
        </div>
      </div>

      <div className="flex flex-col min-[420px]:flex-row gap-2">
        <button
          type="button"
          data-tour="help-start-tour"
          onClick={() => { startTour(tutorial.id, 0); setHelpOpen(false); onStarted?.(); }}
          className="flex-1 inline-flex items-center justify-center gap-2 h-10 rounded-xl text-[13px] font-semibold text-white shadow-sm hover:opacity-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#C3A16A]"
          style={{ background: NAVY }}
        >
          <PlayCircle size={16} /> Start guided tour
        </button>
        <button
          type="button"
          onClick={() => { openAssistant({ tutorialId: tutorial.id }); setHelpOpen(false); onStarted?.(); }}
          className="flex-1 inline-flex items-center justify-center gap-2 h-10 rounded-xl text-[13px] font-semibold border hover:bg-[#F7F5F0] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C3A16A]"
          style={{ borderColor: GOLD, color: NAVY }}
        >
          <MessageSquareText size={16} style={{ color: GOLD_TEXT }} /> Ask AI to guide me
        </button>
      </div>

      <Walkthrough tutorial={tutorial} />

      {related.length > 0 && (
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 mb-1.5">Related guides</div>
          <div className="space-y-1">
            {related.map((r) => (
              <button key={r.id} type="button" onClick={() => onOpen(r.id)} className="w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-[#102638] hover:bg-[#F7F5F0]">
                <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ background: GOLD }} />
                <span className="flex-1 truncate">{r.title}</span>
                <ChevronRight size={14} className="text-gray-400" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
