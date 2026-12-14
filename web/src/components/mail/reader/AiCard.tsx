'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, ChevronDown, Sparkles, RefreshCw } from 'lucide-react';
import { mailAi, mailKeys, useAiAvailability } from '@/lib/mail/api';
import type { AiSummary, SmartReply } from '@/lib/mail/types';
import { Skeleton } from '@/components/ui/Loaders';
import { cx } from '../ui';

/** AI summary: collapsed "Summarise" pill until asked (or shown straight away when cached). */
export function AiSummaryCard({ messageId, cached }: { messageId: string; cached?: AiSummary | null }) {
  const available = useAiAvailability((s) => s.available);
  const [requested, setRequested] = useState(!!cached);
  const [open, setOpen] = useState(true);
  const q = useQuery({
    queryKey: mailKeys.summary(messageId),
    queryFn: () => mailAi.summarize(messageId),
    enabled: requested && !cached,
    initialData: cached || undefined,
    staleTime: Infinity,
    retry: false,
  });
  if (!available) return null;
  if (!requested) {
    return (
      <button type="button" onClick={() => setRequested(true)}
        className="inline-flex items-center gap-2 h-8 px-3 rounded-full text-[12.5px] font-semibold text-[#102638] bg-gradient-to-r from-[#FBF6EC] to-white ring-1 ring-[#C3A16A]/35 hover:ring-[#C3A16A]/70 transition">
        <Sparkles size={14} className="text-[#C3A16A]" /> Summarise with AI
      </button>
    );
  }
  const data = q.data;
  return (
    <section aria-label="AI summary" className="rounded-2xl ring-1 ring-[#C3A16A]/30 bg-gradient-to-br from-[#FBF6EC] via-white to-white overflow-hidden">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full flex items-center gap-2 px-4 h-10 text-left">
        <Sparkles size={14} className="text-[#C3A16A]" />
        <span className="text-[12.5px] font-bold text-[#102638]">AI summary</span>
        {q.isFetching && <span className="text-[11.5px] text-slate-400">Reading…</span>}
        <ChevronDown size={14} className={cx('ml-auto text-slate-400 transition-transform', !open && '-rotate-90')} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18 }} className="overflow-hidden">
            <div className="px-4 pb-4 text-[13px] text-slate-700 leading-relaxed">
              {q.isError ? (
                <p className="text-slate-500 flex items-center gap-2">Couldn’t summarise this message.
                  <button className="font-semibold text-[#102638] inline-flex items-center gap-1" onClick={() => q.refetch()}><RefreshCw size={12} /> Retry</button></p>
              ) : !data ? (
                <div className="space-y-2"><Skeleton className="h-3 w-full" /><Skeleton className="h-3 w-4/5" /><Skeleton className="h-3 w-3/5" /></div>
              ) : (
                <div className="grid gap-3 md:grid-cols-[1.4fr_1fr]">
                  <div>
                    <p>{data.summary}</p>
                    {data.keyPoints?.length > 0 && (
                      <ul className="mt-2 space-y-1">
                        {data.keyPoints.map((k, i) => <li key={i} className="flex gap-2"><span className="mt-[8px] w-1 h-1 rounded-full bg-[#C3A16A] shrink-0" />{k}</li>)}
                      </ul>
                    )}
                  </div>
                  {data.actionItems?.length > 0 && (
                    <div className="self-start rounded-xl bg-white/80 ring-1 ring-slate-200/70 p-3">
                      <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400 mb-1.5">Action items</p>
                      <ul className="space-y-1.5">
                        {data.actionItems.map((k, i) => <li key={i} className="flex gap-2 text-[12.5px]"><CheckCircle2 size={14} className="text-[#C3A16A] mt-[2px] shrink-0" />{k}</li>)}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

/** Three one-tap reply suggestions under the last message. */
export function SmartReplies({ messageId, onPick }: { messageId: string; onPick: (r: SmartReply) => void }) {
  const available = useAiAvailability((s) => s.available);
  const q = useQuery({
    queryKey: mailKeys.replies(messageId),
    queryFn: () => mailAi.replies(messageId),
    enabled: available,
    staleTime: Infinity,
    retry: false,
  });
  if (!available || q.isError) return null;
  if (q.isLoading) return <div className="flex gap-2">{[90, 120, 100].map((w, i) => <Skeleton key={i} className="h-8 rounded-full" style={{ width: w }} />)}</div>;
  const replies = q.data?.replies || [];
  if (!replies.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Suggested replies">
      <Sparkles size={14} className="text-[#C3A16A]" aria-hidden />
      {replies.map((r, i) => (
        <motion.button key={i} type="button" onClick={() => onPick(r)} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
          title={r.text}
          className="h-8 px-3.5 rounded-full text-[12.5px] font-semibold text-[#102638] bg-white ring-1 ring-[#102638]/15 hover:ring-[#C3A16A] hover:bg-[#FBF6EC] transition max-w-[220px] truncate">
          {r.label}
        </motion.button>
      ))}
    </div>
  );
}
