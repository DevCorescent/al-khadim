/**
 * Placeholder shaped like the Website Builder (toolbar · navigator · editor panel · preview).
 * Server-safe (no hooks) so the /admin/site-editor loading.tsx can use it too.
 */
import { Skeleton, Spinner } from '@/components/ui/Loaders';

export default function BuilderSkeleton() {
  return (
    <div role="status" aria-label="Loading the Website Builder"
      className="h-full min-h-[640px] flex flex-col -mx-3 sm:-mx-5 -mt-3 bg-white border-t border-gray-200 overflow-hidden">
      {/* Toolbar */}
      <div className="flex items-center gap-3 px-4 py-2.5 border-b border-gray-200 shrink-0">
        <div className="min-w-0 space-y-1.5">
          <p className="font-bold text-gray-900 text-[15px] leading-tight">Website Builder</p>
          <p className="text-[11px] text-gray-400 flex items-center gap-1.5"><Spinner size={10} /> Loading…</p>
        </div>
        <Skeleton className="mx-auto hidden md:block h-9 w-44 rounded-lg" />
        <div className="ml-auto md:ml-0 flex items-center gap-2">
          <Skeleton className="w-9 h-9 rounded-lg" />
          <Skeleton className="w-24 h-9 rounded-lg" />
        </div>
      </div>
      <div className="flex-1 flex min-h-0">
        {/* Navigator */}
        <aside className="flex w-full sm:w-60 shrink-0 flex-col border-r border-gray-200 bg-gray-50/70 p-2 space-y-1.5">
          <Skeleton className="h-2.5 w-12 mx-2.5 mt-1.5 mb-1" />
          {Array.from({ length: 4 }, (_, i) => <Skeleton key={`s${i}`} className="h-8 rounded-lg" />)}
          <Skeleton className="h-2.5 w-28 mx-2.5 mt-4 mb-1" />
          {Array.from({ length: 7 }, (_, i) => <Skeleton key={`h${i}`} className="h-9 rounded-lg" style={{ opacity: 1 - i * 0.09 }} />)}
        </aside>
        {/* Editor panel */}
        <div className="hidden sm:block w-[400px] xl:w-[420px] shrink-0 border-r border-gray-200 p-5 space-y-5">
          <div className="flex items-center gap-3"><Skeleton className="w-9 h-9 rounded-xl" /><div className="flex-1 space-y-1.5"><Skeleton className="h-3.5 w-1/2" /><Skeleton className="h-2.5 w-3/4" /></div></div>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="space-y-1.5"><Skeleton className="h-2.5 w-24" /><Skeleton className={i === 2 ? 'h-20 rounded-lg' : 'h-9 rounded-lg'} /></div>
          ))}
        </div>
        {/* Preview */}
        <div className="hidden lg:block flex-1 min-w-0 bg-gray-100 p-5">
          <div className="h-full rounded-xl bg-white border border-gray-200 overflow-hidden">
            <Skeleton className="h-12 rounded-none" />
            <div className="p-8 space-y-4">
              <Skeleton className="h-8 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="h-40 rounded-xl" />
              <div className="grid grid-cols-3 gap-3"><Skeleton className="h-24 rounded-xl" /><Skeleton className="h-24 rounded-xl" /><Skeleton className="h-24 rounded-xl" /></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
