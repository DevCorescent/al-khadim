'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import EmployeeForm from '@/components/admin/hr/EmployeeForm';

export default function NewEmployeePage() {
  const router = useRouter();
  return (
    <div className="min-h-full bg-gray-50">
      <div className="border-b border-gray-100 bg-white px-6 py-4">
        <div className="flex items-center gap-3">
          <Link href="/admin/employees" className="flex h-8 w-8 items-center justify-center rounded-xl border border-gray-200 hover:bg-gray-50">
            <ArrowLeft size={15} className="text-gray-500" />
          </Link>
          <div>
            <div className="flex items-center gap-1.5 text-xs text-gray-400">
              <Link href="/admin/employees" className="hover:text-gray-600">Employees</Link>
              <ChevronRight size={11} />
              <span className="font-semibold text-gray-600">New</span>
            </div>
            <h1 className="text-xl font-bold text-gray-900">Add employee</h1>
          </div>
        </div>
      </div>
      <div className="p-4 sm:p-6">
        <EmployeeForm onSaved={(e) => router.push(`/admin/employees/${e.id}`)} onCancel={() => router.push('/admin/employees')} />
      </div>
    </div>
  );
}
