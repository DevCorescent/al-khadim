'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { Spinner } from '@/components/ui/Loaders';
import { useRouter, useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import Modal from '@/components/admin/Modal';
import toast from 'react-hot-toast';
import { Plus, Pencil, Pause, Play, Zap, Trash2, Search, Repeat, ExternalLink, Info } from 'lucide-react';
import { PageHeader, Card, Stat, Loading, Empty, ErrorBox, money, fmtDate, todayIso, th, td, num } from '../_components/ui';

const FREQ_UNIT: Record<string, [string, string]> = {
  WEEKLY: ['week', 'weeks'], MONTHLY: ['month', 'months'], QUARTERLY: ['quarter', 'quarters'], YEARLY: ['year', 'years'],
};
const FREQ_LABEL: Record<string, string> = { WEEKLY: 'Weekly', MONTHLY: 'Monthly', QUARTERLY: 'Quarterly', YEARLY: 'Yearly' };
const describeSchedule = (f: string, n = 1) => {
  const u = FREQ_UNIT[f] || [f.toLowerCase(), f.toLowerCase()];
  return n > 1 ? `Every ${n} ${u[1]}` : `Every ${u[0]}`;
};
const INV_STATUS: Record<string, string> = {
  DRAFT: 'bg-gray-100 text-gray-500', SENT: 'bg-blue-50 text-blue-700', PAID: 'bg-emerald-50 text-emerald-700',
  PARTIALLY_PAID: 'bg-amber-50 text-amber-700', OVERDUE: 'bg-red-50 text-red-600', CANCELLED: 'bg-gray-100 text-gray-400',
};
const errMsg = (e: any, f: string) => e?.response?.data?.error || f;
const day = (d: any) => (d ? String(d).slice(0, 10) : '');

type Rec = {
  id: string; name: string; client?: { id: string; companyName: string } | null;
  sourceInvoice?: { id: string; invoiceNo: string; totalAmount: number; currency: string; subject?: string | null } | null;
  sourceInvoiceId?: string | null;
  frequency: string; intervalCount: number; nextRunDate: string; endDate?: string | null; dueDays: number;
  autoIssue: boolean; autoEmail: boolean; isActive: boolean; lastRunAt?: string | null; runCount: number; generatedCount: number;
};

export default function Page() {
  return <Suspense fallback={<Loading />}><Recurring /></Suspense>;
}

function Recurring() {
  const router = useRouter();
  // Buttons follow the API's checks: run/new → invoices.create, pause/edit → invoices.edit, delete → invoices.delete.
  const can = useCan();
  const canCreate = can('invoices', 'create'), canEdit = can('invoices', 'edit'), canDelete = can('invoices', 'delete');
  const sp = useSearchParams();
  const qc = useQueryClient();
  const presetSource = sp.get('sourceInvoiceId');
  const [newOpen, setNewOpen] = useState(!!presetSource);
  const [editing, setEditing] = useState<Rec | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [runTarget, setRunTarget] = useState<Rec | null>(null);

  useEffect(() => { if (presetSource) setNewOpen(true); }, [presetSource]);
  const closeNew = () => {
    setNewOpen(false);
    if (presetSource) { const p = new URLSearchParams(sp.toString()); p.delete('sourceInvoiceId'); router.replace(`?${p}`, { scroll: false }); }
  };

  const { data, isLoading, error } = useQuery<Rec[]>({
    queryKey: ['recurring'],
    queryFn: () => api.get('/accounting/recurring').then((r) => r.data),
  });
  const rows = data || [];
  const refresh = () => { qc.invalidateQueries({ queryKey: ['recurring'] }); qc.invalidateQueries({ queryKey: ['recurring-detail'] }); };

  const toggle = useMutation({
    mutationFn: (r: Rec) => api.put(`/accounting/recurring/${r.id}`, { isActive: !r.isActive }),
    onSuccess: (_d, r) => { refresh(); toast.success(r.isActive ? 'Schedule paused' : 'Schedule resumed'); },
    onError: (e: any) => toast.error(errMsg(e, 'Failed to update schedule')),
  });
  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/accounting/recurring/${id}`),
    onSuccess: () => { refresh(); toast.success('Schedule deleted — generated invoices were kept'); },
    onError: (e: any) => toast.error(errMsg(e, 'Failed to delete schedule')),
  });

  const active = rows.filter((r) => r.isActive);
  const today = todayIso();
  const dueSoon = active.filter((r) => day(r.nextRunDate) <= isoPlus(7)).length;
  const monthlyValue = active.reduce((s, r) => s + perMonth(r) * (r.sourceInvoice?.totalAmount || 0), 0);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Recurring invoices"
        subtitle="Schedules that copy a source invoice into a new invoice every week, month, quarter or year."
        actions={canCreate ? <button data-tour="recurring-new" onClick={() => setNewOpen(true)} className="btn-primary text-sm py-2 px-4"><Plus size={14} /> New schedule</button> : undefined}
      />

      <div data-tour="recurring-stats" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Active schedules" value={active.length} sub={`${rows.length - active.length} paused / ended`} />
        <Stat label="Due in 7 days" value={dueSoon} tone={dueSoon ? 'gold' : 'default'} />
        <Stat label="Approx. monthly value" value={`AED ${money(monthlyValue)}`} sub="active schedules, from source totals" />
        <Stat label="Invoices generated" value={rows.reduce((s, r) => s + (r.generatedCount || 0), 0)} />
      </div>

      <Card>
        {isLoading ? <Loading /> : error ? <div className="p-4"><ErrorBox error={error} /></div> : !rows.length ? (
          <Empty>
            <Repeat className="mx-auto mb-2 text-gray-200" size={32} />
            No recurring schedules yet. Create one from an existing invoice.
          </Empty>
        ) : (
          <div data-tour="recurring-table" className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="text-left border-b border-gray-100">
                  <th className={th}>Schedule</th>
                  <th className={th}>Source invoice</th>
                  <th className={th}>Frequency</th>
                  <th className={th}>Next run</th>
                  <th className={th}>Status</th>
                  <th className={`${th} text-right`}>Generated</th>
                  <th className={`${th} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {rows.map((r) => {
                  const overdue = r.isActive && day(r.nextRunDate) < today;
                  return (
                    <tr key={r.id} className={`hover:bg-gray-50/60 ${!r.isActive ? 'text-gray-400' : ''}`}>
                      <td className={td}>
                        <button onClick={() => setViewing(r.id)} className="font-semibold text-gray-900 hover:text-primary-400 text-left">{r.name}</button>
                        <div className="text-xs text-gray-400">{r.client?.companyName || '—'}</div>
                      </td>
                      <td className={td}>
                        {r.sourceInvoice ? (
                          <Link href={`/admin/crm/invoices/${r.sourceInvoice.id}`} className="font-mono text-xs font-semibold text-primary-400 hover:underline">{r.sourceInvoice.invoiceNo}</Link>
                        ) : <span className="text-xs text-red-500">Source deleted</span>}
                        {r.sourceInvoice && <div className="text-xs text-gray-500 tabular-nums">{r.sourceInvoice.currency} {money(r.sourceInvoice.totalAmount)}</div>}
                      </td>
                      <td className={td}>
                        <div className="text-sm text-gray-700">{describeSchedule(r.frequency, r.intervalCount)}</div>
                        <div className="text-[11px] text-gray-400">
                          {r.autoIssue ? (r.autoEmail ? 'Issued & emailed' : 'Issued automatically') : 'Created as draft'} · due in {r.dueDays}d
                        </div>
                      </td>
                      <td className={`${td} whitespace-nowrap`}>
                        <div className={overdue ? 'text-amber-700 font-semibold' : ''}>{r.isActive ? fmtDate(r.nextRunDate) : '—'}</div>
                        {r.endDate && <div className="text-[11px] text-gray-400">ends {fmtDate(r.endDate)}</div>}
                      </td>
                      <td className={td}>
                        {r.isActive ? <span className="badge bg-emerald-50 text-emerald-700">Active</span>
                          : r.endDate && day(r.nextRunDate) > day(r.endDate) ? <span className="badge bg-gray-100 text-gray-500">Ended</span>
                          : <span className="badge bg-amber-50 text-amber-700">Paused</span>}
                      </td>
                      <td className={`${td} ${num}`}>
                        {r.generatedCount}
                        {r.lastRunAt && <div className="text-[11px] text-gray-400">last {fmtDate(r.lastRunAt)}</div>}
                      </td>
                      <td className={`${td} text-right whitespace-nowrap`}>
                        {canCreate && <IconBtn title="Run now" onClick={() => setRunTarget(r)} disabled={!r.sourceInvoice}><Zap size={14} /></IconBtn>}
                        {canEdit && <IconBtn title={r.isActive ? 'Pause' : 'Resume'} onClick={() => toggle.mutate(r)} disabled={toggle.isPending}>
                          {toggle.isPending && toggle.variables?.id === r.id ? <Spinner size={14} /> : r.isActive ? <Pause size={14} /> : <Play size={14} />}
                        </IconBtn>}
                        {canEdit && <IconBtn title="Edit" onClick={() => setEditing(r)}><Pencil size={14} /></IconBtn>}
                        {canDelete && <IconBtn title="Delete" danger disabled={del.isPending}
                          onClick={() => { if (confirm(`Delete the schedule "${r.name}"? Invoices it already generated are kept.`)) del.mutate(r.id); }}>
                          {del.isPending && del.variables === r.id ? <Spinner size={14} /> : <Trash2 size={14} />}
                        </IconBtn>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {newOpen && <ScheduleModal presetSourceId={presetSource} onClose={closeNew} />}
      {editing && <ScheduleModal rec={editing} onClose={() => setEditing(null)} />}
      {viewing && <DetailModal id={viewing} onClose={() => setViewing(null)} onRun={canCreate ? (r) => setRunTarget(r) : undefined} onEdit={canEdit ? (r) => { setViewing(null); setEditing(r); } : undefined} />}
      {runTarget && <RunNowModal rec={runTarget} onClose={() => setRunTarget(null)} onDone={refresh} />}
    </div>
  );
}

function isoPlus(days: number) {
  const d = new Date(); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10);
}
function perMonth(r: Rec) {
  const n = Math.max(1, r.intervalCount || 1);
  switch (r.frequency) {
    case 'WEEKLY': return 52 / 12 / n;
    case 'QUARTERLY': return 1 / (3 * n);
    case 'YEARLY': return 1 / (12 * n);
    default: return 1 / n;
  }
}

function IconBtn({ children, title, onClick, disabled, danger }: { children: React.ReactNode; title: string; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button title={title} onClick={onClick} disabled={disabled}
      className={`p-1.5 rounded-lg text-gray-400 disabled:opacity-30 ${danger ? 'hover:text-red-500 hover:bg-red-50' : 'hover:text-primary-400 hover:bg-gray-100'}`}>
      {children}
    </button>
  );
}

/* ─── Run now ─────────────────────────────────────────────── */
function RunNowModal({ rec, onClose, onDone }: { rec: Rec; onClose: () => void; onDone: () => void }) {
  const [created, setCreated] = useState<any>(null);
  const run = useMutation({
    mutationFn: () => api.post(`/accounting/recurring/${rec.id}/run`),
    onSuccess: (r) => {
      onDone();
      setCreated(r.data);
      toast.success(`Invoice ${r.data?.invoiceNo || ''} created`);
    },
    onError: (e: any) => toast.error(errMsg(e, 'Failed to generate the invoice')),
  });
  return (
    <Modal isOpen onClose={onClose} title={created ? 'Invoice created' : `Run "${rec.name}" now?`} size="sm">
      {created ? (
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Invoice <span className="font-mono font-semibold text-gray-900">{created.invoiceNo}</span> was created
            {created.status === 'DRAFT' ? ' as a draft' : ' and issued'}. The schedule has moved to its next run date.
          </p>
          <div className="flex justify-end gap-2">
            <button onClick={onClose} className="text-sm font-semibold text-gray-500 px-4 py-2 rounded-xl hover:bg-gray-100">Close</button>
            <Link href={`/admin/crm/invoices/${created.id}`} className="btn-primary text-sm py-2 px-4"><ExternalLink size={14} /> Open invoice</Link>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex gap-2 text-sm text-gray-600">
            <Info size={16} className="text-amber-600 shrink-0 mt-0.5" />
            <p>
              Creates the next invoice from <span className="font-semibold">{rec.sourceInvoice?.invoiceNo}</span> dated <strong>today</strong>
              {rec.autoIssue ? ' and issues it' : ' as a draft'}{rec.autoIssue && rec.autoEmail ? ' (and emails it to the client)' : ''}. The schedule then
              advances: the next run moves from {fmtDate(rec.nextRunDate)} to the following period.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={onClose} className="text-sm font-semibold text-gray-500 px-4 py-2 rounded-xl hover:bg-gray-100">Cancel</button>
            <button onClick={() => run.mutate()} disabled={run.isPending} className="btn-primary text-sm py-2 px-4">
              {run.isPending ? <Spinner size={14} onDark /> : <Zap size={14} />} {run.isPending ? 'Generating…' : 'Generate invoice'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/* ─── Detail ──────────────────────────────────────────────── */
function DetailModal({ id, onClose, onRun, onEdit }: { id: string; onClose: () => void; onRun?: (r: Rec) => void; onEdit?: (r: Rec) => void }) {
  const { data: r, isLoading, error } = useQuery<any>({
    queryKey: ['recurring-detail', id],
    queryFn: () => api.get(`/accounting/recurring/${id}`).then((res) => res.data),
  });
  return (
    <Modal isOpen onClose={onClose} title={r?.name || 'Recurring schedule'} size="lg">
      {isLoading ? <Loading variant="panel" label="Loading schedule…" /> : error ? <ErrorBox error={error} /> : r && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
            <Field label="Client">{r.client?.companyName || '—'}</Field>
            <Field label="Source invoice">
              {r.sourceInvoice ? <Link href={`/admin/crm/invoices/${r.sourceInvoice.id}`} className="font-mono text-primary-400 hover:underline">{r.sourceInvoice.invoiceNo}</Link> : 'Deleted'}
            </Field>
            <Field label="Amount">{r.sourceInvoice ? `${r.sourceInvoice.currency} ${money(r.sourceInvoice.totalAmount)}` : '—'}</Field>
            <Field label="Schedule">{describeSchedule(r.frequency, r.intervalCount)}</Field>
            <Field label="Next run">{r.isActive ? fmtDate(r.nextRunDate) : 'Paused'}</Field>
            <Field label="Ends">{r.endDate ? fmtDate(r.endDate) : 'Never'}</Field>
            <Field label="Payment terms">{r.dueDays} days</Field>
            <Field label="On run">{r.autoIssue ? (r.autoEmail ? 'Issue & email' : 'Issue') : 'Create draft'}</Field>
            <Field label="Runs">{r.runCount}{r.lastRunAt ? ` · last ${fmtDate(r.lastRunAt)}` : ''}</Field>
          </div>
          {r.sourceInvoice?.subject && <p className="text-xs text-gray-500">Subject: {r.sourceInvoice.subject}</p>}
          <div className="flex flex-wrap gap-2">
            {onEdit && <button onClick={() => onEdit(r)} className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 border border-gray-200 bg-white px-3 py-2 rounded-xl hover:bg-gray-50"><Pencil size={13} /> Edit</button>}
            {r.sourceInvoice && onRun && <button onClick={() => onRun(r)} className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 border border-amber-200 bg-amber-50 px-3 py-2 rounded-xl hover:bg-amber-100"><Zap size={13} /> Run now</button>}
          </div>

          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-2">Generated invoices ({r.invoices?.length || 0})</p>
            {!r.invoices?.length ? <p className="text-sm text-gray-400">None yet.</p> : (
              <div className="overflow-x-auto rounded-xl border border-gray-100">
                <table className="w-full">
                  <thead className="bg-gray-50/60">
                    <tr className="text-left">
                      <th className={th}>Invoice</th>
                      <th className={th}>Issued</th>
                      <th className={th}>Due</th>
                      <th className={`${th} text-right`}>Amount</th>
                      <th className={`${th} text-right`}>Balance</th>
                      <th className={th}>Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {r.invoices.map((i: any) => (
                      <tr key={i.id} className="hover:bg-gray-50/60">
                        <td className={td}><Link href={`/admin/crm/invoices/${i.id}`} className="font-mono text-xs font-semibold text-primary-400 hover:underline">{i.invoiceNo}</Link></td>
                        <td className={`${td} whitespace-nowrap`}>{fmtDate(i.issueDate)}</td>
                        <td className={`${td} whitespace-nowrap`}>{fmtDate(i.dueDate)}</td>
                        <td className={`${td} ${num}`}>{money(i.totalAmount)}</td>
                        <td className={`${td} ${num}`}>{money((i.totalAmount || 0) - (i.amountPaid || 0) - (i.amountCredited || 0), { blankZero: true })}</td>
                        <td className={td}><span className={`badge ${INV_STATUS[i.status] || 'bg-gray-100 text-gray-600'}`}>{String(i.status).replace('_', ' ')}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">{label}</p>
      <div className="text-gray-800 font-medium">{children}</div>
    </div>
  );
}

/* ─── Create / edit ───────────────────────────────────────── */
function ScheduleModal({ rec, presetSourceId, onClose }: { rec?: Rec; presetSourceId?: string | null; onClose: () => void }) {
  const qc = useQueryClient();
  const editing = !!rec;
  const [source, setSource] = useState<any>(null);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState({
    name: rec?.name || '',
    frequency: rec?.frequency || 'MONTHLY',
    intervalCount: rec?.intervalCount || 1,
    nextRunDate: rec ? day(rec.nextRunDate) : todayIso(),
    endDate: rec?.endDate ? day(rec.endDate) : '',
    dueDays: rec ? String(rec.dueDays) : '',
    autoIssue: rec ? rec.autoIssue : true,
    autoEmail: rec ? rec.autoEmail : false,
    isActive: rec ? rec.isActive : true,
  });
  const set = (k: keyof typeof form, v: any) => setForm((f) => ({ ...f, [k]: v }));

  // Preselected source invoice (?sourceInvoiceId=).
  const { data: preset, isLoading: presetLoading } = useQuery<any>({
    queryKey: ['invoice', presetSourceId],
    queryFn: () => api.get(`/invoices/${presetSourceId}`).then((r) => r.data),
    enabled: !editing && !!presetSourceId,
  });
  useEffect(() => {
    if (preset && !source) {
      setSource(preset);
      setForm((f) => ({ ...f, name: f.name || `${preset.client?.companyName ? `${preset.client.companyName} — ` : ''}${preset.subject || preset.invoiceNo}` }));
    }
  }, [preset, source]);

  const { data: results, isFetching } = useQuery<{ data: any[] }>({
    queryKey: ['invoice-search', search],
    placeholderData: keepPreviousData,
    queryFn: () => api.get('/invoices', { params: { docType: 'INVOICE', search: search || undefined, limit: 20 } }).then((r) => r.data),
    enabled: !editing && !source,
  });

  const save = useMutation({
    mutationFn: () => {
      const body: any = {
        name: form.name.trim(), frequency: form.frequency, intervalCount: Number(form.intervalCount) || 1,
        nextRunDate: form.nextRunDate, endDate: form.endDate || null,
        autoIssue: form.autoIssue, autoEmail: form.autoIssue && form.autoEmail,
      };
      if (form.dueDays !== '') body.dueDays = Number(form.dueDays);
      if (editing) return api.put(`/accounting/recurring/${rec!.id}`, { ...body, isActive: form.isActive });
      return api.post('/accounting/recurring', { ...body, sourceInvoiceId: source.id });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['recurring'] });
      qc.invalidateQueries({ queryKey: ['recurring-detail'] });
      toast.success(editing ? 'Schedule updated' : 'Recurring schedule created');
      onClose();
    },
    onError: (e: any) => toast.error(errMsg(e, 'Failed to save schedule')),
  });

  const needSource = !editing && !source;

  return (
    <Modal isOpen onClose={onClose} title={editing ? `Edit "${rec!.name}"` : 'New recurring schedule'} size="lg">
      {needSource && presetLoading ? <Loading variant="panel" label="Loading invoice…" /> : needSource ? (
        <div className="space-y-3">
          <p data-tour="recurring-source-picker" className="text-sm text-gray-600">Pick the invoice to copy. Each run copies its items, terms, design and billing details into a new invoice.</p>
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300" />
            <input autoFocus className="input pl-8" placeholder="Search invoice no, client or subject…" value={search} onChange={(e) => setSearch(e.target.value)} />
            {isFetching && <Spinner size={14} className="absolute right-3 top-1/2 -translate-y-1/2" />}
          </div>
          <div className="rounded-xl border border-gray-100 divide-y divide-gray-50 max-h-80 overflow-y-auto">
            {isFetching && !results ? <Loading variant="panel" label="Searching invoices…" /> : !results?.data?.length ? <p className="p-4 text-sm text-gray-400">No invoices found.</p> : results.data.map((inv) => (
              <button key={inv.id} type="button"
                onClick={() => { setSource(inv); setForm((f) => ({ ...f, name: f.name || `${inv.client?.companyName ? `${inv.client.companyName} — ` : ''}${inv.subject || inv.invoiceNo}` })); }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-amber-50/60">
                <span className="font-mono text-xs font-semibold text-primary-400 w-32 shrink-0">{inv.invoiceNo}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm text-gray-800 truncate">{inv.client?.companyName || '—'}</span>
                  {inv.subject && <span className="block text-[11px] text-gray-400 truncate">{inv.subject}</span>}
                </span>
                <span className="text-sm tabular-nums text-gray-700">{inv.currency || 'AED'} {money(inv.totalAmount)}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <form data-tour="recurring-form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-4">
          {!editing && source && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-100 bg-amber-50/60 px-4 py-2.5">
              <div className="text-sm">
                <span className="font-mono font-semibold text-primary-400">{source.invoiceNo}</span>
                <span className="text-gray-600"> · {source.client?.companyName || '—'} · {source.currency || 'AED'} {money(source.totalAmount)}</span>
              </div>
              <button type="button" onClick={() => setSource(null)} className="text-xs font-semibold text-gray-500 hover:text-primary-400">Change</button>
            </div>
          )}
          {editing && rec!.sourceInvoice && (
            <p className="text-xs text-gray-500">Copies <span className="font-mono font-semibold">{rec!.sourceInvoice.invoiceNo}</span> for {rec!.client?.companyName}.</p>
          )}
          <div>
            <label className="label">Name *</label>
            <input className="input" required value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Monthly manpower supply — ACME" />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="label">Frequency</label>
              <select className="input" value={form.frequency} onChange={(e) => set('frequency', e.target.value)}>
                {Object.entries(FREQ_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Every</label>
              <input type="number" min={1} max={52} className="input" value={form.intervalCount} onChange={(e) => set('intervalCount', e.target.value)} />
            </div>
            <div className="col-span-2 sm:col-span-1 flex items-end pb-2.5 text-sm font-semibold text-gray-600">
              {describeSchedule(form.frequency, Number(form.intervalCount) || 1)}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="label">{editing ? 'Next run date *' : 'First run date *'}</label>
              <input type="date" className="input" required value={form.nextRunDate} onChange={(e) => set('nextRunDate', e.target.value)} />
            </div>
            <div>
              <label className="label">End date</label>
              <input type="date" className="input" value={form.endDate} min={form.nextRunDate} onChange={(e) => set('endDate', e.target.value)} />
            </div>
            <div>
              <label className="label">Due in (days)</label>
              <input type="number" min={0} max={365} className="input" value={form.dueDays} placeholder={editing ? '' : 'Client terms'}
                onChange={(e) => set('dueDays', e.target.value)} />
            </div>
          </div>
          <div className="rounded-xl border border-gray-100 p-4 space-y-2.5">
            <label className="flex items-start gap-2 text-sm text-gray-700 cursor-pointer">
              <input type="checkbox" className="mt-0.5" checked={form.autoIssue} onChange={(e) => setForm((f) => ({ ...f, autoIssue: e.target.checked, autoEmail: e.target.checked ? f.autoEmail : false }))} />
              <span><span className="font-semibold">Issue automatically</span><span className="block text-xs text-gray-400">Otherwise each run creates a draft for review.</span></span>
            </label>
            <label className={`flex items-start gap-2 text-sm cursor-pointer ${form.autoIssue ? 'text-gray-700' : 'text-gray-300'}`}>
              <input type="checkbox" className="mt-0.5" disabled={!form.autoIssue} checked={form.autoEmail} onChange={(e) => set('autoEmail', e.target.checked)} />
              <span><span className="font-semibold">Email to client when issued</span><span className="block text-xs text-gray-400">Only applies when invoices are issued automatically.</span></span>
            </label>
            {editing && (
              <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer pt-1 border-t border-gray-50">
                <input type="checkbox" checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} />
                <span className="font-semibold">Active</span>
              </label>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="text-sm font-semibold text-gray-500 px-4 py-2 rounded-xl hover:bg-gray-100">Cancel</button>
            <button type="submit" disabled={save.isPending} className="btn-primary text-sm py-2 px-4">
              {save.isPending ? <><Spinner size={14} onDark /> Saving…</> : editing ? 'Save changes' : 'Create schedule'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
