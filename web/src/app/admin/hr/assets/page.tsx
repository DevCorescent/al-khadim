'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Package, Wallet, AlertTriangle, Undo2, Download, Search, Trash2, CheckCircle2, Info } from 'lucide-react';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import Modal from '@/components/admin/Modal';
import { LoadingOverlay, Spinner, StatSkeleton, TableSkeleton } from '@/components/ui/Loaders';
import {
  ASSET_TYPES, Card, Empty, Kpi, btn, dateInput, downloadAuthed, errMsg, fmtDate, fullName, humanize, inputSm, money,
} from '@/components/admin/hr/EmployeeUi';

const STATES = [
  { value: '', label: 'All' },
  { value: 'issued', label: 'Issued' },
  { value: 'overdue', label: 'Overdue returns' },
  { value: 'returned', label: 'Returned' },
];

export default function AssetsRegisterPage() {
  const qc = useQueryClient();
  const can = useCan();
  const canEdit = can('employees', 'edit');
  const [state, setState] = useState('');
  const [type, setType] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [returning, setReturning] = useState<any>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const params = Object.fromEntries(Object.entries({ state, type, search }).filter(([, v]) => v));
  const { data, isLoading, error, isPlaceholderData } = useQuery({
    queryKey: ['hr-assets', params],
    queryFn: () => api.get('/hr/assets', { params }).then((r) => r.data),
    placeholderData: keepPreviousData,
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ['hr-assets'] });
  const markReturned = useMutation({
    mutationFn: (v: { id: string; returnedAt: string; condition: string }) => api.post(`/hr/assets/${v.id}/return`, v),
    onSuccess: () => { toast.success('Asset marked as returned'); setReturning(null); invalidate(); },
    onError: (e: any) => toast.error(errMsg(e, 'Could not update')),
  });
  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/hr/assets/${id}`),
    onSuccess: () => { toast.success('Asset record deleted'); invalidate(); },
    onError: (e: any) => toast.error(errMsg(e, 'Could not delete')),
  });

  const stats = data?.stats;
  const rows: any[] = data?.data || [];

  return (
    <div className="min-h-full bg-gray-50 px-4 py-5 sm:px-6">
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex items-center gap-1.5 text-xs text-gray-400">
            <Link href="/admin/hr" className="hover:text-gray-600">HR</Link><span>/</span><span className="text-gray-600">Assets register</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-gray-900">Assets register</h1>
          <p className="mt-0.5 text-sm text-gray-500">Laptops, phones, SIMs, PPE, vehicles and accommodation issued to staff.</p>
        </div>
        <button data-tour="assets-export" disabled={exporting} onClick={() => { setExporting(true); downloadAuthed('/hr/assets', 'assets.csv', { ...params, format: 'csv' }).finally(() => setExporting(false)); }} className={btn.ghost}>
          {exporting ? <Spinner size={14} /> : <Download size={14} />} Export CSV
        </button>
      </div>

      {isLoading && <StatSkeleton className="mb-4" />}
      {stats && (
        <div data-tour="assets-kpis" className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Issued items" value={stats.issued} icon={Package} onClick={() => setState('issued')} active={state === 'issued'} />
          <Kpi label="Issued value" value={money(stats.issuedValue)} icon={Wallet} tone="gold" />
          <Kpi label="Overdue returns" value={stats.overdue} sub={`${money(stats.overdueValue)} with exited staff`} icon={AlertTriangle}
            tone={stats.overdue ? 'red' : 'slate'} onClick={() => setState('overdue')} active={state === 'overdue'} />
          <Kpi label="Returned" value={stats.returned} icon={CheckCircle2} tone="green" onClick={() => setState('returned')} active={state === 'returned'} />
        </div>
      )}

      {stats && Object.keys(stats.byType).length > 0 && (
        <div className="mb-4 flex flex-wrap gap-1.5">
          {Object.entries(stats.byType as Record<string, { count: number; value: number }>).map(([t, v]) => (
            <button key={t} onClick={() => setType(type === t ? '' : t)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${type === t ? 'border-primary-300 bg-primary-50 text-primary-600' : 'border-gray-200 bg-white text-gray-600 hover:border-primary-200'}`}>
              {humanize(t)} <span className="text-gray-400">{v.count}</span>{v.value ? <span className="text-amber-700">· {money(v.value)}</span> : null}
            </button>
          ))}
        </div>
      )}

      <div data-tour="assets-filters" className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex gap-0.5 rounded-xl bg-white p-0.5 ring-1 ring-gray-100">
          {STATES.map((s) => (
            <button key={s.value} onClick={() => setState(s.value)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${state === s.value ? 'bg-primary-400 text-white' : 'text-gray-500 hover:text-gray-900'}`}>
              {s.label}
            </button>
          ))}
        </div>
        <select value={type} onChange={(e) => setType(e.target.value)} className={`${inputSm} w-40`}>
          <option value="">All types</option>
          {ASSET_TYPES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}
        </select>
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Asset, serial or employee…" className={`${inputSm} w-60 pl-8`} />
        </div>
        <p className="ml-auto flex items-center gap-1.5 text-xs text-gray-400">
          <Info size={13} /> Issue assets from the employee&apos;s page — <Link href="/admin/employees" className="font-semibold text-primary-500 hover:underline">Employees</Link>
        </p>
      </div>

      {isLoading ? <TableSkeleton rows={7} cols={7} /> : error ? (
        <div className="p-8 text-sm text-red-500">Failed to load assets.</div>
      ) : rows.length === 0 ? (
        <Empty icon={Package} title="No assets found" hint="Assets issued to employees appear here." />
      ) : (
        <LoadingOverlay show={isPlaceholderData}>
        <Card bodyClass="p-0">
          <div data-tour="assets-table" className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50 text-left text-[11px] uppercase tracking-wide text-gray-500">
                  <th className="px-5 py-2.5 font-semibold">Employee</th>
                  <th className="px-3 py-2.5 font-semibold">Type</th>
                  <th className="px-3 py-2.5 font-semibold">Asset</th>
                  <th className="px-3 py-2.5 font-semibold">Serial no.</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Value</th>
                  <th className="px-3 py-2.5 font-semibold">Issued</th>
                  <th className="px-3 py-2.5 font-semibold">Returned</th>
                  {canEdit && <th className="px-5 py-2.5 text-right font-semibold">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {rows.map((a) => (
                  <tr key={a.id} className={a.overdue ? 'bg-red-50/40' : 'hover:bg-gray-50/60'}>
                    <td className="px-5 py-2.5">
                      <Link href={`/admin/employees/${a.employee.id}?tab=Assets`} className="font-semibold text-gray-900 hover:text-primary-500">{fullName(a.employee)}</Link>
                      <p className="text-[11px] text-gray-400">{a.employee.employeeId} · {humanize(a.employee.status)}</p>
                    </td>
                    <td className="px-3 py-2.5 text-gray-600">{humanize(a.type)}</td>
                    <td className="px-3 py-2.5 font-medium text-gray-900">
                      {a.name}
                      {a.overdue && <span className="ml-2 rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">Overdue</span>}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs text-gray-500">{a.serialNo || '—'}</td>
                    <td className="px-3 py-2.5 text-right text-gray-700">{a.value ? money(a.value) : '—'}</td>
                    <td className="px-3 py-2.5 text-gray-600">{fmtDate(a.assignedAt)}</td>
                    <td className="px-3 py-2.5 text-gray-600">
                      {a.returnedAt ? <>{fmtDate(a.returnedAt)}{a.condition && <p className="text-[11px] text-gray-400">{a.condition}</p>}</> : <span className="text-xs font-semibold text-amber-700">With employee</span>}
                    </td>
                    {canEdit && (
                      <td className="px-5 py-2.5">
                        <div className="flex justify-end gap-1">
                          {!a.returnedAt && (
                            <button onClick={() => setReturning(a)} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-50">
                              <Undo2 size={12} /> Return
                            </button>
                          )}
                          <button disabled={del.isPending && del.variables === a.id} onClick={() => { if (confirm(`Delete the record for ${a.name}?`)) del.mutate(a.id); }} className={btn.icon} title="Delete">
                            {del.isPending && del.variables === a.id ? <Spinner size={14} /> : <Trash2 size={14} />}
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        </LoadingOverlay>
      )}

      <Modal isOpen={!!returning} onClose={() => setReturning(null)} title={`Return ${returning?.name || 'asset'}`} size="sm">
        {returning && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              markReturned.mutate({ id: returning.id, returnedAt: String(fd.get('returnedAt') || ''), condition: String(fd.get('condition') || '') });
            }}
            className="space-y-3"
          >
            <p className="text-xs text-gray-500">Issued to {fullName(returning.employee)} on {fmtDate(returning.assignedAt)}.</p>
            <div>
              <label className="mb-1 block text-xs font-semibold text-gray-600">Returned on</label>
              <input name="returnedAt" type="date" defaultValue={dateInput(new Date())} className={inputSm} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-gray-600">Condition</label>
              <select name="condition" className={inputSm} defaultValue="Good">
                {['Good', 'Fair', 'Damaged', 'Lost'].map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setReturning(null)} className={btn.ghost}>Cancel</button>
              <button type="submit" disabled={markReturned.isPending} className={btn.primary}>{markReturned.isPending && <Spinner size={14} onDark />}{markReturned.isPending ? 'Saving…' : 'Mark returned'}</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
