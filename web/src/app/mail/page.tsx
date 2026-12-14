'use client';
import { Suspense } from 'react';
import MailApp from '@/components/mail/MailApp';
import { FullPageLoader } from '@/components/ui/Loaders';

export default function MailPage() {
  return (
    <Suspense fallback={<FullPageLoader label="Opening Mail…" />}>
      <MailApp />
    </Suspense>
  );
}
