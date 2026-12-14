'use client';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import InvoiceBuilder from '../_components/InvoiceBuilder';
import { PageSkeleton } from '@/components/ui/Loaders';

function NewInvoiceContent() {
  const params   = useSearchParams();
  const type     = params.get('type') || 'INVOICE';
  // `?clientId=<id>` (e.g. "+ Invoice" on the client detail page) preselects the client.
  const clientId = params.get('clientId') || '';
  // `?template=<id>` starts from a saved template (the Templates page "Use" button).
  const templateId = params.get('template') || '';
  return <InvoiceBuilder defaultType={type} defaultClientId={clientId} templateId={templateId} />;
}

export default function NewInvoicePage() {
  return (
    <Suspense fallback={<div className="p-4 sm:p-6"><PageSkeleton variant="form" /></div>}>
      <NewInvoiceContent />
    </Suspense>
  );
}
