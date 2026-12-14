'use client';
import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  ArrowDownWideNarrow, ArrowUpNarrowWide, ChevronLeft, ChevronRight, Download, LayoutDashboard, Plus, Search, ShieldCheck,
  Upload, Users, X,
} from 'lucide-react';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import ImportCSVModal from '@/components/admin/ImportCSVModal';
import { LoadingOverlay, PageSkeleton, Skeleton, Spinner } from '@/components/ui/Loaders';
import {
  Avatar, ComplianceBadge, DocStateChip, EMPLOYEE_STATUSES, Empty, StatusPill, TypePill, btn, errMsg, fmtDate, fullName, humanize, inputSm, saveCsv,
  type DocState,
} from '@/components/admin/hr/EmployeeUi';

const LIMIT = 25;
const TABS = [
  { key: 'active', label: 'Active', status: 'ACTIVE,ON_LEAVE' },
  { key: 'inactive', label: 'Inactive', status: 'INACTIVE' },
  { key: 'exited', label: 'Exited', status: 'TERMINATED,RESIGNED' },
  { key: 'all', label: 'All', status: '' },
];
const SORTS = [
  { value: 'createdAt', label: 'Recently added' },
  { value: 'name', label: 'Name' },
  { value: 'code', label: 'Employee code' },
  { value: 'joiningDate', label: 'Joining date' },
  { value: 'compliance', label: 'Compliance score' },
  { value: 'nextExpiry', label: 'Next expiry' },
];
const DOC_STATES = [
  { value: 'expired', label: 'Any expired' },
  { value: 'expiring', label: 'Expiring ≤ 30 days' },
  { value: 'missing', label: 'Missing mandatory' },
  { value: 'compliant', label: 'Fully compliant' },
];
const FILTER_KEYS = ['tab', 'search', 'employmentType', 'clientId', 'department', 'nationality', 'docState', 'sort', 'dir', 'page'];

const IMPORT_FIELDS = [
  { key: 'employeeId', label: 'Employee ID', required: true },
  { key: 'firstName', label: 'First Name', required: true },
  { key: 'lastName', label: 'Last Name', required: true },
  { key: 'email', label: 'Email', required: true },
  { key: 'phone', label: 'Phone', required: true },
  { key: 'designation', label: 'Designation', required: true },
  { key: 'department', label: 'Department' },
  { key: 'basicSalary', label: 'Basic Salary', required: true },
  { key: 'joiningDate', label: 'Joining Date', required: true },
  { key: 'nationality', label: 'Nationality' },
  { key: 'passportNo', label: 'Passport No' },
  { key: 'visaNo', label: 'Visa No' },
  { key: 'emiratesId', label: 'Emirates ID' },
];

function nextExpiryState(days?: number | null): DocState {
  if (days === null || days === undefined) return 'valid';
  if (days < 0) return 'expired';
  if (days <= 30) return 'expiring';
  return 'valid';
}

function csvRows(rows: any[]) {
  return rows.map((r) => [
    r.employeeId, fullName(r), r.email, r.phone, r.designation, r.department, r.employmentType, r.assignment?.clientName || '',
    r.assignment?.siteLocation || '', r.status, r.compliance?.score, r.compliance?.expired, r.compliance?.missing,
    r.compliance?.nextExpiry ? `${r.compliance.nextExpiry.label} ${String(r.compliance.nextExpiry.date).slice(0, 10)}` : '',
    r.joiningDate ? String(r.joiningDate).slice(0, 10) : '', r.nationality, r.basicSalary,
  ]);
}
const CSV_HEADER = ['Code', 'Name', 'Email', 'Phone', 'Designation', 'Department', 'Type', 'Client', 'Site', 'Status', 'Compliance %', 'Expired', 'Missing', 'Next expiry', 'Joined', 'Nationality', 'Basic salary'];

function EmployeesList() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const qc = useQueryClient();
  const can = useCan();
  const canCreate = can('employees', 'create');
  const canEdit = can('employees', 'edit');

  const f = useMemo(() => {
    const o: Record<string, string> = {};
    for (const k of FILTER_KEYS) o[k] = sp.get(k) || '';
    if (!o.tab) o.tab = sp.get('status') ? 'custom' : 'active';
    if (!o.sort) o.sort = 'createdAt';
    return o;
  }, [sp]);
  const page = Math.max(1, Number(f.page) || 1);

  const update = (patch: Record<string, string>, resetPage = true) => {
    const params = new URLSearchParams(sp.toString());
    for (const [k, val] of Object.entries(patch)) {
      if (val) params.set(k, val); else params.delete(k);
    }
    if (resetPage && !('page' in patch)) params.delete('page');
    if ('tab' in patch) params.delete('status');
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  // Debounced search.
  const [searchInput, setSearchInput] = useState(f.search);
  useEffect(() => { setSearchInput(f.search); }, [f.search]);
  useEffect(() => {
    const t = setTimeout(() => { if (searchInput !== f.search) update({ search: searchInput }); }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  const status = f.tab === 'custom' ? sp.get('status') || '' : TABS.find((t) => t.key === f.tab)?.status ?? '';
  const params = {
    status: status || undefined, search: f.search || undefined, employmentType: f.employmentType || undefined, clientId: f.clientId || undefined,
    department: f.department || undefined, nationality: f.nationality || undefined, docState: f.docState || undefined,
    sort: f.sort, dir: f.dir || undefined,
  };

  const { data, isLoading, isPlaceholderData } = useQuery({
    queryKey: ['employees', params, page],
    queryFn: () => api.get('/employees', { params: { ...params, page, limit: LIMIT } }).then((r) => r.data),
    placeholderData: (prev) => prev,
  });
  const { data: options } = useQuery({
    queryKey: ['employee-options'],
    queryFn: () => api.get('/employees/options').then((r) => r.data),
    staleTime: 60_000,
  });

  const rows: any[] = data?.data || [];
  const total: number = data?.total || 0;
  const pages = Math.max(1, Math.ceil(total / LIMIT));

  const [selected, setSelected] = useState<Record<string, any>>({});
  const selectedIds = Object.keys(selected);
  const allOnPage = rows.length > 0 && rows.every((r) => selected[r.id]);
  const toggle = (r: any) => setSelected((p) => { const n = { ...p }; if (n[r.id]) delete n[r.id]; else n[r.id] = r; return n; });
  const togglePage = () => setSelected((p) => {
    const n = { ...p };
    if (allOnPage) rows.forEach((r) => delete n[r.id]); else rows.forEach((r) => { n[r.id] = r; });
    return n;
  });

  const [bulkStatus, setBulkStatus] = useState('');
  const bulk = useMutation({
    mutationFn: (s: string) => api.post('/employees/bulk', { ids: selectedIds, action: 'status', status: s }).then((r) => r.data),
    onSuccess: (r) => {
      toast.success(`${r.changed} employee${r.changed === 1 ? '' : 's'} updated`);
      setSelected({}); setBulkStatus('');
      qc.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (e) => toast.error(errMsg(e, 'Bulk update failed')),
  });

  const [exporting, setExporting] = useState(false);
  async function exportAll() {
    setExporting(true);
    try {
      const { data: all } = await api.get('/employees', { params: { ...params, page: 1, limit: 1000 } });
      saveCsv(`employees-${new Date().toISOString().slice(0, 10)}.csv`, CSV_HEADER, csvRows(all.data || []));
    } catch (e) {
      toast.error(errMsg(e, 'Export failed'));
    } finally { setExporting(false); }
  }

  const [importOpen, setImportOpen] = useState(false);
  const activeFilters = ['search', 'employmentType', 'clientId', 'department', 'nationality', 'docState'].filter((k) => f[k]);

  return (
    <div className="min-h-full bg-gray-50">
      {/* Header */}
      <div className="border-b border-gray-100 bg-white px-4 py-4 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-400 to-primary-600 text-white shadow-sm"><Users size={20} /></span>
            <div>
              <h1 className="text-xl font-bold text-gray-900">Employees</h1>
              <p className="text-xs text-gray-400">{isLoading ? 'Loading…' : `${total.toLocaleString()} matching · records, compliance & assignments`}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/admin/hr" className={btn.ghost}><LayoutDashboard size={14} /> HR dashboard</Link>
            <Link href="/admin/hr/compliance" className={btn.ghost}><ShieldCheck size={14} /> Compliance</Link>
            {canCreate && <button data-tour="employees-import" onClick={() => setImportOpen(true)} className={btn.ghost}><Upload size={14} /> Import</button>}
            <button data-tour="employees-export" onClick={exportAll} disabled={exporting} className={btn.ghost}>{exporting ? <Spinner size={14} /> : <Download size={14} />} {exporting ? 'Exporting…' : 'Export CSV'}</button>
            {canCreate && <Link data-tour="employees-new" href="/admin/employees/new" className={btn.primary}><Plus size={14} /> Add employee</Link>}
          </div>
        </div>

        <div data-tour="employees-tabs" className="mt-4 flex gap-0.5 overflow-x-auto">
          {TABS.map((t) => (
            <button key={t.key} onClick={() => update({ tab: t.key === 'active' ? '' : t.key })}
              className={`whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition ${f.tab === t.key ? 'bg-primary-400 text-white shadow-sm' : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900'}`}>
              {t.label}
            </button>
          ))}
          {f.tab === 'custom' && <span className="whitespace-nowrap rounded-xl bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-700">{humanize(sp.get('status'))}</span>}
        </div>
      </div>

      <div className="space-y-4 p-4 sm:p-6">
        {/* Filters */}
        <div data-tour="employees-filters" className="rounded-2xl border border-gray-100 bg-white p-3 shadow-sm">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
            <div className="relative sm:col-span-2">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input data-tour="employees-search" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Name, code, email, passport, EID…" className={`${inputSm} pl-8`} />
            </div>
            <select value={f.employmentType} onChange={(e) => update({ employmentType: e.target.value })} className={inputSm}>
              <option value="">All types</option>
              <option value="OUTSOURCED">Outsourced</option>
              <option value="INTERNAL">Internal</option>
            </select>
            <select value={f.clientId} onChange={(e) => update({ clientId: e.target.value })} className={inputSm}>
              <option value="">All clients</option>
              {(options?.clients || []).map((c: any) => <option key={c.id} value={c.id}>{c.companyName}</option>)}
            </select>
            <select value={f.department} onChange={(e) => update({ department: e.target.value })} className={inputSm}>
              <option value="">All departments</option>
              {(options?.departments || []).map((d: string) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select value={f.nationality} onChange={(e) => update({ nationality: e.target.value })} className={inputSm}>
              <option value="">All nationalities</option>
              {(options?.nationalities || []).map((d: string) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select value={f.docState} onChange={(e) => update({ docState: e.target.value })}
              className={`${inputSm} ${f.docState ? 'border-amber-300 bg-amber-50' : ''}`}>
              <option value="">Any document state</option>
              {DOC_STATES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
            </select>
            <div className="flex gap-1.5">
              <select value={f.sort} onChange={(e) => update({ sort: e.target.value, dir: '' })} className={inputSm}>
                {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
              <button title="Toggle sort direction" className={`${btn.icon} shrink-0 border border-gray-200 !h-[38px] !w-[38px]`}
                onClick={() => {
                  const currentDesc = f.dir ? f.dir === 'desc' : f.sort === 'createdAt';
                  update({ dir: currentDesc ? 'asc' : 'desc' });
                }}>
                {(f.dir ? f.dir === 'desc' : f.sort === 'createdAt') ? <ArrowDownWideNarrow size={15} /> : <ArrowUpNarrowWide size={15} />}
              </button>
            </div>
          </div>
          {activeFilters.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {activeFilters.map((k) => {
                let label = f[k];
                if (k === 'clientId') label = options?.clients?.find((c: any) => c.id === f[k])?.companyName || 'Client';
                if (k === 'docState') label = DOC_STATES.find((d) => d.value === f[k])?.label || f[k];
                if (k === 'employmentType') label = humanize(f[k]);
                return (
                  <button key={k} onClick={() => update({ [k]: '' })} className="inline-flex items-center gap-1 rounded-full bg-primary-50 px-2.5 py-1 text-[11px] font-semibold text-primary-600 hover:bg-primary-100">
                    {label} <X size={11} />
                  </button>
                );
              })}
              <button onClick={() => update(Object.fromEntries(activeFilters.map((k) => [k, ''])))} className="text-[11px] font-semibold text-gray-400 hover:text-gray-700">Clear all</button>
            </div>
          )}
        </div>

        {/* Bulk bar */}
        {selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5">
            <span className="text-sm font-semibold text-amber-800">{selectedIds.length} selected</span>
            <button onClick={() => setSelected({})} className="text-xs font-semibold text-amber-700 hover:underline">Clear</button>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {canEdit && (
                <>
                  <select value={bulkStatus} onChange={(e) => setBulkStatus(e.target.value)} className={`${inputSm} !w-auto`}>
                    <option value="">Change status to…</option>
                    {EMPLOYEE_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
                  </select>
                  <button disabled={!bulkStatus || bulk.isPending} className={btn.primary}
                    onClick={() => {
                      if (['TERMINATED', 'RESIGNED'].includes(bulkStatus) && !confirm('Exits normally go through offboarding (gratuity, assets, settlement). Change status anyway?')) return;
                      bulk.mutate(bulkStatus);
                    }}>
                    {bulk.isPending && <Spinner size={14} onDark />}{bulk.isPending ? 'Applying…' : 'Apply'}
                  </button>
                </>
              )}
              <button className={btn.ghost} onClick={() => saveCsv(`employees-selected-${new Date().toISOString().slice(0, 10)}.csv`, CSV_HEADER, csvRows(Object.values(selected)))}>
                <Download size={14} /> Export selected
              </button>
            </div>
          </div>
        )}

        <LoadingOverlay show={isPlaceholderData}>
        {/* Table (md+) */}
        <div data-tour="employees-table" className="hidden overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm md:block">
          <div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50/70 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                  <th className="w-10 px-4 py-3"><input type="checkbox" checked={allOnPage} onChange={togglePage} className="rounded border-gray-300" /></th>
                  <th className="px-3 py-3">Employee</th>
                  <th className="hidden lg:table-cell px-3 py-3">Designation</th>
                  <th className="hidden 2xl:table-cell px-3 py-3">Client / site</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3">Compliance</th>
                  <th className="hidden xl:table-cell px-3 py-3">Next expiry</th>
                  <th className="hidden 2xl:table-cell px-3 py-3">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {isLoading && Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}><td colSpan={8} className="px-4 py-3">
                    <div className="flex items-center gap-3"><Skeleton className="h-9 w-9 shrink-0 rounded-xl" /><div className="flex-1 space-y-1.5"><Skeleton className="h-3 w-1/3" /><Skeleton className="h-2.5 w-1/4" /></div><Skeleton className="h-5 w-16 rounded-full" /><Skeleton className="h-5 w-12 rounded-full" /></div>
                  </td></tr>
                ))}
                {!isLoading && rows.map((r) => {
                  const name = fullName(r);
                  const ne = r.compliance?.nextExpiry;
                  return (
                    <tr key={r.id} onClick={() => router.push(`/admin/employees/${r.id}`)}
                      className={`cursor-pointer transition hover:bg-amber-50/40 ${selected[r.id] ? 'bg-primary-50/40' : ''}`}>
                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={!!selected[r.id]} onChange={() => toggle(r)} className="rounded border-gray-300" />
                      </td>
                      <td className="w-full max-w-0 px-3 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar photo={r.photo} name={name} size={36} />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-gray-900" title={name}>{name}</p>
                            <p className="truncate text-[11px] text-gray-400"><span className="font-mono">{r.employeeId}</span> · {r.email}</p>
                            <p className="2xl:hidden truncate text-[11px] text-gray-500">
                              <span className="lg:hidden">{r.designation}{r.department ? ` (${r.department})` : ''} · </span>
                              {r.assignment ? `${r.assignment.clientName}${r.assignment.siteLocation ? ` · ${r.assignment.siteLocation}` : ''}` : r.employmentType === 'INTERNAL' ? 'Internal' : 'Unassigned'}
                              {' · '}joined {fmtDate(r.joiningDate)}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="hidden lg:table-cell max-w-[200px] px-3 py-3">
                        <p className="truncate text-gray-800" title={r.designation}>{r.designation}</p>
                        <p className="truncate text-[11px] text-gray-400">{r.department || '—'}</p>
                      </td>
                      <td className="hidden 2xl:table-cell px-3 py-3">
                        {r.assignment ? (
                          <>
                            <p className="max-w-[180px] truncate text-gray-800">{r.assignment.clientName}</p>
                            <p className="max-w-[180px] truncate text-[11px] text-gray-400">{r.assignment.siteLocation || 'Site not set'}</p>
                          </>
                        ) : <span className="text-[11px] text-gray-300">{r.employmentType === 'INTERNAL' ? 'Internal' : 'Unassigned'}</span>}
                        <div className="mt-1"><TypePill type={r.employmentType} /></div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3"><StatusPill status={r.status} /><div className="2xl:hidden mt-1"><TypePill type={r.employmentType} /></div></td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <ComplianceBadge score={r.compliance?.score} />
                        {(r.compliance?.expired > 0 || r.compliance?.missing > 0) && (
                          <p className="mt-1 text-[10px] font-semibold text-red-600">
                            {[r.compliance.expired > 0 && `${r.compliance.expired} expired`, r.compliance.missing > 0 && `${r.compliance.missing} missing`].filter(Boolean).join(' · ')}
                          </p>
                        )}
                        {ne && (
                          <p className="xl:hidden mt-1 text-[10px] text-gray-500" title={`${ne.label} · ${fmtDate(ne.date)}`}>
                            <span className="font-semibold text-gray-600">{ne.label}</span> · {fmtDate(ne.date)}
                          </p>
                        )}
                      </td>
                      <td className="hidden xl:table-cell px-3 py-3">
                        {ne ? (
                          <div>
                            <p className="text-[12px] font-semibold text-gray-700">{ne.label}</p>
                            <div className="flex items-center gap-1.5"><span className="text-[11px] text-gray-400">{fmtDate(ne.date)}</span>
                              <DocStateChip state={nextExpiryState(ne.daysLeft)} daysLeft={ne.daysLeft} /></div>
                          </div>
                        ) : <span className="text-gray-300">—</span>}
                      </td>
                      <td className="hidden 2xl:table-cell whitespace-nowrap px-3 py-3 text-[12px] text-gray-500">{fmtDate(r.joiningDate)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!isLoading && !rows.length && (
            <div className="p-6"><Empty icon={Users} title="No employees match these filters" hint="Try clearing a filter or switching the status tab." /></div>
          )}
        </div>

        {/* Cards (mobile) */}
        <div data-tour="employees-table" className="space-y-2 md:hidden">
          {isLoading && Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex gap-3 rounded-2xl border border-gray-100 bg-white p-3">
              <Skeleton className="h-[42px] w-[42px] shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1 space-y-2"><Skeleton className="h-3 w-2/3" /><Skeleton className="h-2.5 w-1/2" /><Skeleton className="h-4 w-24 rounded-full" /></div>
            </div>
          ))}
          {!isLoading && !rows.length && <Empty icon={Users} title="No employees match these filters" />}
          {rows.map((r) => {
            const name = fullName(r);
            const ne = r.compliance?.nextExpiry;
            return (
              <div key={r.id} onClick={() => router.push(`/admin/employees/${r.id}`)}
                className="flex gap-3 rounded-2xl border border-gray-100 bg-white p-3 shadow-sm active:bg-gray-50">
                <div onClick={(e) => e.stopPropagation()} className="pt-1">
                  <input type="checkbox" checked={!!selected[r.id]} onChange={() => toggle(r)} className="rounded border-gray-300" />
                </div>
                <Avatar photo={r.photo} name={name} size={42} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-gray-900">{name}</p>
                      <p className="truncate text-[11px] text-gray-400"><span className="font-mono">{r.employeeId}</span> · {r.designation}</p>
                    </div>
                    <ComplianceBadge score={r.compliance?.score} />
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <StatusPill status={r.status} />
                    <TypePill type={r.employmentType} />
                    {r.assignment && <span className="truncate text-[11px] text-gray-500">{r.assignment.clientName}</span>}
                  </div>
                  {ne && (
                    <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-gray-500">{ne.label} · {fmtDate(ne.date)} <DocStateChip state={nextExpiryState(ne.daysLeft)} daysLeft={ne.daysLeft} /></p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        </LoadingOverlay>

        {/* Pagination */}
        {total > LIMIT && (
          <div className="flex items-center justify-between text-sm">
            <p className="text-xs text-gray-400">Showing {(page - 1) * LIMIT + 1}–{Math.min(page * LIMIT, total)} of {total}</p>
            <div className="flex items-center gap-1">
              <button disabled={page <= 1} onClick={() => update({ page: String(page - 1) }, false)} className={`${btn.icon} border border-gray-200 bg-white disabled:opacity-40`}><ChevronLeft size={15} /></button>
              <span className="px-2 text-xs font-semibold text-gray-600">Page {page} / {pages}</span>
              <button disabled={page >= pages} onClick={() => update({ page: String(page + 1) }, false)} className={`${btn.icon} border border-gray-200 bg-white disabled:opacity-40`}><ChevronRight size={15} /></button>
            </div>
          </div>
        )}
      </div>

      <ImportCSVModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import employees"
        endpoint="/employees"
        fields={IMPORT_FIELDS}
        onDone={() => qc.invalidateQueries({ queryKey: ['employees'] })}
      />
    </div>
  );
}

export default function EmployeesPage() {
  return (
    <Suspense fallback={<div className="px-4 py-5 sm:px-6"><PageSkeleton variant="list" /></div>}>
      <EmployeesList />
    </Suspense>
  );
}
