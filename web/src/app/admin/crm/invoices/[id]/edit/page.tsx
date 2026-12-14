'use client';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { PageSkeleton } from '@/components/ui/Loaders';
import InvoiceBuilder from '../../_components/InvoiceBuilder';

export default function EditInvoicePage() {
  const { id } = useParams<{ id: string }>();
  const { data, isLoading } = useQuery({
    queryKey: ['invoice', id],
    queryFn: () => api.get(`/invoices/${id}`).then(r => r.data),
  });

  if (isLoading) return <div className="p-4 sm:p-6"><PageSkeleton variant="form" /></div>;
  if (!data) return <p className="p-8 text-red-500">Document not found.</p>;
  return <InvoiceBuilder existing={data} />;
}
