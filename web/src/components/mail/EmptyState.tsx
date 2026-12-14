'use client';
import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { Button, cx } from './ui';

/** Friendly empty state: soft illustrated badge, title, one line, optional action. */
export default function EmptyState({ icon, title, body, action, tone = 'navy', className }: {
  icon: ReactNode; title: string; body?: string; action?: { label: string; onClick: () => void }; tone?: 'navy' | 'gold'; className?: string;
}) {
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}
      className={cx('flex flex-col items-center justify-center text-center px-8 py-16', className)}>
      <div className="relative mb-5">
        <span aria-hidden className="absolute -inset-4 rounded-full" style={{ background: tone === 'gold' ? 'radial-gradient(circle, rgba(195,161,106,0.22), transparent 70%)' : 'radial-gradient(circle, rgba(16,38,56,0.10), transparent 70%)' }} />
        <span aria-hidden className="absolute -right-2 -top-1 w-2 h-2 rounded-full bg-[#C3A16A]/60" />
        <span aria-hidden className="absolute -left-3 bottom-1 w-1.5 h-1.5 rounded-full bg-[#102638]/20" />
        <div className={cx('relative w-16 h-16 rounded-2xl flex items-center justify-center shadow-[0_12px_30px_-14px_rgba(16,38,56,0.45)] ring-1',
          tone === 'gold' ? 'bg-gradient-to-br from-[#FBF6EC] to-[#F1E6D0] text-[#8A6A3B] ring-[#C3A16A]/25' : 'bg-gradient-to-br from-white to-[#F1F4F7] text-[#102638] ring-[#102638]/10')}>
          {icon}
        </div>
      </div>
      <h2 className="text-[15px] font-bold text-[#102638]">{title}</h2>
      {body && <p className="text-[13px] text-slate-500 mt-1.5 max-w-xs leading-relaxed">{body}</p>}
      {action && <Button variant="secondary" size="sm" className="mt-5" onClick={action.onClick}>{action.label}</Button>}
    </motion.div>
  );
}
