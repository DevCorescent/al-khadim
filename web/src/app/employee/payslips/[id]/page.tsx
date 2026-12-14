'use client';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { employeeApi } from '@/lib/employeeAuth';
import { MONTHS, PageHeader, StatusPill, btnPrimary, fmtDate, money } from '../../_components/ui';
import { Skeleton, SkeletonText } from '@/components/ui/Loaders';

export default function PayslipView() {
  const { id } = useParams<{ id: string }>();
  const { data: p, isLoading, error } = useQuery({ queryKey: ['ess-payslip', id], queryFn: () => employeeApi().get(`/api/employee-portal/payslips/${id}`).then((r) => r.data) });
  if (isLoading) return (
    <div role="status" aria-label="Loading payslip">
      <div className="mb-5 flex items-start gap-3">
        <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
        <div className="flex-1 space-y-2"><Skeleton className="h-6 w-40" /><Skeleton className="h-3 w-16" /></div>
        <Skeleton className="h-11 w-11 shrink-0 rounded-full sm:w-32" />
      </div>
      <div className="overflow-hidden rounded-3xl border border-[#102638]/[0.08] bg-white">
        <div className="h-24 bg-[#102638]" />
        <div className="grid grid-cols-2 gap-4 bg-[#F7F5F0] px-6 py-4"><SkeletonText lines={3} /><SkeletonText lines={3} /></div>
        <div className="space-y-3 px-6 py-5"><SkeletonText lines={5} /><Skeleton className="h-14 rounded-2xl" /></div>
      </div>
    </div>
  );
  if (error || !p) return <p className="py-10 text-center text-sm text-[#102638]/60">Payslip not found.</p>;
  const period = `${MONTHS[p.month - 1]} ${p.year}`;
  const cur = p.currency;
  const ref = `PS-${p.year}${String(p.month).padStart(2, '0')}-${p.employee.employeeId}`;
  const rows: [string, number][] = [['Basic salary', p.basicSalary], ['Allowances', p.allowances], ['Overtime', p.overtime]];

  return (
    <div>
      <style>{`@media print {
        @page { size: A4; margin: 14mm; }
        body * { visibility: hidden !important; }
        #payslip, #payslip * { visibility: visible !important; }
        #payslip { position: absolute; inset: 0; box-shadow: none !important; border: 0 !important; }
      }`}</style>
      <div className="print:hidden">
        <PageHeader title={period} subtitle="Payslip" back="/employee/payslips"
          action={<button onClick={() => window.print()} className={btnPrimary}><Printer size={16} /> <span className="hidden sm:inline">Print / PDF</span></button>} />
      </div>

      <div id="payslip" className="overflow-hidden rounded-3xl border border-[#102638]/[0.08] bg-white text-[#102638] shadow-[0_18px_40px_-30px_rgba(16,38,56,0.55)]">
        <div className="flex items-start justify-between gap-4 bg-[#102638] px-6 py-6 text-white" style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}>
          <div className="flex items-center gap-3">
            <img src="/brand/logo-96.png" alt="" className="h-11 w-11 rounded-full ring-1 ring-[#C3A16A]/60" />
            <div>
              <p className="text-base font-bold">{p.company.name}</p>
              {p.company.address && <p className="whitespace-pre-line text-[11px] text-white/60">{p.company.address}</p>}
              {(p.company.email || p.company.phone) && <p className="text-[11px] text-white/60">{[p.company.email, p.company.phone].filter(Boolean).join(' · ')}</p>}
            </div>
          </div>
          <div className="text-right">
            <p className="text-lg font-bold tracking-[0.2em] text-[#C3A16A]">PAYSLIP</p>
            <p className="font-mono text-[11px] text-white/60">{ref}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 border-b border-[#102638]/[0.08] bg-[#F7F5F0] px-6 py-4 text-sm" style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#C3A16A]">Employee</p>
            <p className="font-bold">{p.employee.firstName} {p.employee.lastName}</p>
            <p className="text-xs text-[#102638]/60">{p.employee.designation}{p.employee.department ? ` · ${p.employee.department}` : ''}</p>
            <p className="text-xs text-[#102638]/60">ID {p.employee.employeeId}</p>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#C3A16A]">Pay period</p>
            <p className="font-bold">{period}</p>
            <div className="mt-1"><StatusPill status={p.status} /></div>
            {p.paymentDate && <p className="mt-1 text-xs text-[#102638]/60">Paid {fmtDate(p.paymentDate)}{p.paymentMethod ? ` · ${p.paymentMethod}` : ''}</p>}
            {p.employee.ibanLast4 && <p className="text-xs text-[#102638]/60">{p.employee.bankName || 'Bank'} ···· {p.employee.ibanLast4}</p>}
          </div>
        </div>

        <div className="px-6 py-5 text-sm">
          <table className="w-full">
            <thead><tr className="border-b-2 border-[#102638] text-left text-[11px] uppercase tracking-wide text-[#102638]/60"><th className="py-2">Earnings</th><th className="py-2 text-right">Amount</th></tr></thead>
            <tbody>
              {rows.map(([l, v]) => <tr key={l} className="border-b border-[#102638]/[0.06]"><td className="py-2.5">{l}</td><td className="py-2.5 text-right font-mono">{money(v, cur)}</td></tr>)}
              <tr className="font-bold"><td className="py-2.5">Gross salary</td><td className="py-2.5 text-right font-mono">{money(p.grossSalary, cur)}</td></tr>
              <tr className="border-t border-[#102638]/[0.06]"><td className="py-2.5">Deductions</td><td className="py-2.5 text-right font-mono">− {money(p.deductions, cur)}</td></tr>
            </tbody>
          </table>
          <div className="mt-4 flex items-center justify-between rounded-2xl bg-[#102638] px-5 py-4 text-white" style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}>
            <span className="text-xs font-bold uppercase tracking-[0.14em] text-[#C3A16A]">Net pay</span>
            <span className="font-mono text-xl font-bold">{money(p.netSalary, cur)}</span>
          </div>
          <p className="mt-6 text-center text-[10px] text-[#102638]/40">This is a computer-generated payslip and does not require a signature.</p>
        </div>
      </div>
    </div>
  );
}
