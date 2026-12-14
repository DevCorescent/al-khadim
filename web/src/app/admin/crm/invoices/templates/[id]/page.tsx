'use client';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { PageSkeleton } from '@/components/ui/Loaders';
import InvoiceBuilder from '../../_components/InvoiceBuilder';

/** Template studio: edit a saved template with the full builder. */
export default function EditInvoiceTemplatePage() {
  const { id } = useParams<{ id: string }>();
  const { data: templates, isLoading } = useQuery({
    queryKey: ['invoice-templates'],
    queryFn: () => api.get('/invoice-templates').then(r => r.data as any[]),
  });
  if (isLoading) return <div className="p-4 sm:p-6"><PageSkeleton variant="form" /></div>;
  const template = templates?.find(t => t.id === id);
  if (!template) return <p className="p-8 text-red-500">Template not found.</p>;
  return <InvoiceBuilder key={template.id} templateMode={{ template }} />;
}
