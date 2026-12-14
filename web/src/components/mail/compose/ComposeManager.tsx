'use client';
import { AnimatePresence } from 'framer-motion';
import { useMail } from '@/lib/mail/store';
import type { Layout } from '../hooks';
import ComposeWindow from './ComposeWindow';

/** Docks compose windows bottom-right (newest on the right); on phones the open one is full screen. */
export default function ComposeManager({ layout }: { layout: Layout }) {
  const composes = useMail((s) => s.composes);
  if (!composes.length) return null;
  const expanded = composes.filter((c) => !c.minimized || layout === 'mobile');
  if (layout === 'mobile') {
    const top = composes[composes.length - 1];
    return <ComposeWindow key={top.key} draft={top} layout={layout} stackIndex={0} />;
  }
  return (
    <div className="fixed bottom-0 right-4 z-[80] flex items-end gap-3 pointer-events-none max-w-[calc(100vw-32px)]">
      <AnimatePresence initial={false}>
        {composes.map((c, i) => <ComposeWindow key={c.key} draft={c} layout={layout} stackIndex={i + (expanded.includes(c) ? 10 : 0)} />)}
      </AnimatePresence>
    </div>
  );
}
