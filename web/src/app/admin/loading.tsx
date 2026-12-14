'use client';
import { usePathname } from 'next/navigation';
import { PageSkeleton } from '@/components/ui/Loaders';

/** Shown inside the admin shell (sidebar + header stay) while a page loads. Deeper segments add their own. */
export default function Loading() {
  const p = usePathname() || '';
  const variant = p === '/admin' ? 'dashboard' : /\/(new|edit)(\/|$)/.test(p) ? 'form' : 'list';
  return <PageSkeleton variant={variant} />;
}
