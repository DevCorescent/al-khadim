'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import api from '@/lib/api';
import EmployeeForm from '@/components/admin/hr/EmployeeForm';
import { Avatar, StatusPill, fullName } from '@/components/admin/hr/EmployeeUi';
import { PageSkeleton } from '@/components/ui/Loaders';

export default function EditEmployeePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { data: employee, isLoading, error } = useQuery({
    queryKey: ['employee', id],
    queryFn: () => api.get(`/employees/${id}`).then((r) => r.data),
  });

  if (isLoading) return <div className="px-4 py-5 sm:px-6"><PageSkeleton variant="form" /></div>;
  if (error || !employee) return <div className="p-8 text-sm text-red-600">Failed to load employee.</div>;
  const name = fullName(employee);

  return (
    <div className="min-h-full bg-gray-50">
      <div className="border-b border-gray-100 bg-white px-6 py-4">
        <div className="flex items-center gap-3">
          <Link href={`/admin/employees/${id}`} className="flex h-8 w-8 items-center justify-center rounded-xl border border-gray-200 hover:bg-gray-50">
            <ArrowLeft size={15} className="text-gray-500" />
          </Link>
          <Avatar photo={employee.photo} name={name} size={40} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs text-gray-400">
              <Link href="/admin/employees" className="hover:text-gray-600">Employees</Link>
              <ChevronRight size={11} />
              <Link href={`/admin/employees/${id}`} className="truncate hover:text-gray-600">{name}</Link>
              <ChevronRight size={11} />
              <span className="font-semibold text-gray-600">Edit</span>
            </div>
            <div className="flex items-center gap-2">
              <h1 className="truncate text-xl font-bold text-gray-900">Edit {name}</h1>
              <StatusPill status={employee.status} />
            </div>
          </div>
        </div>
      </div>
      <div className="p-4 sm:p-6">
        <EmployeeForm
          employee={employee}
          onSaved={() => {
            qc.invalidateQueries({ queryKey: ['employee', id] });
            qc.invalidateQueries({ queryKey: ['employees'] });
            router.push(`/admin/employees/${id}`);
          }}
          onCancel={() => router.push(`/admin/employees/${id}`)}
        />
      </div>
    </div>
  );
}
