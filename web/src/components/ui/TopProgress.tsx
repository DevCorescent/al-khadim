'use client';
/**
 * Thin brand progress bar at the very top of the window. It shows while:
 *  - a page navigation is in flight (internal link click → new route rendered);
 *  - a react-query request is loading data for the first time (no cached data yet);
 *  - a mutation (save / delete / send…) is running.
 * Background refetches of data already on screen do not trigger it, so polling
 * screens don't flicker. Programmatic navigations can call `startTopProgress()`.
 */
import { Suspense, useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useIsFetching, useIsMutating } from '@tanstack/react-query';

const START_EVENT = 'top-progress:start';

/** Start the bar manually, e.g. before `router.push(...)`. It completes on the next route change. */
export function startTopProgress() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(START_EVENT));
}

function RouteWatcher({ onChange }: { onChange: () => void }) {
  const pathname = usePathname();
  const search = useSearchParams()?.toString();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    onChange();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, search]);
  return null;
}

export default function TopProgress() {
  const [navigating, setNavigating] = useState(false);
  const [width, setWidth] = useState(0);
  const [visible, setVisible] = useState(false);
  const timers = useRef<number[]>([]);
  const active = useRef(false);

  const loadingQueries = useIsFetching({ predicate: (q) => q.state.status === 'pending' && q.state.data === undefined });
  const mutating = useIsMutating();
  const busy = loadingQueries + mutating > 0;
  const [busyShown, setBusyShown] = useState(false);

  // Only show for work that takes a noticeable moment.
  useEffect(() => {
    if (!busy) { setBusyShown(false); return; }
    const t = window.setTimeout(() => setBusyShown(true), 300);
    return () => window.clearTimeout(t);
  }, [busy]);

  const clear = () => { timers.current.forEach((t) => window.clearTimeout(t)); timers.current = []; };

  const start = () => {
    clear();
    active.current = true;
    setNavigating(true);
    setVisible(true);
    setWidth(8);
    // Trickle towards 90% while waiting.
    const steps = [[120, 25], [400, 45], [900, 62], [1800, 75], [3500, 85], [7000, 90]] as const;
    for (const [ms, w] of steps) timers.current.push(window.setTimeout(() => setWidth(w), ms));
    timers.current.push(window.setTimeout(() => done(), 15000)); // safety
  };

  const done = () => {
    clear();
    active.current = false;
    setNavigating(false);
    setWidth(100);
    timers.current.push(window.setTimeout(() => setVisible(false), 300));
    timers.current.push(window.setTimeout(() => setWidth(0), 650));
  };

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
      let url: URL;
      try { url = new URL(a.href, window.location.href); } catch { return; }
      if (url.origin !== window.location.origin) return;
      if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return; // same page / hash link
      start();
    };
    const onStart = () => start();
    document.addEventListener('click', onClick);
    window.addEventListener(START_EVENT, onStart);
    window.addEventListener('popstate', onStart);
    return () => {
      document.removeEventListener('click', onClick);
      window.removeEventListener(START_EVENT, onStart);
      window.removeEventListener('popstate', onStart);
      clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const indeterminate = !navigating && busyShown;
  const show = (visible && width > 0) || indeterminate;

  return (
    <>
      <Suspense fallback={null}><RouteWatcher onChange={() => { if (active.current) done(); }} /></Suspense>
      <div aria-hidden className={`top-progress ${indeterminate ? 'indeterminate' : ''}`}
        style={{ width: `${indeterminate ? 35 : width}%`, opacity: show ? 1 : 0 }} />
    </>
  );
}
