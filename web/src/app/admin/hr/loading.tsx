import { PageSkeleton } from '@/components/ui/Loaders';

export default function Loading() {
  return <div className="px-4 py-5 sm:px-6"><PageSkeleton variant="dashboard" /></div>;
}
