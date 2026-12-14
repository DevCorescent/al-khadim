'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { ArrowLeft, Save, Send, CheckCircle2, XCircle, RotateCcw, Download, Printer, Trash2, Lock, Receipt, Building2 } from 'lucide-react';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import Modal from '@/components/admin/Modal';
import { PageSkeleton, Spinner } from '@/components/ui/Loaders';
import {
  ATT_STATUS, Pill, TS_STATUS, WEEKDAYS, apiError, btnGhost, btnPrimary, card, downloadFrom, fmtDay, openHtml,
} from '@/components/admin/time/ui';

type Row = { date: string; hours: string; overtimeHours: string; task: string; description: string; location: string };

export default function TimesheetDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [notes, setNotes] = useState('');
  const [dirty, setDirty] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [busy, setBusy] = useState<'' | 'csv' | 'pdf'>('');
  const can = useCan();
  const canEdit = can('attendance', 'edit');
  const canDecide = canEdit || can('payroll', 'approve'); // approve / reject, as on the server
  const { data: ts, isLoading } = useQuery<any>({ queryKey: ['timesheet', id], queryFn: () => api.get(`/timesheets/${id}`).then((r) => r.data) });

  useEffect(() => {
    if (!ts) return;
    const next: Record<string, Row> = {};
    for (const d of ts.days) {
      next[d.date] = {
        date: d.date, hours: d.entry?.hours != null ? String(d.entry.hours) : '', overtimeHours: d.entry?.overtimeHours ? String(d.entry.overtimeHours) : '',
        task: d.entry?.task || '', description: d.entry?.description || '', location: d.entry?.location || '',
      };
    }
    setRows(next); setNotes(ts.notes || ''); setDirty(false);
  }, [ts]);

  const refresh = () => { qc.invalidateQueries({ queryKey: ['timesheet', id] }); qc.invalidateQueries({ queryKey: ['timesheets'] }); };
  const save = useMutation({
    mutationFn: () => api.put(`/timesheets/${id}`, { entries: Object.values(rows), notes }),
    onSuccess: () => { toast.success('Timesheet saved'); refresh(); },
    onError: (e) => toast.error(apiError(e)),
  });
  const act = useMutation({
    mutationFn: ({ action, body }: { action: string; body?: any }) => api.post(`/timesheets/${id}/${action}`, body || {}),
    onSuccess: (_r, v) => { toast.success({ submit: 'Submitted', approve: 'Approved', reject: 'Rejected', reopen: 'Reopened for editing' }[v.action] || 'Done'); setRejectOpen(false); refresh(); },
    onError: (e) => toast.error(apiError(e)),
  });
  const del = useMutation({
    mutationFn: () => api.delete(`/timesheets/${id}`),
    onSuccess: () => { toast.success('Timesheet deleted'); qc.invalidateQueries({ queryKey: ['timesheets'] }); router.push('/admin/timesheets'); },
    onError: (e) => toast.error(apiError(e)),
  });

  if (isLoading || !ts) return <PageSkeleton variant="detail" />;
  const actBusy = (a: string) => act.isPending && act.variables?.action === a;
  const editable = ts.staffEditable && canEdit;
  const upd = (date: string, k: keyof Row, v: string) => { setRows((p) => ({ ...p, [date]: { ...p[date], [k]: v } })); setDirty(true); };
  const sum = (k: 'hours' | 'overtimeHours') => Math.round(Object.values(rows).reduce((s, r) => s + (Number(r[k]) || 0), 0) * 100) / 100;
  const fillFromAttendance = () => {
    setRows((p) => {
      const n = { ...p };
      for (const d of ts.days) if (d.attendance?.hoursWorked) n[d.date] = { ...n[d.date], hours: String(Math.round(((d.attendance.hoursWorked || 0) - (d.attendance.overtime || 0)) * 100) / 100), overtimeHours: d.attendance.overtime ? String(d.attendance.overtime) : '' };
      return n;
    });
    setDirty(true);
  };

  return (
    <div className="p-1 sm:p-2 space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <Link href={`/admin/timesheets?employeeId=${ts.employeeId}`} className="p-2 rounded-xl border border-gray-200 bg-white text-gray-500 hover:text-gray-900"><ArrowLeft size={16} /></Link>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-gray-900 tracking-tight">{ts.employeeName}</h1>
            <Pill map={TS_STATUS} value={ts.status} />
            {!editable && <span className="inline-flex items-center gap-1 text-xs text-gray-400"><Lock size={12} /> Locked</span>}
          </div>
          <p className="text-sm text-gray-500">{ts.employee.employeeId} · {ts.assignment?.designation || ts.employee.designation} · <b className="text-gray-700">{ts.period}</b></p>
          {ts.clientName && <p className="text-xs text-gray-500 mt-0.5"><Building2 size={12} className="inline mr-1" />{ts.clientName}{ts.assignment?.siteLocation ? ` · ${ts.assignment.siteLocation}` : ''}{ts.shift ? ` · ${ts.shift.name}` : ''}</p>}
        </div>
        <div data-tour="timesheet-export" className="flex flex-wrap gap-2">
          <button disabled={busy === 'csv'} onClick={() => { setBusy('csv'); downloadFrom(`/timesheets/${id}/export?format=csv`, 'timesheet.csv').catch((e) => toast.error(apiError(e))).finally(() => setBusy('')); }} className={btnGhost}>{busy === 'csv' ? <Spinner size={14} /> : <Download size={14} />} CSV</button>
          <button disabled={busy === 'pdf'} onClick={() => { setBusy('pdf'); openHtml(() => api.get(`/timesheets/${id}/export?format=html`, { responseType: 'text' })).catch((e) => toast.error(apiError(e))).finally(() => setBusy('')); }} className={btnGhost}>{busy === 'pdf' ? <Spinner size={14} /> : <Printer size={14} />} PDF</button>
          {canEdit && ['DRAFT', 'REJECTED'].includes(ts.status) && <button disabled={del.isPending} onClick={() => { if (confirm('Delete this timesheet?')) del.mutate(); }} className={btnGhost}>{del.isPending ? <Spinner size={14} /> : <Trash2 size={14} />}</button>}
        </div>
      </div>

      <div data-tour="timesheet-totals" className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[['Regular hours', ts.regularHours], ['Overtime hours', ts.overtimeHours], ['Total hours', ts.totalHours], ['Days worked', ts.daysWorked],
          ['Billing', ts.assignment?.billingRate ? `${ts.assignment.billingType.toLowerCase()} @ ${ts.assignment.billingRate}` : '—']].map(([k, v]) => (
          <div key={k as string} className={`${card} p-4`}><p className="text-[11px] font-semibold uppercase text-gray-400">{k}</p><p className="text-xl font-bold text-gray-900 mt-1">{v}</p></div>
        ))}
      </div>

      {ts.status === 'REJECTED' && ts.rejectReason && <div className="rounded-xl bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-700"><b>Rejected:</b> {ts.rejectReason}</div>}
      {ts.invoice && <div className="rounded-xl bg-primary-50 border border-primary-100 px-4 py-3 text-sm text-primary-600 flex items-center gap-2"><Receipt size={14} /> Billed on <Link className="font-semibold underline" href={`/admin/crm/invoices/${ts.invoice.id}`}>{ts.invoice.invoiceNo}</Link> ({ts.invoice.status.toLowerCase()})</div>}

      <div data-tour="timesheet-day-grid" className={`${card} overflow-x-auto`}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
          <p className="font-semibold text-gray-900">Day grid & work log</p>
          {editable && <button data-tour="timesheet-refill" onClick={fillFromAttendance} className="text-xs font-semibold text-primary-500 hover:underline">Refill hours from attendance</button>}
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase text-gray-400 border-b border-gray-100">
              <th className="px-4 py-2.5">Day</th><th className="px-2">Attendance</th><th className="px-2 w-20">Hours</th><th className="px-2 w-20">OT</th><th className="px-2">Task</th><th className="px-2">Description</th><th className="px-2">Location</th>
            </tr>
          </thead>
          <tbody>
            {ts.days.map((d: any) => {
              const r = rows[d.date];
              if (!r) return null;
              return (
                <tr key={d.date} className={`border-b border-gray-50 ${d.workDay ? '' : 'bg-gray-50/70'}`}>
                  <td className="px-4 py-1.5 whitespace-nowrap">
                    <span className="font-semibold text-gray-800">{fmtDay(d.date, { day: 'numeric', month: 'short' })}</span> <span className="text-xs text-gray-400">{WEEKDAYS[d.weekday]}</span>
                    {d.holiday && <div className="text-[10px] text-amber-700">{d.holiday}</div>}
                  </td>
                  <td className="px-2 py-1.5 text-xs whitespace-nowrap">
                    {d.attendance ? <span className="inline-flex items-center gap-1.5"><Pill map={ATT_STATUS} value={d.attendance.status} />{d.attendance.inTime && <span className="text-gray-500">{d.attendance.inTime}–{d.attendance.outTime || '…'}</span>}</span> : <span className="text-gray-300">—</span>}
                  </td>
                  <td className="px-2 py-1.5"><input disabled={!editable} type="number" step="0.25" min={0} max={24} value={r.hours} onChange={(e) => upd(d.date, 'hours', e.target.value)} className="w-16 text-sm border border-gray-200 rounded-lg px-1.5 py-1 disabled:bg-transparent disabled:border-transparent" /></td>
                  <td className="px-2 py-1.5"><input disabled={!editable} type="number" step="0.25" min={0} max={24} value={r.overtimeHours} onChange={(e) => upd(d.date, 'overtimeHours', e.target.value)} className="w-16 text-sm border border-gray-200 rounded-lg px-1.5 py-1 disabled:bg-transparent disabled:border-transparent" /></td>
                  <td className="px-2 py-1.5"><input disabled={!editable} value={r.task} onChange={(e) => upd(d.date, 'task', e.target.value)} className="w-full min-w-[120px] text-sm border border-gray-200 rounded-lg px-2 py-1 disabled:bg-transparent disabled:border-transparent" /></td>
                  <td className="px-2 py-1.5"><input disabled={!editable} value={r.description} onChange={(e) => upd(d.date, 'description', e.target.value)} className="w-full min-w-[180px] text-sm border border-gray-200 rounded-lg px-2 py-1 disabled:bg-transparent disabled:border-transparent" /></td>
                  <td className="px-2 py-1.5"><input disabled={!editable} value={r.location} onChange={(e) => upd(d.date, 'location', e.target.value)} className="w-full min-w-[100px] text-sm border border-gray-200 rounded-lg px-2 py-1 disabled:bg-transparent disabled:border-transparent" /></td>
                </tr>
              );
            })}
            <tr className="font-semibold">
              <td className="px-4 py-2.5" colSpan={2}>Totals</td>
              <td className="px-2 tabular-nums">{sum('hours')}</td><td className="px-2 tabular-nums">{sum('overtimeHours')}</td><td colSpan={3} />
            </tr>
          </tbody>
        </table>
      </div>

      <div className={`${card} p-4`}>
        <label className="label">Notes</label>
        <textarea rows={2} disabled={!editable} className="input" value={notes} onChange={(e) => { setNotes(e.target.value); setDirty(true); }} />
        <div className="mt-3 text-xs text-gray-500 space-y-0.5">
          {ts.submittedAt && <p>Submitted {fmtDay(ts.submittedAt.slice(0, 10))}{ts.submittedBy ? ` by ${ts.submittedBy}` : ''}</p>}
          {ts.clientApprovedAt && <p>Client approved {fmtDay(ts.clientApprovedAt.slice(0, 10))}{ts.clientApprovedByName ? ` by ${ts.clientApprovedByName}` : ''}</p>}
          {ts.approvedAt && <p>Approved {fmtDay(ts.approvedAt.slice(0, 10))}{ts.approvedByName ? ` by ${ts.approvedByName}` : ''}</p>}
        </div>
      </div>

      <div data-tour="timesheet-actions" className="sticky bottom-3 z-10 flex flex-wrap justify-end gap-2 rounded-2xl bg-white/90 backdrop-blur border border-gray-100 shadow-lg px-4 py-3">
        {editable && <button disabled={!dirty || save.isPending} onClick={() => save.mutate()} className={btnGhost}>{save.isPending ? <Spinner size={14} /> : <Save size={14} />} Save</button>}
        {canEdit && ['DRAFT', 'REJECTED'].includes(ts.status) && <button data-tour="timesheet-submit" disabled={dirty || act.isPending} onClick={() => act.mutate({ action: 'submit' })} className={btnGhost} title={dirty ? 'Save first' : 'Send to the client for approval'}>{actBusy('submit') ? <Spinner size={14} /> : <Send size={14} />} Submit to client</button>}
        {canDecide && ['SUBMITTED', 'CLIENT_APPROVED', 'APPROVED'].includes(ts.status) && !ts.invoiceId && !ts.payrollId && <button disabled={act.isPending} onClick={() => setRejectOpen(true)} className={btnGhost}><XCircle size={14} /> Reject</button>}
        {canEdit && ['SUBMITTED', 'CLIENT_APPROVED', 'APPROVED'].includes(ts.status) && !ts.invoiceId && !ts.payrollId && <button disabled={act.isPending} onClick={() => act.mutate({ action: 'reopen' })} className={btnGhost}>{actBusy('reopen') ? <Spinner size={14} /> : <RotateCcw size={14} />} Reopen</button>}
        {canDecide && ['DRAFT', 'SUBMITTED', 'CLIENT_APPROVED'].includes(ts.status) && <button data-tour="timesheet-approve" disabled={dirty || act.isPending} onClick={() => act.mutate({ action: 'approve' })} className={btnPrimary}>{actBusy('approve') ? <Spinner size={14} onDark /> : <CheckCircle2 size={14} />} Approve{ts.status === 'DRAFT' ? ' directly' : ''}</button>}
      </div>

      {rejectOpen && <RejectModal onClose={() => setRejectOpen(false)} onReject={(reason) => act.mutate({ action: 'reject', body: { reason } })} pending={act.isPending} />}
    </div>
  );
}

function RejectModal({ onClose, onReject, pending }: { onClose: () => void; onReject: (r: string) => void; pending: boolean }) {
  const [reason, setReason] = useState('');
  return (
    <Modal isOpen onClose={onClose} title="Reject timesheet" size="sm">
      <div className="space-y-3">
        <textarea rows={3} className="input" placeholder="What needs to change?" value={reason} onChange={(e) => setReason(e.target.value)} />
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className={btnGhost}>Cancel</button>
          <button disabled={!reason.trim() || pending} onClick={() => onReject(reason)} className="inline-flex items-center gap-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-semibold text-sm px-4 py-2 rounded-xl">{pending && <Spinner size={14} onDark />}Reject</button>
        </div>
      </div>
    </Modal>
  );
}
