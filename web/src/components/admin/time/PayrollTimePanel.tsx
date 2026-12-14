'use client';
/** Payroll page panel: overtime pay and unpaid-leave deductions "Process payroll" will apply. */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Timer, ChevronDown, ChevronUp } from 'lucide-react';
import api from '@/lib/api';
import { InlineLoader, Spinner } from '@/components/ui/Loaders';

export default function PayrollTimePanel({ month, year, fmt }: { month: number; year: number; fmt: (n: number) => string }) {
  const [open, setOpen] = useState(false);
  const { data = [], isLoading } = useQuery<any[]>({
    queryKey: ['payroll-time', month, year],
    queryFn: () => api.get(`/payroll/time-preview?month=${month}&year=${year}`).then((r) => r.data),
  });
  const ot = data.reduce((s, r) => s + r.overtimePay, 0);
  const ded = data.reduce((s, r) => s + r.unpaidDeduction, 0);
  return (
    <div data-tour="payroll-time-panel" className="bg-white rounded-xl border border-gray-100">
      <button onClick={() => setOpen(!open)} className="w-full flex flex-wrap items-center gap-3 px-4 py-3 text-left">
        <span className="w-8 h-8 rounded-lg bg-amber-50 flex items-center justify-center"><Timer size={15} className="text-amber-600" /></span>
        <span className="font-semibold text-gray-900 text-sm">Time & attendance</span>
        <span className="inline-flex items-center gap-1.5 text-xs text-gray-500">{isLoading ? <><Spinner size={12} /> Calculating…</> : `${data.length} employee(s) · overtime ${fmt(ot)} · unpaid leave −${fmt(ded)}`}</span>
        <span className="ml-auto text-gray-400">{open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</span>
      </button>
      {open && (
        <div className="border-t border-gray-100 px-4 py-3 text-sm">
          <p className="text-xs text-gray-500 mb-2">Applied when you process payroll: overtime from approved timesheets (attendance where no timesheet) at hourly rate (or basic ÷ 30 ÷ 8) × 1.25, or × 1.5 on rest days, public holidays and night shifts; unpaid leave at basic ÷ 30 per day. Allowances already entered are kept.</p>
          {isLoading ? <InlineLoader label="Calculating…" className="py-4" /> : !data.length ? <p className="text-gray-400 text-xs">No overtime or unpaid leave this month.</p> : (
            <table className="w-full text-xs">
              <thead><tr className="text-left text-gray-400 uppercase text-[10px]"><th className="py-1">Employee</th><th className="text-right">OT hours</th><th className="text-right">OT pay</th><th className="text-right">Unpaid days</th><th className="text-right">Deduction</th></tr></thead>
              <tbody>{data.map((r) => (
                <tr key={r.employee.id} className="border-t border-gray-50" title={r.breakdown.map((b: any) => b.label).join('\n')}>
                  <td className="py-1.5">{r.employee.name} <span className="text-gray-400">{r.employee.employeeId}</span></td>
                  <td className="text-right tabular-nums">{r.overtimeHours}{r.premiumHours ? <span className="text-gray-400"> ({r.premiumHours}×1.5)</span> : null}</td>
                  <td className="text-right tabular-nums">{fmt(r.overtimePay)}</td>
                  <td className="text-right tabular-nums">{r.unpaidDays || '—'}</td>
                  <td className="text-right tabular-nums text-red-600">{r.unpaidDeduction ? `−${fmt(r.unpaidDeduction)}` : '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
