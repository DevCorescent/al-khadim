'use client';
/**
 * Super Admin → Audit logs. Every mutation, sign-in, permission denial, export and
 * background job (written by src/server/audit). Deep links:
 *   /admin/audit-logs?entity=Invoice&entityId=<id>   history of one record
 *   /admin/audit-logs?userId=<id>&view=timeline       one person's timeline
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  Activity, AlertOctagon, ChevronLeft, ChevronRight, Download, History, List, RefreshCw, Search, Settings2,
  ShieldAlert, SlidersHorizontal, Users, X, XCircle, GitCommitVertical,
} from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { LoadingButton, StatSkeleton, TableSkeleton } from '@/components/ui/Loaders';
import AuditDrawer from './_components/AuditDrawer';
import {
  ACTOR_TYPES, ActorIcon, ModuleBadge, SeverityBadge, StatusPill, actionLabel, actorLabel, fullTime, moduleLabel, modelLabel, timeAgo,
  type AuditRow,
} from './_components/shared';

interface Filters {
  from: string; to: string; userId: string; actorType: string; module: string; action: string;
  status: string; severity: string; q: string; entity: string; entityId: string;
}
const EMPTY: Filters = { from: '', to: '', userId: '', actorType: '', module: '', action: '', status: '', severity: '', q: '', entity: '', entityId: '' };

interface Stats {
  today: number; failedToday: number; criticalToday: number; activeUsersToday: number; activeStaffToday: number;
  total: number; oldest: string | null; modules: string[]; actions: string[];
  users: { id: string; name: string; email: string; role: string; isActive: boolean }[];
}

const apiError = (e: any, fallback = 'Something went wrong') => e?.response?.data?.error || fallback;
const todayIso = () => new Date().toISOString().slice(0, 10);

function useDebounced<T>(value: T, ms = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

const selectCls = 'w-full px-3 py-2 border border-gray-200 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary-400/15 focus:border-primary-300';

export default function AuditLogsPage() {
  const me = useAuth((s) => s.user);
  const qc = useQueryClient();
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize] = useState(25);
  const [view, setView] = useState<'list' | 'timeline'>('list');
  const [openId, setOpenId] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [userName, setUserName] = useState('');
  const q = useDebounced(search);

  // Deep links
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const init: Partial<Filters> = {};
    (Object.keys(EMPTY) as (keyof Filters)[]).forEach((k) => { const v = sp.get(k); if (v) init[k] = v; });
    if (Object.keys(init).length) setFilters((f) => ({ ...f, ...init }));
    if (init.q) setSearch(init.q);
    if (sp.get('view') === 'timeline') setView('timeline');
    if (sp.get('id')) setOpenId(sp.get('id'));
  }, []);

  const active = useMemo(() => ({ ...filters, q }), [filters, q]);
  useEffect(() => { setPage(1); }, [active]);

  const params = useMemo(() => {
    const p: Record<string, string | number> = { page, pageSize: view === 'timeline' ? 100 : pageSize };
    Object.entries(active).forEach(([k, v]) => { if (v) p[k] = v; });
    return p;
  }, [active, page, pageSize, view]);

  const stats = useQuery<Stats>({
    queryKey: ['audit-stats'],
    queryFn: () => api.get('/audit-logs/stats').then((r) => r.data),
    refetchInterval: 60_000,
    retry: false,
  });
  const list = useQuery<{ items: AuditRow[]; total: number; page: number; pages: number }>({
    queryKey: ['audit-logs', params],
    queryFn: () => api.get('/audit-logs', { params }).then((r) => r.data),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const needsMigration = (list.error as any)?.response?.data?.needsMigration || (stats.error as any)?.response?.data?.needsMigration;

  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const clearAll = () => { setFilters(EMPTY); setSearch(''); setUserName(''); };
  const activeCount = Object.entries(filters).filter(([k, v]) => v && !['entity', 'entityId'].includes(k)).length;

  const filterRecord = useCallback((entity: string, entityId: string) => {
    setOpenId(null); setFilters({ ...EMPTY, entity, entityId }); setSearch(''); setView('list');
  }, []);
  const filterUser = useCallback((actorId: string, name: string) => {
    setOpenId(null); setFilters({ ...EMPTY, userId: actorId }); setUserName(name); setSearch(''); setView('timeline');
  }, []);

  const [exporting, setExporting] = useState(false);
  const exportCsv = async () => {
    setExporting(true);
    try {
      const { page: _p, pageSize: _s, ...rest } = params;
      const res = await api.get('/audit-logs/export', { params: rest, responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url; a.download = `audit-log-${todayIso()}.csv`; a.click();
      URL.revokeObjectURL(url);
      toast.success('Export downloaded');
    } catch (e) {
      toast.error('Export failed');
    } finally { setExporting(false); }
  };

  const items = list.data?.items || [];
  const selectedUser = stats.data?.users.find((u) => u.id === filters.userId);
  const timelineName = selectedUser?.name || userName;

  if (me && me.role !== 'SUPER_ADMIN') {
    return <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center text-sm text-gray-500">Audit logs are only available to Super Admins.</div>;
  }

  return (
    <div className="space-y-5 pb-10">
      {/* Title */}
      <div className="flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8A6D42]">System</p>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Audit logs</h1>
          <p className="text-sm text-gray-500">Who did what, when — every change, sign-in, export and background job.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setShowSettings(true)} aria-label="Retention settings"
            className="px-3 py-2.5 border border-gray-200 bg-white text-gray-600 rounded-xl hover:bg-gray-50"><Settings2 size={15} /></button>
          <LoadingButton loading={exporting} loadingText="Exporting…" spinnerOnDark={false} onClick={exportCsv} data-tour="audit-export"
            className="flex-1 sm:flex-none px-4 py-2.5 border border-gray-200 bg-white text-gray-700 text-sm font-semibold rounded-xl hover:bg-gray-50">
            <Download size={15} /> Export CSV
          </LoadingButton>
        </div>
      </div>

      {needsMigration && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <b>Database update needed.</b> Run <code className="font-mono">npx prisma migrate deploy</code> and restart the server to see the full audit trail.
        </div>
      )}

      {/* KPIs */}
      <div data-tour="audit-kpis">
        {stats.isLoading ? <StatSkeleton count={4} /> : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Events today', value: stats.data?.today ?? 0, icon: Activity, onClick: () => { clearAll(); set({ from: todayIso() }); } },
              { label: 'Failed actions today', value: stats.data?.failedToday ?? 0, icon: XCircle, onClick: () => { clearAll(); set({ from: todayIso(), status: 'failed' }); } },
              { label: 'Critical today', value: stats.data?.criticalToday ?? 0, icon: ShieldAlert, onClick: () => { clearAll(); set({ from: todayIso(), severity: 'critical' }); } },
              { label: 'Active users today', value: stats.data?.activeUsersToday ?? 0, icon: Users, sub: stats.data ? `${stats.data.activeStaffToday} staff` : '' },
            ].map(({ label, value, icon: Icon, onClick, sub }, i) => (
              <button key={label} type="button" onClick={onClick} disabled={!onClick}
                className={`text-left rounded-2xl border p-4 flex items-center gap-3 transition-colors disabled:cursor-default ${i === 0 ? 'bg-primary-400 border-primary-400 text-white' : 'bg-white border-gray-200 hover:border-gray-300'}`}>
                <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${i === 0 ? 'bg-white/10 text-[#C3A16A]' : i === 2 && value ? 'bg-red-50 text-red-600' : 'bg-[#F7F5F0] text-primary-400'}`}><Icon size={18} /></span>
                <span className="min-w-0">
                  <span className={`block text-2xl font-bold tabular-nums ${i === 0 ? 'text-white' : 'text-gray-900'}`}>{value.toLocaleString()}</span>
                  <span className={`block text-xs font-medium truncate ${i === 0 ? 'text-white/70' : 'text-gray-500'}`}>{label}{sub ? ` · ${sub}` : ''}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Record / user context */}
      {filters.entity && filters.entityId && (
        <div className="rounded-2xl border border-[#C3A16A]/40 bg-[#F7F5F0] px-4 py-3 flex items-center gap-3 text-sm">
          <History size={16} className="text-[#8A6D42] shrink-0" />
          <p className="flex-1 min-w-0"><b>History of {modelLabel(filters.entity)}</b> <span className="text-gray-500 break-all">{filters.entityId}</span></p>
          <button onClick={() => set({ entity: '', entityId: '' })} className="text-xs font-semibold text-primary-400 hover:underline shrink-0">Show all</button>
        </div>
      )}

      {/* Filters */}
      <div data-tour="audit-filters" className="rounded-2xl border border-gray-200 bg-white p-3 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search summary, person, email, IP, record id…" data-tour="audit-search"
              className="w-full pl-9 pr-8 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/15 focus:border-primary-300" />
            {search && <button onClick={() => setSearch('')} aria-label="Clear search" className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400"><X size={14} /></button>}
          </div>
          <div className="flex gap-2">
            <button onClick={() => setShowFilters((s) => !s)}
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl border text-sm font-semibold ${showFilters || activeCount ? 'border-primary-400 text-primary-400 bg-primary-400/5' : 'border-gray-200 text-gray-600'}`}>
              <SlidersHorizontal size={15} /> Filters{activeCount ? ` (${activeCount})` : ''}
            </button>
            <div data-tour="audit-view" className="flex rounded-xl border border-gray-200 p-0.5 bg-gray-50">
              {([['list', List, 'List'], ['timeline', GitCommitVertical, 'Timeline']] as const).map(([k, Icon, label]) => (
                <button key={k} onClick={() => setView(k)} aria-label={label}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-semibold ${view === k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>
                  <Icon size={14} /><span className="hidden sm:inline">{label}</span>
                </button>
              ))}
            </div>
            <button onClick={() => { list.refetch(); stats.refetch(); }} aria-label="Refresh" className="px-3 rounded-xl border border-gray-200 text-gray-500 hover:bg-gray-50">
              <RefreshCw size={15} className={list.isFetching ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {showFilters && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <label className="text-xs font-medium text-gray-500">From<input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => set({ from: e.target.value })} className={`${selectCls} mt-1`} /></label>
            <label className="text-xs font-medium text-gray-500">To<input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => set({ to: e.target.value })} className={`${selectCls} mt-1`} /></label>
            <label className="text-xs font-medium text-gray-500">Staff user
              <select value={filters.userId} onChange={(e) => set({ userId: e.target.value })} className={`${selectCls} mt-1`}>
                <option value="">Anyone</option>
                {filters.userId && !selectedUser && <option value={filters.userId}>{userName || filters.userId}</option>}
                {stats.data?.users.map((u) => <option key={u.id} value={u.id}>{u.name}{u.isActive ? '' : ' (disabled)'}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium text-gray-500">Actor type
              <select value={filters.actorType} onChange={(e) => set({ actorType: e.target.value })} className={`${selectCls} mt-1`}>
                <option value="">All</option>
                {ACTOR_TYPES.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium text-gray-500">Module
              <select value={filters.module} onChange={(e) => set({ module: e.target.value })} className={`${selectCls} mt-1`}>
                <option value="">All modules</option>
                {stats.data?.modules.map((m) => <option key={m} value={m}>{moduleLabel(m)}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium text-gray-500">Action
              <select value={filters.action} onChange={(e) => set({ action: e.target.value })} className={`${selectCls} mt-1`}>
                <option value="">All actions</option>
                {stats.data?.actions.map((a) => <option key={a} value={a}>{actionLabel(a)}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium text-gray-500">Result
              <select value={filters.status} onChange={(e) => set({ status: e.target.value })} className={`${selectCls} mt-1`}>
                <option value="">Success and failed</option>
                <option value="success">Success</option>
                <option value="failed">Failed</option>
              </select>
            </label>
            <label className="text-xs font-medium text-gray-500">Severity
              <select value={filters.severity} onChange={(e) => set({ severity: e.target.value })} className={`${selectCls} mt-1`}>
                <option value="">Any</option>
                <option value="info">Info</option>
                <option value="warning">Warning</option>
                <option value="critical">Critical</option>
              </select>
            </label>
            {activeCount > 0 && (
              <button onClick={clearAll} className="sm:col-span-2 lg:col-span-4 justify-self-start text-xs font-semibold text-primary-400 hover:underline">Clear all filters</button>
            )}
          </div>
        )}
      </div>

      {/* Results */}
      <div data-tour="audit-list">
        {view === 'timeline' && filters.userId && (
          <p className="mb-2 text-sm text-gray-600">Timeline of <b className="text-gray-900">{timelineName || 'this person'}</b>{list.data ? ` · ${list.data.total.toLocaleString()} events` : ''}</p>
        )}
        {list.isLoading ? (
          <TableSkeleton rows={8} cols={4} />
        ) : !items.length ? (
          <div className="rounded-2xl border border-dashed border-gray-200 bg-white py-16 text-center">
            <AlertOctagon size={28} className="text-gray-300 mx-auto mb-3" />
            <p className="font-semibold text-gray-600">{needsMigration ? 'Audit log not available yet' : 'No events match these filters'}</p>
          </div>
        ) : view === 'timeline' ? (
          <Timeline items={items} onOpen={setOpenId} />
        ) : (
          <ul className={`rounded-2xl border border-gray-200 bg-white divide-y divide-gray-100 overflow-hidden ${list.isPlaceholderData ? 'opacity-60' : ''}`}>
            {items.map((r) => (
              <li key={r.id}>
                <button onClick={() => setOpenId(r.id)} className="w-full text-left px-3 sm:px-4 py-3 flex items-start gap-3 hover:bg-[#F7F5F0]/60 focus:bg-[#F7F5F0] focus:outline-none">
                  <span className={`mt-0.5 w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${r.success ? 'bg-[#F7F5F0] text-primary-400' : 'bg-red-50 text-red-600'}`}>
                    <ActorIcon type={r.actorType} source={r.source} />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold text-gray-900 break-words">{r.summary || actionLabel(r.action)}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500">
                      <span className="font-medium text-gray-700 truncate max-w-[180px] sm:max-w-[260px]">{actorLabel(r)}</span>
                      <ModuleBadge module={r.module} />
                      {r.severity !== 'info' && <SeverityBadge severity={r.severity} />}
                      {!r.success && <StatusPill success={false} status={r.statusCode} />}
                      {r.source === 'ai' && <span className="text-[11px] font-semibold text-[#8A6D42]">via AI</span>}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-xs text-gray-500 whitespace-nowrap" title={fullTime(r.createdAt)}>{timeAgo(r.createdAt)}</span>
                    {r.success && <span className="hidden sm:block mt-1"><StatusPill success status={r.statusCode} /></span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {/* Pagination */}
        {list.data && list.data.total > 0 && (
          <div data-tour="audit-pagination" className="mt-3 flex items-center justify-between gap-2 text-xs text-gray-500">
            <span>{((list.data.page - 1) * (view === 'timeline' ? 100 : pageSize) + 1).toLocaleString()}–{Math.min(list.data.page * (view === 'timeline' ? 100 : pageSize), list.data.total).toLocaleString()} of {list.data.total.toLocaleString()}</span>
            <div className="flex items-center gap-1">
              <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page" className="p-2 rounded-lg border border-gray-200 bg-white disabled:opacity-40"><ChevronLeft size={14} /></button>
              <span className="px-2 tabular-nums">Page {list.data.page} / {list.data.pages}</span>
              <button disabled={page >= list.data.pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page" className="p-2 rounded-lg border border-gray-200 bg-white disabled:opacity-40"><ChevronRight size={14} /></button>
            </div>
          </div>
        )}
      </div>

      {openId && <AuditDrawer id={openId} onClose={() => setOpenId(null)} onFilterRecord={filterRecord} onFilterUser={filterUser} onOpen={setOpenId} />}
      {showSettings && <RetentionDialog onClose={() => setShowSettings(false)} onSaved={() => qc.invalidateQueries({ queryKey: ['audit-stats'] })} total={stats.data?.total} oldest={stats.data?.oldest} />}
    </div>
  );
}

/** Events grouped by day on a vertical line. */
function Timeline({ items, onOpen }: { items: AuditRow[]; onOpen: (id: string) => void }) {
  const groups = useMemo(() => {
    const out: { day: string; rows: AuditRow[] }[] = [];
    for (const r of items) {
      const day = new Date(r.createdAt).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
      if (out[out.length - 1]?.day !== day) out.push({ day, rows: [] });
      out[out.length - 1].rows.push(r);
    }
    return out;
  }, [items]);
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-3 sm:p-5 space-y-5">
      {groups.map((g) => (
        <section key={g.day}>
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#8A6D42] mb-2">{g.day}</h3>
          <ol className="relative border-l-2 border-[#C3A16A]/30 ml-2 space-y-3">
            {g.rows.map((r) => (
              <li key={r.id} className="pl-4 relative">
                <span className={`absolute -left-[7px] top-1.5 w-3 h-3 rounded-full border-2 border-white ${!r.success ? 'bg-red-500' : r.severity === 'critical' ? 'bg-red-500' : r.severity === 'warning' ? 'bg-amber-400' : 'bg-primary-400'}`} />
                <button onClick={() => onOpen(r.id)} className="text-left w-full group">
                  <span className="text-xs text-gray-400 tabular-nums">{new Date(r.createdAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
                  <span className="block text-sm font-medium text-gray-900 group-hover:text-primary-400 break-words">{r.summary || actionLabel(r.action)}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-2"><ModuleBadge module={r.module} />{!r.success && <StatusPill success={false} status={r.statusCode} />}{r.severity !== 'info' && <SeverityBadge severity={r.severity} />}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

function RetentionDialog({ onClose, onSaved, total, oldest }: { onClose: () => void; onSaved: () => void; total?: number; oldest?: string | null }) {
  const { data } = useQuery<{ retentionDays: number; lastCleanup: { at: number; deleted: number } | null }>({
    queryKey: ['audit-settings'],
    queryFn: () => api.get('/audit-logs/settings').then((r) => r.data),
  });
  const [days, setDays] = useState<number | ''>('');
  useEffect(() => { if (data && days === '') setDays(data.retentionDays); }, [data, days]);
  const save = useMutation({
    mutationFn: () => api.put('/audit-logs/settings', { retentionDays: Number(days) }).then((r) => r.data),
    onSuccess: () => { toast.success('Retention saved'); onSaved(); onClose(); },
    onError: (e) => toast.error(apiError(e)),
  });
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Audit retention">
      <button className="absolute inset-0 bg-black/30" onClick={onClose} aria-label="Close" />
      <div className="relative w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <h2 className="text-base font-bold text-gray-900">Retention</h2>
            <p className="text-xs text-gray-500">Entries older than this are deleted automatically every 6 hours.</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100" aria-label="Close"><X size={16} /></button>
        </div>
        <label className="block text-sm font-medium text-gray-700">Keep audit entries for (days)
          <input type="number" min={30} max={3650} value={days} onChange={(e) => setDays(e.target.value === '' ? '' : Number(e.target.value))} className={`${selectCls} mt-1`} />
        </label>
        <div className="flex flex-wrap gap-1.5">
          {[90, 180, 365, 730, 1825].map((d) => (
            <button key={d} onClick={() => setDays(d)} className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${days === d ? 'bg-primary-400 text-white border-primary-400' : 'border-gray-200 text-gray-600'}`}>{d >= 365 ? `${d / 365} yr` : `${d} d`}</button>
          ))}
        </div>
        <p className="text-xs text-gray-500">
          {total !== undefined && <>{total.toLocaleString()} entries stored{oldest ? `, oldest from ${fullTime(oldest, false)}` : ''}. </>}
          {data?.lastCleanup ? `Last cleanup removed ${data.lastCleanup.deleted}.` : ''}
        </p>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 rounded-xl border border-gray-200 text-sm font-semibold text-gray-600">Cancel</button>
          <LoadingButton loading={save.isPending} onClick={() => save.mutate()} disabled={!days || Number(days) < 30 || Number(days) > 3650}
            className="px-4 py-2 rounded-xl bg-primary-400 text-white text-sm font-bold hover:bg-primary-500 disabled:opacity-50">Save</LoadingButton>
        </div>
      </div>
    </div>
  );
}
