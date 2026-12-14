'use client';
import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { FileClock, Plus, Receipt, Search, Send, CheckCheck, Layers, List, X, ExternalLink, AlertTriangle } from 'lucide-react';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import Modal from '@/components/admin/Modal';
import { LoadingOverlay, PageSkeleton, Spinner, TableSkeleton } from '@/components/ui/Loaders';
import {
  Kpi, PageHeader, Pill, TS_STATUS, apiError, btnGhost, btnGold, btnPrimary, card, fmtDay, inputCls, selectCls, todayLocal,
  useEmployeeOptions, useTimeLookups, Empty, addDaysKey,
} from '@/components/admin/time/ui';

const qs = (o: Record<string, any>) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null) as any).toString();
const STATUS_ORDER = ['DRAFT', 'SUBMITTED', 'CLIENT_APPROVED', 'APPROVED', 'REJECTED', 'INVOICED'];

export default function TimesheetsPage() {
  return <Suspense fallback={<PageSkeleton variant="list" />}><Inner /></Suspense>;
}

function Inner() {
  const params = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const { data: lk } = useTimeLookups();
  const [f, setF] = useState<Record<string, string>>({ employeeId: params.get('employeeId') || '', clientId: params.get('clientId') || '' });
  const [group, setGroup] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [genOpen, setGenOpen] = useState(false);
  const [invOpen, setInvOpen] = useState(false);
  const can = useCan();
  const canGenerate = can('attendance', 'create');
  const canBulk = can('attendance', 'edit'); // bulk submit / approve
  const canInvoice = can('invoices', 'create');
  const set = (k: string, v: string) => { setF((p) => ({ ...p, [k]: v })); setSelected(new Set()); };
  const { data, isLoading, isPlaceholderData } = useQuery<any>({ queryKey: ['timesheets', f], queryFn: () => api.get(`/timesheets?${qs(f)}`).then((r) => r.data), placeholderData: keepPreviousData });
  const rows: any[] = data?.data || [];
  const counts = data?.counts || {};
  const bulk = useMutation({
    mutationFn: (action: string) => api.post('/timesheets/bulk', { ids: Array.from(selected), action }).then((r) => r.data),
    onSuccess: (d) => {
      toast.success(`${d.done} timesheet(s) updated`);
      if (d.errors.length) toast.error(`${d.errors.length} skipped: ${d.errors[0].error}`);
      setSelected(new Set()); qc.invalidateQueries({ queryKey: ['timesheets'] });
    },
    onError: (e) => toast.error(apiError(e)),
  });
  const groups = useMemo(() => {
    const m = new Map<string, any[]>();
    for (const r of rows) { const k = r.clientName || 'No client'; m.set(k, [...(m.get(k) || []), r]); }
    return Array.from(m.entries());
  }, [rows]);
  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggle = (id: string) => setSelected((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const table = (list: any[]) => (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-[11px] uppercase text-gray-400 border-b border-gray-100">
          <th className="pl-4 py-3 w-8">{canBulk && <input type="checkbox" checked={list.every((r) => selected.has(r.id))} onChange={() => setSelected((p) => { const n = new Set(p); const on = list.every((r) => n.has(r.id)); list.forEach((r) => (on ? n.delete(r.id) : n.add(r.id))); return n; })} />}</th>
          <th className="px-3 py-3">Employee</th><th className="px-3 py-3">Client</th><th className="px-3 py-3">Period</th>
          <th className="px-3 py-3 text-right">Regular</th><th className="px-3 py-3 text-right">OT</th><th className="px-3 py-3 text-right">Days</th><th className="px-3 py-3">Status</th>
        </tr>
      </thead>
      <tbody>
        {list.map((r) => (
          <tr key={r.id} className="border-b border-gray-50 hover:bg-gray-50/60 cursor-pointer" onClick={() => router.push(`/admin/timesheets/${r.id}`)}>
            <td className="pl-4" onClick={(e) => e.stopPropagation()}>{canBulk && <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} />}</td>
            <td className="px-3 py-2.5"><div className="font-semibold text-gray-900">{r.employeeName}</div><div className="text-[11px] text-gray-400">{r.employee.employeeId} · {r.assignment?.designation || r.employee.designation}</div></td>
            <td className="px-3 py-2.5 text-xs text-gray-600">{r.clientName || '—'}{r.assignment?.siteLocation ? <div className="text-gray-400">{r.assignment.siteLocation}</div> : null}</td>
            <td className="px-3 py-2.5 text-xs text-gray-700 whitespace-nowrap">{r.period}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{r.regularHours}</td>
            <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{r.overtimeHours || '—'}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{r.daysWorked}</td>
            <td className="px-3 py-2.5"><Pill map={TS_STATUS} value={r.status} />{r.rejectReason && r.status === 'REJECTED' && <div className="text-[10px] text-red-500 truncate max-w-[160px]" title={r.rejectReason}>{r.rejectReason}</div>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className="p-1 sm:p-2">
      <PageHeader title="Timesheets & work logs" subtitle="Generated from attendance, approved by staff or the client, billed to clients and pulled into payroll">
        {canInvoice && <button data-tour="timesheets-create-invoice" onClick={() => setInvOpen(true)} className={btnGold}><Receipt size={14} /> Create invoice</button>}
        {canGenerate && <button data-tour="timesheets-generate" onClick={() => setGenOpen(true)} className={btnPrimary}><Plus size={14} /> Generate timesheets</button>}
      </PageHeader>

      <div data-tour="timesheets-status-kpis" className="grid grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
        {STATUS_ORDER.map((s) => (
          <Kpi key={s} label={TS_STATUS[s].label} value={isLoading ? '–' : counts[s]?.count || 0} active={f.status === s} onClick={() => set('status', f.status === s ? '' : s)}
            hint={`${counts[s]?.hours || 0} hours`} />
        ))}
      </div>

      <div data-tour="timesheets-filters" className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative min-w-[180px] flex-1 max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input className={`${inputCls} w-full pl-8`} placeholder="Search employee" value={f.search || ''} onChange={(e) => set('search', e.target.value)} />
        </div>
        <select className={selectCls} value={f.clientId || ''} onChange={(e) => set('clientId', e.target.value)}>
          <option value="">All clients</option>
          {lk?.clients.map((c) => <option key={c.id} value={c.id}>{c.companyName}</option>)}
        </select>
        <input type="date" className={selectCls} value={f.from || ''} onChange={(e) => set('from', e.target.value)} title="Period from" />
        <input type="date" className={selectCls} value={f.to || ''} onChange={(e) => set('to', e.target.value)} title="Period to" />
        {f.employeeId && <button onClick={() => set('employeeId', '')} className={btnGhost}><X size={13} /> One employee</button>}
        <button data-tour="timesheets-group-toggle" onClick={() => setGroup(!group)} className={btnGhost}>{group ? <><List size={14} /> List</> : <><Layers size={14} /> By client</>}</button>
      </div>

      {canBulk && selected.size > 0 && (
        <div data-tour="timesheets-bulk-bar" className="flex flex-wrap items-center gap-2 mb-3 rounded-xl bg-primary-400 text-white px-4 py-2.5 text-sm">
          <b>{selected.size}</b> selected
          <div className="flex-1" />
          <button onClick={() => bulk.mutate('submit')} disabled={bulk.isPending} className="inline-flex items-center gap-1 rounded-lg bg-white/15 hover:bg-white/25 px-3 py-1 font-semibold disabled:opacity-60">{bulk.isPending && bulk.variables === 'submit' ? <Spinner size={13} onDark /> : <Send size={13} />} Submit</button>
          <button onClick={() => bulk.mutate('approve')} disabled={bulk.isPending} className="inline-flex items-center gap-1 rounded-lg bg-amber-500 hover:bg-amber-600 px-3 py-1 font-semibold disabled:opacity-60">{bulk.isPending && bulk.variables === 'approve' ? <Spinner size={13} onDark /> : <CheckCheck size={13} />} Approve</button>
          <button onClick={() => setSelected(new Set())} className="p-1 rounded hover:bg-white/15"><X size={14} /></button>
        </div>
      )}

      <LoadingOverlay show={isPlaceholderData}>
      {isLoading ? <TableSkeleton rows={8} cols={7} /> : !rows.length ? (
        <Empty icon={FileClock} title="No timesheets" text="Generate weekly or monthly timesheets from attendance for a client's staff or selected employees.">
          {canGenerate && <button onClick={() => setGenOpen(true)} className={btnPrimary}><Plus size={14} /> Generate timesheets</button>}
        </Empty>
      ) : group ? (
        <div className="space-y-4">
          {groups.map(([name, list]) => (
            <div key={name} className={`${card} overflow-x-auto`}>
              <div className="flex justify-between px-4 py-3 border-b border-gray-100">
                <p className="font-semibold text-gray-900">{name}</p>
                <p className="text-xs text-gray-500">{list.length} timesheet(s) · {Math.round(list.reduce((s, r) => s + r.totalHours, 0) * 100) / 100}h</p>
              </div>
              {table(list)}
            </div>
          ))}
        </div>
      ) : (
        <div data-tour="timesheets-table" className={`${card} overflow-x-auto`}>
          {!allOn && rows.length > 1 && <div className="px-4 pt-2 text-[11px] text-gray-400">Click a row to open the day grid</div>}
          {table(rows)}
        </div>
      )}
      </LoadingOverlay>

      {genOpen && <GenerateModal onClose={() => setGenOpen(false)} />}
      {invOpen && <InvoiceModal initialClient={f.clientId} onClose={() => setInvOpen(false)} />}
    </div>
  );
}

function periodFor(type: string, anchor: string) {
  if (type === 'MONTHLY') {
    const [y, m] = anchor.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: `${anchor.slice(0, 7)}-01`, to: `${anchor.slice(0, 7)}-${String(last).padStart(2, '0')}` };
  }
  const wd = new Date(`${anchor}T00:00:00Z`).getUTCDay();
  const from = addDaysKey(anchor, -((wd + 6) % 7)); // Monday
  return { from, to: addDaysKey(from, 6) };
}

function GenerateModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const router = useRouter();
  const { data: lk } = useTimeLookups();
  const { data: employees = [] } = useEmployeeOptions();
  const lastMonth = addDaysKey(`${todayLocal().slice(0, 7)}-01`, -1);
  const [type, setType] = useState('MONTHLY');
  const [anchor, setAnchor] = useState(lastMonth);
  const [scope, setScope] = useState<'client' | 'employees' | 'all'>('client');
  const [clientId, setClientId] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [refresh, setRefresh] = useState(false);
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const p = custom || periodFor(type, anchor);
  const [result, setResult] = useState<any | null>(null);
  const go = useMutation({
    mutationFn: () => api.post('/timesheets', {
      periodStart: p.from, periodEnd: p.to, refresh,
      ...(scope === 'client' ? { clientId } : scope === 'employees' ? { employeeIds: picked } : { all: true }),
    }).then((r) => r.data),
    onSuccess: (d) => { setResult(d); qc.invalidateQueries({ queryKey: ['timesheets'] }); toast.success(`${d.created} created, ${d.refreshed} refreshed`); },
    onError: (e) => toast.error(apiError(e)),
  });
  return (
    <Modal isOpen onClose={onClose} title="Generate timesheets" size="lg">
      {result ? (
        <div className="space-y-3">
          <p className="text-sm"><b>{result.created}</b> created · <b>{result.refreshed}</b> refreshed · <b>{result.skipped.length}</b> skipped</p>
          {result.skipped.length > 0 && <div className="max-h-60 overflow-y-auto rounded-xl bg-gray-50 p-3 text-xs space-y-1">{result.skipped.map((s: any) => <p key={s.employeeId}><b>{s.name}</b> — {s.reason}</p>)}</div>}
          <div className="flex justify-end gap-2">
            {result.ids.length === 1 && <button onClick={() => router.push(`/admin/timesheets/${result.ids[0]}`)} className={btnGhost}>Open timesheet</button>}
            <button onClick={onClose} className={btnPrimary}>Done</button>
          </div>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); go.mutate(); }}>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Period</label>
              <select className="input" value={custom ? 'CUSTOM' : type} onChange={(e) => { if (e.target.value === 'CUSTOM') setCustom(periodFor(type, anchor)); else { setCustom(null); setType(e.target.value); } }}>
                <option value="MONTHLY">Monthly</option><option value="WEEKLY">Weekly (Mon–Sun)</option><option value="CUSTOM">Custom range</option>
              </select>
            </div>
            {custom ? (
              <div className="grid grid-cols-2 gap-2">
                <div><label className="label">From</label><input type="date" className="input" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /></div>
                <div><label className="label">To</label><input type="date" className="input" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></div>
              </div>
            ) : (
              <div><label className="label">{type === 'MONTHLY' ? 'Month' : 'Any day in the week'}</label>
                {type === 'MONTHLY'
                  ? <input type="month" className="input" value={anchor.slice(0, 7)} onChange={(e) => e.target.value && setAnchor(`${e.target.value}-01`)} />
                  : <input type="date" className="input" value={anchor} onChange={(e) => e.target.value && setAnchor(e.target.value)} />}
              </div>
            )}
          </div>
          <p className="text-xs text-gray-500">Period: <b>{fmtDay(p.from)} – {fmtDay(p.to)}</b>. Daily hours and overtime are filled from attendance; tasks and descriptions can be edited afterwards.</p>
          <div>
            <label className="label">For</label>
            <div className="flex gap-1.5 mb-2">
              {(['client', 'employees', 'all'] as const).map((s) => (
                <button type="button" key={s} onClick={() => setScope(s)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${scope === s ? 'bg-primary-400 text-white' : 'bg-gray-100 text-gray-600'}`}>
                  {s === 'client' ? 'A client’s staff' : s === 'employees' ? 'Selected employees' : 'All active employees'}
                </button>
              ))}
            </div>
            {scope === 'client' && (
              <select className="input" required value={clientId} onChange={(e) => setClientId(e.target.value)}>
                <option value="">Select client</option>
                {lk?.clients.map((c) => <option key={c.id} value={c.id}>{c.companyName}</option>)}
              </select>
            )}
            {scope === 'employees' && (
              <select multiple className="input h-40" value={picked} onChange={(e) => setPicked(Array.from(e.target.selectedOptions).map((o) => o.value))}>
                {employees.map((e) => <option key={e.id} value={e.id}>{e.firstName} {e.lastName} — {e.employeeId}</option>)}
              </select>
            )}
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={refresh} onChange={(e) => setRefresh(e.target.checked)} /> Refresh hours on existing draft / rejected timesheets for this period (keeps tasks)</label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className={btnGhost}>Cancel</button>
            <button type="submit" disabled={go.isPending || (scope === 'client' && !clientId) || (scope === 'employees' && !picked.length)} className={btnPrimary}>{go.isPending && <Spinner size={14} onDark />}{go.isPending ? 'Generating…' : 'Generate'}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function InvoiceModal({ initialClient, onClose }: { initialClient?: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: lk } = useTimeLookups();
  const [clientId, setClientId] = useState(initialClient || '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState('DRAFT');
  const [taxRate, setTaxRate] = useState('5');
  const [done, setDone] = useState<any | null>(null);
  const { data: rows = [], isLoading } = useQuery<any[]>({
    queryKey: ['timesheets-billable', clientId, from, to],
    queryFn: () => api.get(`/timesheets/billable?${qs({ clientId, from, to })}`).then((r) => r.data),
    enabled: !!clientId,
  });
  const go = useMutation({
    mutationFn: () => api.post('/timesheets/invoice', { timesheetIds: Array.from(selected), status, taxRate }).then((r) => r.data),
    onSuccess: (d) => { setDone(d); qc.invalidateQueries({ queryKey: ['timesheets'] }); toast.success(`Invoice ${d.invoice.invoiceNo} created`); },
    onError: (e) => toast.error(apiError(e)),
  });
  const est = rows.filter((r) => selected.has(r.id)).reduce((s, r) => {
    const rate = r.billingRate || 0;
    const base = r.billingType === 'HOURLY' ? r.regularHours * rate : r.billingType === 'DAILY' ? r.daysWorked * rate : 0;
    const ot = r.overtimeHours * (r.overtimeRate ?? (r.billingType === 'HOURLY' ? rate * 1.25 : 0));
    return s + base + ot;
  }, 0);
  return (
    <Modal isOpen onClose={onClose} title="Create invoice from timesheets" size="xl">
      {done ? (
        <div className="space-y-4 text-center py-4">
          <p className="text-lg font-semibold text-gray-900">Invoice {done.invoice.invoiceNo} created</p>
          <p className="text-sm text-gray-500">{done.lines} line(s) · {done.invoice.currency} {done.invoice.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })} · {done.invoice.status === 'DRAFT' ? 'Draft for finance review' : 'Issued'}</p>
          {done.warnings.length > 0 && <div className="text-left text-xs text-amber-700 bg-amber-50 rounded-xl p-3">{done.warnings.map((w: string) => <p key={w}><AlertTriangle size={12} className="inline mr-1" />{w}</p>)}</div>}
          <div className="flex justify-center gap-2">
            <button onClick={onClose} className={btnGhost}>Close</button>
            <Link href={done.url} className={btnPrimary}><ExternalLink size={14} /> Open invoice</Link>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <select className={selectCls} value={clientId} onChange={(e) => { setClientId(e.target.value); setSelected(new Set()); }}>
              <option value="">Select client</option>
              {lk?.clients.map((c) => <option key={c.id} value={c.id}>{c.companyName}</option>)}
            </select>
            <input type="date" className={selectCls} value={from} onChange={(e) => setFrom(e.target.value)} title="Period from" />
            <input type="date" className={selectCls} value={to} onChange={(e) => setTo(e.target.value)} title="Period to" />
          </div>
          {!clientId ? <p className="text-sm text-gray-500">Pick a client to see its approved, uninvoiced timesheets.</p> : isLoading ? <TableSkeleton rows={4} cols={5} /> : !rows.length ? (
            <p className="text-sm text-gray-500">No approved, uninvoiced timesheets for this client{from || to ? ' in this period' : ''}.</p>
          ) : (
            <div className="max-h-[45vh] overflow-y-auto rounded-xl border border-gray-100">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-gray-50 text-[11px] uppercase text-gray-400"><tr>
                  <th className="pl-3 py-2 w-8"><input type="checkbox" checked={rows.every((r) => selected.has(r.id))} onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /></th>
                  <th className="text-left px-2">Employee</th><th className="text-left px-2">Period</th><th className="text-right px-2">Hours</th><th className="text-right px-2">OT</th><th className="text-right px-2">Days</th><th className="text-left px-2">Billing</th>
                </tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-t border-gray-50">
                      <td className="pl-3 py-2"><input type="checkbox" checked={selected.has(r.id)} onChange={() => setSelected((p) => { const n = new Set(p); n.has(r.id) ? n.delete(r.id) : n.add(r.id); return n; })} /></td>
                      <td className="px-2">{r.employeeName}{r.status === 'CLIENT_APPROVED' && <span className="ml-1 text-[10px] text-amber-600">client approved</span>}</td>
                      <td className="px-2 text-xs whitespace-nowrap">{r.period}</td>
                      <td className="px-2 text-right tabular-nums">{r.regularHours}</td><td className="px-2 text-right tabular-nums">{r.overtimeHours || '—'}</td><td className="px-2 text-right tabular-nums">{r.daysWorked}</td>
                      <td className="px-2 text-xs">{r.billingRate ? `${r.billingType?.toLowerCase()} @ ${r.billingRate}${r.overtimeRate ? ` · OT ${r.overtimeRate}` : ''}` : <span className="text-red-500">No rate on assignment</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <div><label className="label">Invoice status</label>
              <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="DRAFT">Draft (finance reviews)</option><option value="SENT">Issue now (SENT)</option>
              </select>
            </div>
            <div className="w-28"><label className="label">VAT %</label><input type="number" min={0} max={100} className="input" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} /></div>
            <div className="flex-1 text-right text-sm text-gray-500">{selected.size} selected{est ? <> · approx. <b className="text-gray-900">{est.toLocaleString('en-US', { maximumFractionDigits: 2 })}</b> + VAT (monthly lines pro-rated on creation)</> : null}</div>
            <button disabled={!selected.size || go.isPending} onClick={() => go.mutate()} className={btnGold}>{go.isPending ? <Spinner size={14} onDark /> : <Receipt size={14} />} Create invoice</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
