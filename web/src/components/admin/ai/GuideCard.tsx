'use client';
/**
 * Step-by-step guide returned by the assistant's getTutorial tool: a numbered
 * checklist the user can tick off, "Show me on the page" (starts the guided tour
 * via the assistant bus) and "Go to page".
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowUpRight, BookOpen, Check, Clock, Lightbulb, MousePointerClick } from 'lucide-react';
import { useAssistantBus } from '@/lib/assistantBus';
import ChatMarkdown from '@/components/ChatMarkdown';
import type { GuideBlock } from './types';

export default function GuideCard({ guide, onStepDone }: { guide: GuideBlock; onStepDone?: (stepIndex: number) => void }) {
  const router = useRouter();
  const [done, setDone] = useState<Set<number>>(new Set());
  const [open, setOpen] = useState<number>(0);

  function toggle(i: number) {
    setDone((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else { next.add(i); onStepDone?.(i); setOpen(i + 1 < guide.steps.length ? i + 1 : i); }
      return next;
    });
  }

  function showMe(step = 0) {
    const bus = useAssistantBus.getState();
    bus.closeAssistant();
    bus.startTour(guide.tutorialId, step);
  }

  const progress = guide.steps.length ? Math.round((done.size / guide.steps.length) * 100) : 0;

  return (
    <div className="max-w-[95%] rounded-2xl border border-gray-100 bg-white overflow-hidden shadow-[0_6px_20px_-12px_rgba(16,38,56,0.25)]">
      <div className="px-3.5 pt-3 pb-2.5 bg-gradient-to-br from-[#F7F5F0] to-white border-b border-[#EFE9DD]">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-primary-400 flex items-center justify-center shrink-0 ring-2 ring-[#C3A16A]/30">
            <BookOpen size={14} className="text-[#E9DCC3]" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#A88450] font-semibold">{guide.category} · guide</p>
            <p className="text-[13px] font-semibold text-primary-400 leading-snug">{guide.title}</p>
            <p className="flex items-center gap-1 text-[11px] text-gray-500 mt-0.5"><Clock size={10} /> {guide.minutes} min · {guide.steps.length} steps</p>
          </div>
        </div>
        <div className="mt-2.5 h-1 rounded-full bg-[#EFE9DD] overflow-hidden">
          <div className="h-full bg-gradient-to-r from-[#C3A16A] to-[#DCC49A] transition-all duration-500" style={{ width: `${progress}%` }} />
        </div>
      </div>

      <ol className="divide-y divide-gray-50">
        {guide.steps.map((s, i) => {
          const isDone = done.has(i);
          const isOpen = open === i;
          return (
            <li key={i} className={`px-3.5 py-2.5 transition-colors ${isOpen ? 'bg-[#FCFBF8]' : ''}`}>
              <div className="flex items-start gap-2.5">
                <button
                  onClick={() => toggle(i)}
                  className={`mt-0.5 w-5 h-5 rounded-full shrink-0 flex items-center justify-center text-[10px] font-bold transition-all ${
                    isDone ? 'bg-[#C3A16A] text-white' : 'border border-gray-300 text-gray-500 hover:border-[#C3A16A]'
                  }`}
                  aria-label={isDone ? `Mark step ${i + 1} not done` : `Mark step ${i + 1} done`}
                >
                  {isDone ? <Check size={11} /> : i + 1}
                </button>
                <div className="min-w-0 flex-1">
                  <button onClick={() => setOpen(isOpen ? -1 : i)} className={`text-left text-xs font-semibold ${isDone ? 'text-gray-400 line-through' : 'text-gray-800'}`}>
                    {s.title}
                  </button>
                  {isOpen && (
                    <div className="mt-1 space-y-1.5">
                      <div className="text-xs text-gray-600 leading-relaxed"><ChatMarkdown content={s.body} /></div>
                      {s.tip && (
                        <p className="flex items-start gap-1.5 text-[11px] text-[#8A6B3A] bg-[#F7F5F0] rounded-lg px-2 py-1.5">
                          <Lightbulb size={11} className="mt-px shrink-0" /> {s.tip}
                        </p>
                      )}
                      {s.hasTarget && (
                        <button onClick={() => showMe(i)} className="text-[11px] font-semibold text-primary-400 hover:text-[#A88450] flex items-center gap-1">
                          <MousePointerClick size={11} /> Show me this step
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="flex items-center gap-1.5 px-3.5 py-2.5 border-t border-gray-100 bg-gray-50/50">
        <button
          onClick={() => showMe(0)}
          className="h-8 px-3 rounded-xl bg-primary-400 text-white text-xs font-semibold hover:bg-primary-500 flex items-center gap-1.5 shadow-[0_6px_16px_-8px_rgba(195,161,106,0.9)]"
        >
          <MousePointerClick size={12} className="text-[#E9DCC3]" /> Show me on the page
        </button>
        <button
          onClick={() => router.push(guide.route)}
          className="h-8 px-3 rounded-xl border border-gray-200 bg-white text-xs font-medium text-gray-700 hover:border-[#C3A16A] flex items-center gap-1"
        >
          Go to page <ArrowUpRight size={12} />
        </button>
      </div>
    </div>
  );
}
