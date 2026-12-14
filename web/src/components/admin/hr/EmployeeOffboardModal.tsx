'use client';
/**
 * Offboarding & end-of-service: exit details, notice check, assets checklist,
 * UAE gratuity (Decree-Law 33/2021), leave encashment and a printable final settlement.
 */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { AlertTriangle, CheckCircle2, Printer } from 'lucide-react';
import api from '@/lib/api';
import { Skeleton, Spinner } from '@/components/ui/Loaders';
import Modal from '@/components/admin/Modal';
import { EXIT_REASONS, btn, dateInput, errMsg, fmtDate, humanize, inputSm, money } from './EmployeeUi';

function useDebounced<T>(v: T, ms = 400) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export default function EmployeeOffboardModal({ employee, open, onClose }: { employee: any; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [lwd, setLwd] = useState(dateInput(employee.contractEnd && new Date(employee.contractEnd) > new Date() ? employee.contractEnd : new Date()));
  const [reason, setReason] = useState('RESIGNATION');
  const [noticeOn, setNoticeOn] = useState('');
  const [leaveDays, setLeaveDays] = useState<string>('');
  const [returned, setReturned] = useState<Record<string, boolean>>({});
  const [extraAdd, setExtraAdd] = useState('0');
  const [extraDeduct, setExtraDeduct] = useState('0');
  const [deductNotice, setDeductNotice] = useState(false);
  const [deductAssets, setDeductAssets] = useState(true);
  const [notes, setNotes] = useState('');
  const params = useDebounced({ lastWorkingDay: lwd, noticeGivenOn: noticeOn || undefined, leaveDays: leaveDays === '' ? undefined : leaveDays });

  const { data: p, isFetching } = useQuery({
    queryKey: ['offboard-preview', employee.id, params],
    queryFn: () => api.get(`/employees/${employee.id}/offboard`, { params }).then((r) => r.data),
    enabled: open && !!lwd,
  });

  const cur = p?.currency || employee.currency || 'AED';
  const settlement = useMemo(() => {
    if (!p) return null;
    const unreturned = (p.assets || []).filter((a: any) => !returned[a.id]);
    const assetDeduction = deductAssets ? unreturned.reduce((s: number, a: any) => s + (a.value || 0), 0) : 0;
    const noticeDeduction = deductNotice ? p.notice.inLieu : 0;
    const add = Number(extraAdd) || 0;
    const ded = Number(extraDeduct) || 0;
    const earnings = p.pendingSalary + p.gratuity.amount + p.leaveEncashment + add;
    const deductions = assetDeduction + noticeDeduction + ded;
    return {
      pendingSalary: p.pendingSalary, salaryDays: p.salaryDays, gratuity: p.gratuity.amount, leaveEncashment: p.leaveEncashment,
      leaveDays: leaveDays === '' ? p.leaveBalanceDays ?? 0 : Number(leaveDays), otherAdditions: add,
      assetDeduction, noticeDeduction, otherDeductions: ded,
      earnings: Math.round(earnings * 100) / 100, deductions: Math.round(deductions * 100) / 100,
      net: Math.round((earnings - deductions) * 100) / 100, currency: cur,
    };
  }, [p, returned, deductAssets, deductNotice, extraAdd, extraDeduct, leaveDays, cur]);

  const confirm = useMutation({
    mutationFn: () => api.post(`/employees/${employee.id}/offboard`, {
      lastWorkingDay: lwd, exitReason: reason, noticeGivenOn: noticeOn || null, notes,
      returnedAssetIds: Object.entries(returned).filter(([, v]) => v).map(([k]) => k),
      settlement: settlement && { ...settlement, exitReason: reason, lastWorkingDay: lwd, gratuityDetail: p.gratuity },
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['employee', employee.id] });
      qc.invalidateQueries({ queryKey: ['employee-logs', employee.id] });
      qc.invalidateQueries({ queryKey: ['employees'] });
      toast.success('Employee offboarded');
      onClose();
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  function print() {
    if (!p || !settlement) return;
    const g = p.gratuity;
    const row = (l: string, v: string, b = false) => `<tr><td>${esc(l)}</td><td class="r${b ? ' b' : ''}">${esc(v)}</td></tr>`;
    const html = `<!doctype html><html><head><title>Final settlement — ${esc(p.employee.name)}</title><style>
      body{font-family:Inter,Arial,sans-serif;color:#1f2937;margin:40px;font-size:13px}h1{color:#102638;font-size:20px;margin:0}
      .sub{color:#6b7280;margin:4px 0 24px}.bar{height:4px;background:#C3A16A;margin:12px 0 20px;border-radius:2px}
      table{width:100%;border-collapse:collapse;margin-bottom:18px}td{padding:7px 10px;border-bottom:1px solid #eef0f2}.r{text-align:right}.b{font-weight:700}
      h2{font-size:13px;color:#102638;text-transform:uppercase;letter-spacing:.05em;margin:18px 0 6px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:4px 24px}
      .net td{font-size:15px;font-weight:800;color:#102638;border-top:2px solid #102638}.sign{display:flex;gap:40px;margin-top:60px}.sign div{flex:1;border-top:1px solid #9ca3af;padding-top:6px;color:#6b7280}
      .note{font-size:11px;color:#6b7280}</style></head><body>
      <h1>Al Khadim LLC — Final Settlement</h1><div class="sub">End-of-service statement · prepared ${esc(fmtDate(new Date()))}</div><div class="bar"></div>
      <div class="grid">
        <div><b>Employee:</b> ${esc(p.employee.name)} (${esc(p.employee.code)})</div><div><b>Designation:</b> ${esc(p.employee.designation)}</div>
        <div><b>Nationality:</b> ${esc(p.employee.nationality || '—')}</div><div><b>Passport:</b> ${esc(p.employee.passportNo || '—')}</div>
        <div><b>Joined:</b> ${esc(fmtDate(p.employee.joiningDate))}</div><div><b>Last working day:</b> ${esc(fmtDate(lwd))}</div>
        <div><b>Service:</b> ${esc(g.serviceText)}${g.unpaidLeaveDays ? ` (excl. ${g.unpaidLeaveDays} unpaid leave days)` : ''}</div><div><b>Exit reason:</b> ${esc(humanize(reason))}</div>
        <div><b>Basic salary:</b> ${esc(money(p.basicSalary, cur, 2))}</div><div><b>Bank / IBAN:</b> ${esc([p.employee.bankName, p.employee.iban].filter(Boolean).join(' · ') || '—')}</div>
      </div>
      <h2>Earnings</h2><table>
        ${row(`Salary for ${settlement.salaryDays} day(s) of final month`, money(settlement.pendingSalary, cur, 2))}
        ${row(`End-of-service gratuity${g.eligible ? ` (${g.totalDays} days' basic)` : ' (not eligible)'}`, money(settlement.gratuity, cur, 2))}
        ${row(`Leave encashment (${settlement.leaveDays} days × basic ÷ 30)`, money(settlement.leaveEncashment, cur, 2))}
        ${settlement.otherAdditions ? row('Other additions', money(settlement.otherAdditions, cur, 2)) : ''}
        ${row('Total earnings', money(settlement.earnings, cur, 2), true)}
      </table>
      <h2>Deductions</h2><table>
        ${row('Unreturned company assets', money(settlement.assetDeduction, cur, 2))}
        ${row('Notice period shortfall (pay in lieu)', money(settlement.noticeDeduction, cur, 2))}
        ${row('Other deductions', money(settlement.otherDeductions, cur, 2))}
        ${row('Total deductions', money(settlement.deductions, cur, 2), true)}
      </table>
      <table class="net"><tr><td>Net amount payable</td><td class="r">${esc(money(settlement.net, cur, 2))}</td></tr></table>
      <p class="note">Gratuity per UAE Federal Decree-Law No. 33 of 2021, Art. 51: 21 days' basic wage per year for the first five years and 30 days per year thereafter, pro rata for part years; nil below one year of continuous service; capped at two years' wage. Daily wage = basic ÷ 30.${g.capped ? ' The cap was applied.' : ''}</p>
      ${notes ? `<p class="note"><b>Notes:</b> ${esc(notes)}</p>` : ''}
      <div class="sign"><div>Employee signature &amp; date</div><div>HR Manager</div><div>Authorised signatory</div></div>
      <script>window.onload=()=>window.print()</script></body></html>`;
    const w = window.open('', '_blank');
    if (!w) { toast.error('Allow pop-ups to print'); return; }
    w.document.write(html); w.document.close();
  }

  if (!open) return null;
  const g = p?.gratuity;
  const lowNotice = p && p.notice.served !== null && p.notice.shortfall > 0;

  return (
    <Modal isOpen onClose={onClose} title={`Offboard ${employee.firstName} ${employee.lastName}`} size="xl">
      <div className="grid gap-6 lg:grid-cols-5">
        <div data-tour="offboard-form" className="space-y-4 lg:col-span-2">
          <div><label className="label">Exit reason *</label>
            <select value={reason} onChange={(e) => setReason(e.target.value)} className={inputSm}>{EXIT_REASONS.map((r) => <option key={r} value={r}>{humanize(r)}</option>)}</select>
            <p className="mt-1 text-[11px] text-gray-400">Status becomes <b>{reason === 'RESIGNATION' || reason === 'RETIREMENT' ? 'Resigned' : 'Terminated'}</b>.</p>
          </div>
          <div><label className="label">Last working day *</label><input type="date" value={lwd} onChange={(e) => setLwd(e.target.value)} className={inputSm} /></div>
          <div><label className="label">Notice given on</label><input type="date" value={noticeOn} onChange={(e) => setNoticeOn(e.target.value)} className={inputSm} />
            {p && <p className={`mt-1 text-[11px] ${lowNotice ? 'font-semibold text-red-600' : 'text-gray-400'}`}>
              Required notice: {p.notice.required} days{p.notice.served !== null && ` · served ${p.notice.served} days`}{lowNotice && ` · short by ${p.notice.shortfall} days (${money(p.notice.inLieu, cur)} in lieu)`}
            </p>}
          </div>
          <div><label className="label">Annual leave days to encash</label>
            <input type="number" min={0} step={0.5} value={leaveDays} onChange={(e) => setLeaveDays(e.target.value)} placeholder={p?.leaveBalanceDays !== null && p?.leaveBalanceDays !== undefined ? `${p.leaveBalanceDays} (balance)` : 'No balance recorded'} className={inputSm} />
          </div>
          <div>
            <p className="label">Assets to return</p>
            {!p ? null : p.assets.length === 0 ? <p className="text-xs text-gray-400">No assets outstanding.</p> : (
              <ul className="space-y-1.5">
                {p.assets.map((a: any) => (
                  <li key={a.id}>
                    <label className="flex items-center gap-2 rounded-lg border border-gray-100 px-3 py-2 text-sm">
                      <input type="checkbox" checked={!!returned[a.id]} onChange={(e) => setReturned({ ...returned, [a.id]: e.target.checked })} />
                      <span className="flex-1">{a.name} <span className="text-xs text-gray-400">{humanize(a.type)}{a.serialNo ? ` · ${a.serialNo}` : ''}</span></span>
                      <span className="text-xs text-gray-500">{a.value ? money(a.value, cur) : ''}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Other additions</label><input type="number" min={0} value={extraAdd} onChange={(e) => setExtraAdd(e.target.value)} className={inputSm} /></div>
            <div><label className="label">Other deductions</label><input type="number" min={0} value={extraDeduct} onChange={(e) => setExtraDeduct(e.target.value)} className={inputSm} /></div>
          </div>
          <div className="space-y-1 text-sm text-gray-600">
            <label className="flex items-center gap-2"><input type="checkbox" checked={deductAssets} onChange={(e) => setDeductAssets(e.target.checked)} /> Deduct value of unreturned assets</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={deductNotice} onChange={(e) => setDeductNotice(e.target.checked)} /> Deduct notice shortfall</label>
          </div>
          <div><label className="label">Notes</label><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={`${inputSm} resize-none`} /></div>
        </div>

        <div className="space-y-4 lg:col-span-3">
          <div data-tour="offboard-gratuity" className={`rounded-2xl border p-4 ${isFetching ? 'opacity-60' : ''} border-amber-200 bg-amber-50/40`}>
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-amber-700">End-of-service gratuity {isFetching && <Spinner size={12} />}</p>
            {!g && isFetching && <div className="mt-2 space-y-2" aria-busy><Skeleton className="h-7 w-40" /><Skeleton className="h-3 w-3/4" /><Skeleton className="h-3 w-2/3" /></div>}
            {g && (
              <>
                <p className="mt-1 text-2xl font-bold text-primary-500">{money(g.amount, cur, 2)}</p>
                <p className="text-xs text-gray-500">Service {g.serviceText}{g.unpaidLeaveDays ? ` (excluding ${g.unpaidLeaveDays} unpaid leave days)` : ''} · daily basic {money(g.dailyWage, cur, 2)}</p>
                {!g.eligible ? (
                  <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-red-600"><AlertTriangle size={13} /> {g.reason}</p>
                ) : (
                  <table className="mt-3 w-full text-xs">
                    <tbody>
                      <tr><td className="py-1 text-gray-500">First 5 years: {g.firstFiveYears} yrs × 21 days</td><td className="text-right">{g.daysFirst} days</td><td className="text-right font-semibold">{money(g.amountFirst, cur, 2)}</td></tr>
                      {g.beyondFiveYears > 0 && <tr><td className="py-1 text-gray-500">Beyond 5 years: {g.beyondFiveYears} yrs × 30 days</td><td className="text-right">{g.daysBeyond} days</td><td className="text-right font-semibold">{money(g.amountBeyond, cur, 2)}</td></tr>}
                      {g.capped && <tr><td className="py-1 text-amber-700" colSpan={2}>Capped at 2 years&apos; wage</td><td className="text-right font-semibold text-amber-700">{money(g.cap, cur, 2)}</td></tr>}
                    </tbody>
                  </table>
                )}
              </>
            )}
          </div>

          {settlement && (
            <div className="rounded-2xl border border-gray-100 bg-white p-4">
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500">Final settlement</p>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-gray-50">
                  <tr><td className="py-1.5 text-gray-600">Salary — {settlement.salaryDays} day(s) of final month</td><td className="text-right">{money(settlement.pendingSalary, cur, 2)}</td></tr>
                  <tr><td className="py-1.5 text-gray-600">Gratuity</td><td className="text-right">{money(settlement.gratuity, cur, 2)}</td></tr>
                  <tr><td className="py-1.5 text-gray-600">Leave encashment ({settlement.leaveDays} days)</td><td className="text-right">{money(settlement.leaveEncashment, cur, 2)}</td></tr>
                  {settlement.otherAdditions > 0 && <tr><td className="py-1.5 text-gray-600">Other additions</td><td className="text-right">{money(settlement.otherAdditions, cur, 2)}</td></tr>}
                  {settlement.assetDeduction > 0 && <tr><td className="py-1.5 text-red-600">Unreturned assets</td><td className="text-right text-red-600">−{money(settlement.assetDeduction, cur, 2)}</td></tr>}
                  {settlement.noticeDeduction > 0 && <tr><td className="py-1.5 text-red-600">Notice shortfall</td><td className="text-right text-red-600">−{money(settlement.noticeDeduction, cur, 2)}</td></tr>}
                  {settlement.otherDeductions > 0 && <tr><td className="py-1.5 text-red-600">Other deductions</td><td className="text-right text-red-600">−{money(settlement.otherDeductions, cur, 2)}</td></tr>}
                  <tr><td className="pt-3 text-base font-bold text-gray-900">Net payable</td><td className="pt-3 text-right text-lg font-bold text-primary-500">{money(settlement.net, cur, 2)}</td></tr>
                </tbody>
              </table>
              <p className="mt-2 text-[11px] text-gray-400">Estimate based on the current basic salary ({money(p.basicSalary, cur)}) and gross package ({money(p.grossMonthly, cur)}). Final payroll remains with the payroll module.</p>
            </div>
          )}

          <div className="rounded-xl bg-gray-50 px-4 py-3 text-xs text-gray-600">
            On confirm: status → {reason === 'RESIGNATION' || reason === 'RETIREMENT' ? 'Resigned' : 'Terminated'}, last working day & exit reason saved, active client assignment ended, ticked assets marked returned, portal access disabled and everything logged on the timeline.
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button data-tour="offboard-print" onClick={print} disabled={!settlement} className={btn.ghost}><Printer size={14} /> Print settlement</button>
            <button onClick={onClose} className={btn.ghost}>Cancel</button>
            <button data-tour="offboard-confirm" onClick={() => { if (window.confirm('Confirm offboarding? This changes the employee status.')) confirm.mutate(); }} disabled={confirm.isPending || !p} className={btn.primary.replace('bg-primary-400', 'bg-red-600').replace('hover:bg-primary-500', 'hover:bg-red-700')}>
              {confirm.isPending ? <Spinner size={14} onDark /> : <CheckCircle2 size={14} />} {confirm.isPending ? 'Offboarding…' : 'Confirm offboarding'}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
