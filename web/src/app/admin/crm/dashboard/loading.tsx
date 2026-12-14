import { PageSkeleton } from '@/components/ui/Loaders';

export default function Loading() {
  return <div className="p-4 sm:p-6"><PageSkeleton variant="dashboard" /></div>;
}
