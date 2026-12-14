'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  ShieldCheck, FileWarning, Clock, CalendarClock, FileQuestion, RefreshCw, Gauge, BadgeCheck, Download, Search, Upload, Settings2, X,
} from 'lucide-react';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import { LoadingOverlay, Skeleton, Spinner, StatSkeleton, TableSkeleton } from '@/components/ui/Loaders';
import {
  Avatar, Card, ComplianceBadge, DOC_STATE_STYLE, DocStateChip, Empty, Kpi, btn, downloadAuthed, errMsg, fmtDate, inputSm, type DocState,
} from '@/components/admin/hr/EmployeeUi';
import HrRenewalModal, { type RenewalTarget } from '@/components/admin/hr/HrRenewalModal';

const TABS = ['Matrix', 'Renewals queue', 'Settings'] as const;
type Tab = (typeof TABS)[number];
type RowFilter = '' | 'expired' | 'missing' | 'd30' | 'renewal';

export default function ComplianceCentrePage() {
  const router = useRouter();
  const qc = useQueryClient();
  const can = useCan();
  const canEdit = can('employees', 'edit') || can('documents', 'upload');
  const [tab, setTab] = useState<Tab>('Matrix');
  const [filters, setFilters] = useState({ clientId: '', department: '', employmentType: '', search: '' });
  const [searchInput, setSearchInput] = useState('');
  const [rowFilter, setRowFilter] = useState<RowFilter>('');
  const [renewal, setRenewal] = useState<RenewalTarget | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => ({ ...f, search: searchInput.trim() })), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
  const { data, isLoading, error, isPlaceholderData } = useQuery({
    queryKey: ['hr-compliance', params],
    queryFn: () => api.get('/hr/compliance', { params }).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const { data: options } = useQuery({
    queryKey: ['employee-options'],
    queryFn: () => api.get('/employees/options').then((r) => r.data),
  });

  const startRenewal = useMutation({
    mutationFn: (v: { employeeId: string; key: string }) => api.post('/hr/compliance/renewal', v),
    onSuccess: () => { toast.success('Marked as renewal in progress'); qc.invalidateQueries({ queryKey: ['hr-compliance'] }); },
    onError: (e: any) => toast.error(errMsg(e, 'Could not update')),
  });

  const rows = useMemo(() => {
    const all: any[] = data?.rows || [];
    if (!rowFilter) return all;
    return all.filter((r) => Object.values(r.cells).some((c: any) => {
      if (rowFilter === 'expired') return c.daysLeft !== null && c.daysLeft < 0;
      if (rowFilter === 'missing') return c.mandatory && (c.state === 'missing' || c.state === 'pending');
      if (rowFilter === 'd30') return c.daysLeft !== null && c.daysLeft >= 0 && c.daysLeft <= 30;
      if (rowFilter === 'renewal') return c.state === 'renewal';
      return true;
    }));
  }, [data, rowFilter]);

  const toggle = (f: RowFilter) => { setRowFilter((cur) => (cur === f ? '' : f)); setTab('Matrix'); };
  const k = data?.kpis;

  return (
    <div className="min-h-full bg-gray-50 px-4 py-5 sm:px-6">
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex items-center gap-1.5 text-xs text-gray-400">
            <Link href="/admin/hr" className="hover:text-gray-600">HR</Link><span>/</span><span className="text-gray-600">Compliance</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-gray-900">Compliance centre</h1>
          <p className="mt-0.5 text-sm text-gray-500">Passports, visas, Emirates IDs, labour cards, insurance, medicals and contracts across the workforce.</p>
        </div>
        <button data-tour="compliance-export" disabled={exporting} onClick={() => { setExporting(true); downloadAuthed('/hr/compliance', 'compliance.csv', { ...params, format: 'csv' }).finally(() => setExporting(false)); }} className={btn.ghost}>
          {exporting ? <Spinner size={14} /> : <Download size={14} />} Export CSV
        </button>
      </div>

      {isLoading && <StatSkeleton count={8} className="mb-5 sm:grid-cols-4 xl:grid-cols-8" />}
      {k && (
        <div data-tour="compliance-kpis" className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
          <Kpi label="Expired" value={k.expired} icon={FileWarning} tone={k.expired ? 'red' : 'slate'} onClick={() => toggle('expired')} active={rowFilter === 'expired'} />
          <Kpi label="≤ 30 days" value={k.d30} icon={Clock} tone="gold" onClick={() => toggle('d30')} active={rowFilter === 'd30'} />
          <Kpi label="≤ 60 days" value={k.d60} icon={CalendarClock} tone="gold" />
          <Kpi label="≤ 90 days" value={k.d90} icon={CalendarClock} tone="slate" />
          <Kpi label="Missing" value={k.missing} sub={k.pending ? `${k.pending} awaiting verification` : 'mandatory items'} icon={FileQuestion} tone={k.missing ? 'red' : 'slate'} onClick={() => toggle('missing')} active={rowFilter === 'missing'} />
          <Kpi label="Renewing" value={k.renewal} icon={RefreshCw} tone="navy" onClick={() => toggle('renewal')} active={rowFilter === 'renewal'} />
          <Kpi label="Avg. score" value={`${k.avgScore}%`} icon={Gauge} tone="navy" />
          <Kpi label="Fully compliant" value={`${k.fullyCompliant}/${k.employees}`} icon={BadgeCheck} tone="green" />
        </div>
      )}

      {/* Filters + tabs */}
      <div className="mb-4 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div data-tour="compliance-tabs" className="flex gap-0.5 overflow-x-auto">
          {TABS.map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition ${tab === t ? 'bg-primary-400 text-white shadow-sm' : 'text-gray-500 hover:bg-white hover:text-gray-900'}`}>
              {t}{t === 'Renewals queue' && data ? ` (${data.queue.length})` : ''}
            </button>
          ))}
        </div>
        {tab !== 'Settings' && (
          <div data-tour="compliance-filters" className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search employee…" className={`${inputSm} w-48 pl-8`} />
            </div>
            <select value={filters.clientId} onChange={(e) => setFilters((f) => ({ ...f, clientId: e.target.value }))} className={`${inputSm} w-44`}>
              <option value="">All clients</option>
              {(options?.clients || []).map((c: any) => <option key={c.id} value={c.id}>{c.companyName}</option>)}
            </select>
            <select value={filters.department} onChange={(e) => setFilters((f) => ({ ...f, department: e.target.value }))} className={`${inputSm} w-40`}>
              <option value="">All departments</option>
              {(options?.departments || []).map((d: string) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select value={filters.employmentType} onChange={(e) => setFilters((f) => ({ ...f, employmentType: e.target.value }))} className={`${inputSm} w-36`}>
              <option value="">All types</option>
              <option value="OUTSOURCED">Outsourced</option>
              <option value="INTERNAL">Internal</option>
            </select>
            {rowFilter && (
              <button onClick={() => setRowFilter('')} className="inline-flex items-center gap-1 rounded-full bg-primary-50 px-2.5 py-1 text-xs font-semibold text-primary-600">
                {rowFilter === 'd30' ? 'Expiring ≤ 30d' : rowFilter} <X size={12} />
              </button>
            )}
          </div>
        )}
      </div>

      <LoadingOverlay show={isPlaceholderData && tab !== 'Settings'}>
      {isLoading ? <TableSkeleton rows={8} cols={8} /> : error || !data ? (
        <div className="p-8 text-sm text-red-500">Failed to load compliance data.</div>
      ) : tab === 'Matrix' ? (
        <Card bodyClass="p-0">
          <div data-tour="compliance-matrix" className="flex flex-wrap items-center gap-3 border-b border-gray-50 px-5 py-3">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Legend</span>
            {(Object.keys(DOC_STATE_STYLE) as DocState[]).map((s) => (
              <span key={s} className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${DOC_STATE_STYLE[s].cell}`}>{DOC_STATE_STYLE[s].label}</span>
            ))}
            <span className="rounded-md border border-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-400 opacity-50">Optional (not mandatory)</span>
          </div>
          {rows.length === 0 ? (
            <div className="p-6"><Empty icon={ShieldCheck} title="No employees match" hint="Adjust the filters above." /></div>
          ) : (
            <div className="max-h-[70vh] overflow-auto">
              <table className="w-full min-w-[980px] border-separate border-spacing-0 text-sm">
                <thead className="sticky top-0 z-20">
                  <tr className="bg-gray-50 text-left text-[11px] uppercase tracking-wide text-gray-500">
                    <th className="sticky left-0 z-30 border-b border-gray-100 bg-gray-50 px-4 py-2.5 font-semibold">Employee</th>
                    {data.columns.map((c: any) => (
                      <th key={c.key} className="border-b border-gray-100 px-2 py-2.5 text-center font-semibold" title={c.label}>{c.short}</th>
                    ))}
                    <th className="border-b border-gray-100 px-4 py-2.5 text-center font-semibold">Score</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r: any) => (
                    <tr key={r.id} onClick={() => router.push(`/admin/employees/${r.id}?tab=Documents`)} className="group cursor-pointer">
                      <td className="sticky left-0 z-10 border-b border-gray-50 bg-white px-4 py-2 group-hover:bg-gray-50">
                        <div className="flex items-center gap-2.5">
                          <Avatar photo={r.photo} name={r.name} size={30} />
                          <div className="min-w-0">
                            <p className="max-w-[180px] truncate font-semibold text-gray-900">{r.name}</p>
                            <p className="max-w-[180px] truncate text-[11px] text-gray-400">{r.employeeId}{r.client ? ` · ${r.client}` : ''}</p>
                          </div>
                        </div>
                      </td>
                      {data.columns.map((c: any) => {
                        const cell = r.cells[c.key];
                        if (!cell) return <td key={c.key} className="border-b border-gray-50 px-1.5 py-1.5" />;
                        const st = DOC_STATE_STYLE[cell.state as DocState] || DOC_STATE_STYLE.missing;
                        return (
                          <td key={c.key} className="border-b border-gray-50 px-1.5 py-1.5 group-hover:bg-gray-50/50">
                            <div title={`${cell.label}: ${st.label}${cell.expiry ? ` — ${fmtDate(cell.expiry)}` : ''}${cell.mandatory ? '' : ' (optional)'}`}
                              className={`rounded-lg border px-1.5 py-1 text-center leading-tight ${st.cell} ${cell.mandatory ? '' : 'opacity-50'}`}>
                              <p className="text-[10px] font-bold">{cell.state === 'missing' ? (cell.mandatory ? 'Missing' : '—') : st.label}</p>
                              <p className="text-[10px]">{cell.expiry ? fmtDate(cell.expiry) : cell.state === 'missing' ? '' : 'No expiry'}</p>
                            </div>
                          </td>
                        );
                      })}
                      <td className="border-b border-gray-50 px-4 py-2 text-center group-hover:bg-gray-50"><ComplianceBadge score={r.score} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : tab === 'Renewals queue' ? (
        <Card bodyClass="p-0">
          {data.queue.length === 0 ? (
            <div className="p-6"><Empty icon={RefreshCw} title="Nothing due for renewal" hint="Items expiring within 90 days, already expired, or under renewal appear here." /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-sm">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50 text-left text-[11px] uppercase tracking-wide text-gray-500">
                    <th className="px-5 py-2.5 font-semibold">Employee</th>
                    <th className="px-3 py-2.5 font-semibold">Client</th>
                    <th className="px-3 py-2.5 font-semibold">Document</th>
                    <th className="px-3 py-2.5 font-semibold">Number</th>
                    <th className="px-3 py-2.5 font-semibold">Expiry</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    {canEdit && <th className="px-5 py-2.5 text-right font-semibold">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {data.queue.map((q: any) => (
                    <tr key={`${q.employeeId}-${q.key}`} className="hover:bg-gray-50/60">
                      <td className="px-5 py-2.5">
                        <Link href={`/admin/employees/${q.employeeId}?tab=Documents`} className="font-semibold text-gray-900 hover:text-primary-500">{q.name}</Link>
                        <p className="text-[11px] text-gray-400">{q.employeeCode} · {q.designation}</p>
                      </td>
                      <td className="px-3 py-2.5 text-gray-600">{q.client || '—'}</td>
                      <td className="px-3 py-2.5 text-gray-800">
                        {q.label}
                        {!q.mandatory && <span className="ml-1 text-[10px] text-gray-400">(optional)</span>}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-gray-500">{q.number || '—'}</td>
                      <td className="px-3 py-2.5 text-gray-700">{fmtDate(q.expiry)}</td>
                      <td className="px-3 py-2.5"><DocStateChip state={q.state} daysLeft={q.daysLeft} /></td>
                      {canEdit && (
                        <td className="px-5 py-2.5">
                          <div className="flex justify-end gap-1.5">
                            {q.state !== 'renewal' && (
                              <button disabled={startRenewal.isPending} onClick={() => startRenewal.mutate({ employeeId: q.employeeId, key: q.key })}
                                className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-60">
                                {startRenewal.isPending && startRenewal.variables?.employeeId === q.employeeId && startRenewal.variables?.key === q.key ? <Spinner size={12} /> : <RefreshCw size={12} />} Mark renewing
                              </button>
                            )}
                            <button onClick={() => setRenewal({ employeeId: q.employeeId, name: q.name, key: q.key, label: q.label, docId: q.docId, expiry: q.expiry, number: q.number })}
                              className="inline-flex items-center gap-1 rounded-lg bg-primary-400 px-2.5 py-1 text-xs font-semibold text-white hover:bg-primary-500">
                              <Upload size={12} /> Upload renewed
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <ComplianceSettings canEdit={can('employees', 'edit')} />
      )}
      </LoadingOverlay>

      <HrRenewalModal target={renewal} onClose={() => setRenewal(null)} onDone={() => qc.invalidateQueries({ queryKey: ['hr-compliance'] })} />
    </div>
  );
}

function ComplianceSettings({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['hr-compliance-settings'],
    queryFn: () => api.get('/hr/compliance/settings').then((r) => r.data),
  });
  const [md, setMd] = useState<Record<string, string[]>>({ OUTSOURCED: [], INTERNAL: [] });
  const [days, setDays] = useState(30);
  useEffect(() => {
    if (data) { setMd({ OUTSOURCED: data.mandatoryDocuments.OUTSOURCED || [], INTERNAL: data.mandatoryDocuments.INTERNAL || [] }); setDays(data.expiringDays); }
  }, [data]);

  const save = useMutation({
    mutationFn: () => api.put('/hr/compliance/settings', { mandatoryDocuments: md, expiringDays: days }),
    onSuccess: () => {
      toast.success('Compliance settings saved');
      qc.invalidateQueries({ queryKey: ['hr-compliance-settings'] });
      qc.invalidateQueries({ queryKey: ['hr-compliance'] });
    },
    onError: (e: any) => toast.error(errMsg(e, 'Could not save')),
  });

  if (isLoading || !data) return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-3" aria-busy>
      <TableSkeleton rows={8} cols={3} className="lg:col-span-2" />
      <Skeleton className="h-40 rounded-2xl" />
    </div>
  );
  const toggle = (type: string, key: string) =>
    setMd((m) => ({ ...m, [type]: m[type].includes(key) ? m[type].filter((k) => k !== key) : [...m[type], key] }));

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
      <Card title="Mandatory documents" icon={Settings2} className="lg:col-span-2">
        <p className="mb-4 text-xs text-gray-500">
          The compliance score is the share of these documents that are on file and in date (an expired document counts as missing).
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left text-[11px] uppercase tracking-wide text-gray-400">
                <th className="py-2 font-semibold">Document</th>
                <th className="py-2 text-center font-semibold">Outsourced staff</th>
                <th className="py-2 text-center font-semibold">Internal staff</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {data.documents.map((d: any) => (
                <tr key={d.key}>
                  <td className="py-2.5 text-gray-800">{d.label}</td>
                  {['OUTSOURCED', 'INTERNAL'].map((t) => (
                    <td key={t} className="py-2.5 text-center">
                      <input type="checkbox" disabled={!canEdit} checked={md[t]?.includes(d.key) || false} onChange={() => toggle(t, d.key)}
                        className="h-4 w-4 rounded border-gray-300 text-primary-500 focus:ring-primary-400" />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="space-y-5">
        <Card title="Expiry warning" icon={Clock}>
          <label className="mb-1 block text-xs font-semibold text-gray-600">Flag as “expiring” within (days)</label>
          <input type="number" min={1} max={365} value={days} disabled={!canEdit} onChange={(e) => setDays(Number(e.target.value) || 30)} className={inputSm} />
          {canEdit && (
            <button onClick={() => save.mutate()} disabled={save.isPending} className={`${btn.primary} mt-4 w-full justify-center`}>
              {save.isPending && <Spinner size={14} onDark />}{save.isPending ? 'Saving…' : 'Save settings'}
            </button>
          )}
        </Card>
        <div className="rounded-2xl border border-amber-100 bg-amber-50/60 p-4 text-xs leading-relaxed text-amber-900">
          <p className="mb-1 font-bold">UAE defaults</p>
          <p><span className="font-semibold">Outsourced:</span> passport, residence visa, Emirates ID, labour card / work permit, health insurance, employment contract.</p>
          <p className="mt-1"><span className="font-semibold">Internal:</span> passport, residence visa, Emirates ID, employment contract.</p>
          <p className="mt-2 text-amber-800/80">Dubai requires health insurance for every sponsored employee; MOHRE requires a valid work permit and registered contract.</p>
        </div>
      </div>
    </div>
  );
}
