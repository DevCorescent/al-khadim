import { PageSkeleton } from '@/components/ui/Loaders';

/** Shown inside the portal layout while a page loads (the layout's main area has no padding). */
export default function Loading() {
  return (
    <div className="p-4 sm:p-6 w-full">
      <PageSkeleton variant="list" />
    </div>
  );
}
