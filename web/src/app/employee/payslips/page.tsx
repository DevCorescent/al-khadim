'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Receipt } from 'lucide-react';
import { employeeApi } from '@/lib/employeeAuth';
import { Card, Empty, MONTHS, PageHeader, RowsSkeleton, StatusPill, fmtDate, money } from '../_components/ui';

export default function PayslipsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['ess-payslips'], queryFn: () => employeeApi().get('/api/employee-portal/payslips').then((r) => r.data) });
  return (
    <div>
      <PageHeader title="Payslips" subtitle="Approved and paid salaries" />
      {isLoading ? <RowsSkeleton rows={5} /> : !data?.length ? (
        <Card><Empty icon={Receipt} title="No payslips yet" hint="Payslips appear here once payroll is approved." /></Card>
      ) : (
        <div className="space-y-2">
          {data.map((p: any) => (
            <Link key={p.id} href={`/employee/payslips/${p.id}`}>
              <Card className="mb-2 flex items-center gap-3 py-4 transition hover:border-[#C3A16A]/50">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#F7F5F0] text-center leading-none text-[#102638]">
                  <span><span className="block text-[10px] font-semibold uppercase text-[#C3A16A]">{MONTHS[p.month - 1].slice(0, 3)}</span><span className="text-[11px] font-bold">{p.year}</span></span>
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[#102638]">{MONTHS[p.month - 1]} {p.year}</p>
                  <p className="text-xs text-[#102638]/50">{p.paymentDate ? `Paid ${fmtDate(p.paymentDate)}` : 'Approved'}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold text-[#102638]">{money(p.netSalary, p.currency)}</p>
                  <StatusPill status={p.status} />
                </div>
                <ChevronRight size={16} className="text-[#102638]/30" />
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
