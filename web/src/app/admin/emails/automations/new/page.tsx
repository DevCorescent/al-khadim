'use client';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import AutomationEditor from '@/components/admin/email/AutomationEditor';
import { PageSkeleton } from '@/components/ui/Loaders';

function NewAutomation() {
  const params = useSearchParams();
  return <AutomationEditor initialTrigger={params.get('trigger') || undefined} />;
}

export default function NewAutomationPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="form" />}>
      <NewAutomation />
    </Suspense>
  );
}
