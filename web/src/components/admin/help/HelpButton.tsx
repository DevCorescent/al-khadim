'use client';
/** Header icon button that opens the Help centre. Pulses gently until the user first opens help. */
import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { GraduationCap } from 'lucide-react';
import { useAssistantBus } from '@/lib/assistantBus';

const SEEN_KEY = 'akh-help-seen';

export default function HelpButton({ className = '' }: { className?: string }) {
  const setHelpOpen = useAssistantBus((s) => s.setHelpOpen);
  const helpOpen = useAssistantBus((s) => s.helpOpen);
  const reduced = useReducedMotion();
  const [pulse, setPulse] = useState(false);

  useEffect(() => {
    try { setPulse(!localStorage.getItem(SEEN_KEY)); } catch { /* storage unavailable */ }
  }, []);
  useEffect(() => {
    if (helpOpen && pulse) {
      setPulse(false);
      try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ }
    }
  }, [helpOpen, pulse]);

  return (
    <button
      type="button"
      data-tour="help-button"
      onClick={() => setHelpOpen(true)}
      aria-label="Help & tutorials"
      title="Help & tutorials"
      aria-haspopup="dialog"
      aria-expanded={helpOpen}
      className={`relative h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-xl text-[#102638] hover:bg-[#F7F5F0] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C3A16A] ${className}`}
    >
      <GraduationCap size={18} />
      {pulse && (
        <span className="absolute top-1.5 right-1.5 h-2 w-2" aria-hidden>
          {!reduced && (
            <motion.span
              className="absolute inset-0 rounded-full"
              style={{ background: '#C3A16A' }}
              animate={{ scale: [1, 2.4], opacity: [0.7, 0] }}
              transition={{ duration: 1.6, repeat: Infinity, ease: 'easeOut' }}
            />
          )}
          <span className="absolute inset-0 rounded-full" style={{ background: '#C3A16A' }} />
        </span>
      )}
    </button>
  );
}
