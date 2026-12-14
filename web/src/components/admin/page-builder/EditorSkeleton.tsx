/**
 * Full-screen placeholder shaped like the page builder (top bar · left panel · canvas · inspector).
 * Server-safe (no hooks) so /admin/pages/[id]/edit/loading.tsx can use it too.
 */
import { Skeleton, Spinner } from '@/components/ui/Loaders';

export default function EditorSkeleton({ label = 'Loading the page…' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="fixed inset-0 z-[100] flex flex-col bg-white">
      {/* Top bar */}
      <div className="h-14 shrink-0 flex items-center gap-2 px-3 border-b border-gray-200">
        <Skeleton className="w-9 h-9 rounded-lg" />
        <Skeleton className="h-6 w-24 sm:w-40 rounded-lg" />
        <Skeleton className="hidden md:block h-6 w-16 rounded-full" />
        <div className="flex-1 min-w-0 flex justify-center"><Skeleton className="h-9 w-20 sm:w-56 rounded-lg" /></div>
        <span className="hidden md:flex items-center gap-1.5 text-[11.5px] text-gray-500 font-medium px-2"><Spinner size={12} /> Loading…</span>
        <Skeleton className="w-20 sm:w-24 h-9 rounded-lg shrink-0" />
      </div>
      <div className="flex-1 min-h-0 flex">
        {/* Left panel */}
        <aside className="hidden md:flex w-[272px] shrink-0 border-r border-gray-200 flex-col p-1.5 gap-3">
          <Skeleton className="h-8 rounded-lg" />
          <div className="grid grid-cols-2 gap-2 px-1.5">
            {Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="h-[72px] rounded-xl" />)}
          </div>
        </aside>
        {/* Canvas */}
        <div className="flex-1 min-w-0 bg-gray-100 p-4 sm:p-6 overflow-hidden">
          <div className="mx-auto max-w-[1100px] h-full rounded-xl bg-white border border-gray-200 overflow-hidden">
            <Skeleton className="h-14 rounded-none" />
            <div className="p-6 sm:p-10 space-y-5">
              <Skeleton className="h-9 w-3/4 sm:w-1/2" />
              <Skeleton className="h-3 w-2/3 sm:w-1/3" />
              <Skeleton className="h-44 rounded-xl" />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4"><Skeleton className="h-28 rounded-xl" /><Skeleton className="h-28 rounded-xl hidden sm:block" /><Skeleton className="h-28 rounded-xl hidden sm:block" /></div>
            </div>
          </div>
        </div>
        {/* Inspector */}
        <aside className="hidden lg:block w-[320px] shrink-0 border-l border-gray-200 p-4 space-y-4">
          <Skeleton className="h-9 rounded-lg" />
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="space-y-1.5"><Skeleton className="h-2.5 w-24" /><Skeleton className="h-9 rounded-lg" /></div>
          ))}
        </aside>
      </div>
    </div>
  );
}
