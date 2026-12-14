'use client';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { PageSkeleton } from '@/components/ui/Loaders';
import ExpenseForm from '../../_components/ExpenseForm';

export default function EditExpensePage() {
  const { id } = useParams<{ id: string }>();

  const { data: expense, isLoading } = useQuery({
    queryKey: ['expense', id],
    queryFn: () => api.get(`/expenses/${id}`).then(r => r.data),
    enabled: !!id,
  });

  if (isLoading) {
    return <div className="p-5"><PageSkeleton variant="form" /></div>;
  }

  return <ExpenseForm existing={expense} />;
}
