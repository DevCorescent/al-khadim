import { PageSkeleton } from '@/components/ui/Loaders';

/** Shown inside the layout while a page in this area loads. */
export default function Loading() {
  return <PageSkeleton variant="list" />;
}
