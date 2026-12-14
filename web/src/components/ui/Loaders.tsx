/**
 * Shared loading UI. Use these instead of ad-hoc spinners so every screen loads the same way.
 *
 *  - <Spinner />            small brand spinner (buttons, inline)
 *  - <LoadingButton />      button that disables itself and shows a spinner while `loading`
 *  - <InlineLoader />       spinner + label for a section or panel
 *  - <Skeleton />           shimmering placeholder block (size it with className)
 *  - <SkeletonText />       a few lines of text placeholder
 *  - <TableSkeleton />      placeholder rows for tables / lists
 *  - <CardGridSkeleton />   placeholder cards for grids
 *  - <StatSkeleton />       placeholder KPI cards
 *  - <PageSkeleton />       whole-page placeholder (list | detail | dashboard | form)
 *  - <LoadingOverlay />     dims a section and shows a spinner while it refreshes
 *  - <FullPageLoader />     branded full-screen loader (auth checks, portal boot)
 *
 * All of them are server-safe (no hooks), so loading.tsx files can use them too.
 */
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Spinner({ size = 16, className, onDark, label }: { size?: number; className?: string; onDark?: boolean; label?: string }) {
  return (
    <span role="status" aria-label={label || 'Loading'} className={cx('inline-block shrink-0 loader-ring', onDark && 'on-dark', className)}
      style={{ width: size, height: size, borderWidth: Math.max(2, Math.round(size / 9)) }} />
  );
}

export function LoadingButton({ loading, loadingText, children, disabled, className, spinnerOnDark = true, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean; loadingText?: ReactNode; spinnerOnDark?: boolean }) {
  return (
    <button {...rest} disabled={disabled || loading} aria-busy={loading || undefined}
      className={cx('inline-flex items-center justify-center gap-2 disabled:cursor-not-allowed', className)}>
      {loading && <Spinner size={14} onDark={spinnerOnDark} />}
      {loading && loadingText ? loadingText : children}
    </button>
  );
}

export function InlineLoader({ label = 'Loading…', className, size = 18 }: { label?: ReactNode; className?: string; size?: number }) {
  return (
    <div className={cx('flex items-center justify-center gap-2.5 py-10 text-sm text-gray-500', className)}>
      <Spinner size={size} /> <span>{label}</span>
    </div>
  );
}

export function Skeleton({ className, style }: { className?: string; style?: CSSProperties }) {
  return <div aria-hidden className={cx('skeleton', className)} style={style} />;
}

export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cx('space-y-2', className)} aria-hidden>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className="h-3" style={{ width: `${i === lines - 1 ? 60 : 100 - (i % 3) * 8}%` }} />
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 6, cols = 5, className, header = true }: { rows?: number; cols?: number; className?: string; header?: boolean }) {
  return (
    <div role="status" aria-label="Loading" className={cx('rounded-2xl border border-gray-200 bg-white overflow-hidden', className)}>
      {header && (
        <div className="flex gap-4 px-4 py-3 bg-[#F7F5F0]/70 border-b border-gray-100">
          {Array.from({ length: cols }, (_, i) => <Skeleton key={i} className="h-3 flex-1" style={{ maxWidth: i === 0 ? 160 : 110 }} />)}
        </div>
      )}
      <div className="divide-y divide-gray-100">
        {Array.from({ length: rows }, (_, r) => (
          <div key={r} className="flex items-center gap-4 px-4 py-3.5">
            <Skeleton className="w-8 h-8 rounded-full shrink-0" />
            <div className="flex-1 min-w-0 space-y-1.5">
              <Skeleton className="h-3" style={{ width: `${55 + ((r * 13) % 30)}%` }} />
              <Skeleton className="h-2.5 w-1/3" />
            </div>
            {Array.from({ length: Math.max(0, cols - 2) }, (_, c) => (
              <Skeleton key={c} className="h-3 hidden md:block" style={{ width: 70 + ((r + c) * 17) % 50 }} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function CardGridSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <div role="status" aria-label="Loading" className={cx('grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4', className)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-3">
            <Skeleton className="w-10 h-10 rounded-xl" />
            <div className="flex-1 space-y-1.5"><Skeleton className="h-3 w-2/3" /><Skeleton className="h-2.5 w-1/3" /></div>
          </div>
          <SkeletonText lines={2} />
          <Skeleton className="h-8 w-full rounded-lg" />
        </div>
      ))}
    </div>
  );
}

export function StatSkeleton({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div className={cx('grid grid-cols-2 lg:grid-cols-4 gap-3', className)} aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rounded-2xl border border-gray-200 bg-white p-4 flex items-center gap-3">
          <Skeleton className="w-10 h-10 rounded-xl" />
          <div className="flex-1 space-y-2"><Skeleton className="h-5 w-12" /><Skeleton className="h-2.5 w-20" /></div>
        </div>
      ))}
    </div>
  );
}

export function PageSkeleton({ variant = 'list' }: { variant?: 'list' | 'detail' | 'dashboard' | 'form' }) {
  return (
    <div role="status" aria-label="Loading page" className="space-y-5 animate-[fadeUp_0.25s_ease-out]">
      <div className="flex items-end gap-4">
        <div className="flex-1 space-y-2">
          <Skeleton className="h-2.5 w-16" />
          <Skeleton className="h-6 w-56 max-w-[70%]" />
          <Skeleton className="h-3 w-80 max-w-[85%]" />
        </div>
        <Skeleton className="h-10 w-28 rounded-xl hidden sm:block" />
      </div>
      {variant === 'dashboard' && (
        <>
          <StatSkeleton count={5} className="lg:grid-cols-5" />
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Skeleton className="h-72 lg:col-span-2 rounded-2xl" />
            <Skeleton className="h-72 rounded-2xl" />
          </div>
        </>
      )}
      {variant === 'list' && (
        <>
          <StatSkeleton />
          <Skeleton className="h-14 rounded-2xl" />
          <TableSkeleton rows={7} />
        </>
      )}
      {variant === 'detail' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4">
            <div className="flex items-center gap-3"><Skeleton className="w-14 h-14 rounded-2xl" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/2" /></div></div>
            <SkeletonText lines={5} />
          </div>
          <div className="lg:col-span-2 space-y-4">
            <Skeleton className="h-11 rounded-xl" />
            <div className="rounded-2xl border border-gray-200 bg-white p-5"><SkeletonText lines={7} /></div>
          </div>
        </div>
      )}
      {variant === 'form' && (
        <div className="rounded-2xl border border-gray-200 bg-white p-5 grid grid-cols-1 sm:grid-cols-2 gap-5">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="space-y-2"><Skeleton className="h-2.5 w-24" /><Skeleton className="h-10 rounded-xl" /></div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Wrap a section; while `show` it dims the content and shows a spinner on top. */
export function LoadingOverlay({ show, children, label, className }: { show: boolean; children: ReactNode; label?: string; className?: string }) {
  return (
    <div className={cx('relative', className)} aria-busy={show || undefined}>
      <div className={cx('transition-opacity duration-200', show && 'opacity-50 pointer-events-none')}>{children}</div>
      {show && (
        <div className="absolute inset-0 flex items-start justify-center pt-16 z-10">
          <span className="flex items-center gap-2 rounded-full bg-white/95 shadow-md border border-gray-100 px-3.5 py-2 text-xs font-semibold text-gray-600">
            <Spinner size={14} /> {label || 'Updating…'}
          </span>
        </div>
      )}
    </div>
  );
}

export function FullPageLoader({ label }: { label?: string }) {
  return (
    <div role="status" aria-label={label || 'Loading'} className="min-h-[100dvh] w-full flex flex-col items-center justify-center gap-5 bg-[#F7F5F0]">
      <div className="relative w-16 h-16">
        <span className="absolute inset-0 loader-ring" style={{ borderWidth: 2.5 }} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/logo-96.png" alt="" className="brand-loader-logo absolute inset-2 w-12 h-12 rounded-xl" />
      </div>
      {label && <p className="text-sm font-medium text-gray-500">{label}</p>}
    </div>
  );
}
