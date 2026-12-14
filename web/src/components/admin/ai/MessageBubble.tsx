'use client';
import { useState } from 'react';
import { Check, Copy, Info, Loader2, Sparkles } from 'lucide-react';
import { motion } from 'framer-motion';
import ChatMarkdown from '@/components/ChatMarkdown';
import ActionCard from './ActionCard';
import GuideCard from './GuideCard';
import ToolResultTable from './ToolResultTable';
import { UiMessage } from './types';

interface MessageBubbleProps {
  message: UiMessage;
  /** Used to build a reasonable export filename for any tool-result tables. */
  conversationTitle?: string | null;
  /** When set, quick-action chips are shown for this message and clicking one sends it as the next message. */
  onQuickAction?: (question: string) => void;
}

export function AssistantAvatar({ size = 24 }: { size?: number }) {
  return (
    <div
      className="relative rounded-lg bg-primary-400 flex items-center justify-center shrink-0 overflow-hidden ring-1 ring-[#C3A16A]/50"
      style={{ width: size, height: size }}
    >
      <div className="absolute inset-0 bg-gradient-to-br from-[#C3A16A]/40 via-transparent to-transparent" />
      <Sparkles size={Math.round(size * 0.52)} className="relative text-[#E9DCC3]" />
    </div>
  );
}

/** Animated "thinking" indicator: three gold dots with a soft shimmer label. */
export function ThinkingIndicator({ label = 'Thinking' }: { label?: string }) {
  return (
    <div className="inline-flex items-center gap-2 rounded-2xl rounded-tl-sm bg-white border border-[#EFE9DD] px-3.5 py-2.5 shadow-sm">
      <div className="flex items-end gap-1 h-3">
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            className="w-1.5 h-1.5 rounded-full bg-[#C3A16A]"
            animate={{ y: [0, -4, 0], opacity: [0.5, 1, 0.5] }}
            transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15, ease: 'easeInOut' }}
          />
        ))}
      </div>
      <span className="text-xs text-gray-500 bg-gradient-to-r from-gray-400 via-primary-400 to-gray-400 bg-[length:200%_100%] bg-clip-text text-transparent animate-[aiShimmer_2.2s_linear_infinite]">
        {label}…
      </span>
      <style>{'@keyframes aiShimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}'}</style>
    </div>
  );
}

function plainText(message: UiMessage) {
  return (message.blocks || []).filter((b) => b.type === 'text').map((b) => (b as { content: string }).content).join('\n\n').trim();
}

export default function MessageBubble({ message, conversationTitle, onQuickAction }: MessageBubbleProps) {
  const isUser = message.role === 'USER';
  const [copied, setCopied] = useState(false);

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-gradient-to-br from-primary-400 to-[#1B3A52] text-white px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words shadow-[0_6px_16px_-10px_rgba(16,38,56,0.6)]">
          {message.content}
        </div>
      </div>
    );
  }

  const text = plainText(message);
  const running = (message.activity || []).filter((a) => !a.done);
  const streaming = !message.complete && !message.error;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard blocked */ }
  }

  return (
    <div className="group flex items-start gap-2">
      <AssistantAvatar />
      <div className="flex-1 min-w-0 space-y-2">
        {message.blocks?.map((block, i) => {
          if (block.type === 'text') {
            return block.content ? (
              <div key={i} className="max-w-[95%] rounded-2xl rounded-tl-sm bg-white border border-gray-100 px-3.5 py-2.5 text-sm text-gray-800 break-words shadow-[0_1px_2px_rgba(16,38,56,0.04)]">
                <ChatMarkdown content={block.content} />
              </div>
            ) : null;
          }
          const r = block.result;
          if (r.pendingAction) return <ActionCard key={r.pendingAction.id} action={r.pendingAction} enabled={!streaming} />;
          if (r.guide) return <GuideCard key={i} guide={r.guide} />;
          if (r.table?.rows?.length || r.chart?.data?.length) return <ToolResultTable key={i} result={r} conversationTitle={conversationTitle} />;
          return (
            <p key={i} className="max-w-[95%] flex items-start gap-1.5 text-[11px] text-gray-500 px-1">
              <Info size={11} className="mt-0.5 shrink-0 text-[#C3A16A]" /> {r.summary}
            </p>
          );
        })}

        {running.length > 0 && (
          <div className="flex items-center gap-1.5 text-[11px] text-gray-500 px-1 min-w-0" role="status" aria-live="polite">
            <Loader2 size={11} className="animate-spin text-[#C3A16A] shrink-0" />
            <span className="truncate">
              <span className="font-semibold text-primary-400">Using:</span> {Array.from(new Set(running.map((a) => a.label))).join(', ')}…
            </span>
          </div>
        )}

        {message.pending && running.length === 0 && <ThinkingIndicator />}

        {message.error && (
          <div className="max-w-[95%] rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-600">
            {message.error}
          </div>
        )}

        {message.complete && text && (
          <div className="flex items-center gap-2 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            <button onClick={copy} className="text-[11px] text-gray-400 hover:text-primary-400 flex items-center gap-1" aria-label="Copy answer">
              {copied ? <Check size={11} className="text-[#C3A16A]" /> : <Copy size={11} />} {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        )}

        {onQuickAction && message.quickActions && message.quickActions.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {message.quickActions.map((q, i) => (
              <button
                key={i}
                onClick={() => onQuickAction(q)}
                className="text-xs font-medium px-3 py-1.5 rounded-full border border-gray-200 bg-white text-gray-600 hover:border-[#C3A16A] hover:text-primary-400 hover:shadow-[0_0_0_3px_rgba(195,161,106,0.12)] transition-all"
              >
                {q}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
