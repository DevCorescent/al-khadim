'use client';
/**
 * Task centre: every CRM task / follow-up in one place.
 * Views: My tasks · Team · Overdue · Today · Upcoming · Completed — as a list or a board by status.
 */
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import api from '@/lib/api';
import { useAuth, useCan } from '@/lib/auth';
import { LoadingOverlay, PageSkeleton, Skeleton, Spinner } from '@/components/ui/Loaders';
import {
  ListTodo, LayoutList, Columns3, Plus, Search, User, Users, AlertTriangle, CalendarClock, CalendarDays,
  CheckCircle2, Filter, X,
} from 'lucide-react';
import TaskDrawer, { invalidateTaskQueries } from '@/components/admin/crm/TaskDrawer';
import TaskRow, { TYPE_ICON, isOverdue } from '@/components/admin/crm/TaskRow';
import {
  PRIORITIES, PRIORITY_STYLE, TASK_STATUS_LABELS, TASK_TYPES, TASK_TYPE_LABELS, fmtDateTime, useCrmUsers,
} from '@/components/admin/crm/crmMeta';
import { laterToday, nextBusinessMorning, nextWeekMorning } from '@/components/admin/crm/taskDates';

const VIEWS = [
  { key: 'mine', label: 'My tasks', icon: User },
  { key: 'team', label: 'Team', icon: Users },
  { key: 'overdue', label: 'Overdue', icon: AlertTriangle },
  { key: 'today', label: 'Today', icon: CalendarClock },
  { key: 'upcoming', label: 'Upcoming', icon: CalendarDays },
  { key: 'completed', label: 'Completed', icon: CheckCircle2 },
] as const;

const BOARD_COLUMNS = ['OPEN', 'IN_PROGRESS', 'DONE', 'CANCELLED'] as const;

const DUE_PRESETS = [
  { key: 'today', label: 'Today', at: () => laterToday() },
  { key: 'tomorrow', label: 'Next business day', at: () => nextBusinessMorning() },
  { key: 'week', label: 'Next week', at: () => nextWeekMorning() },
];

/** Groups open tasks into due-date buckets for the list view. */
function bucketOf(t: any) {
  if (['DONE', 'CANCELLED'].includes(t.status)) return 'Completed';
  const due = new Date(t.dueDate);
  const now = new Date();
  if (due < now) return 'Overdue';
  const startTomorrow = new Date(now); startTomorrow.setHours(24, 0, 0, 0);
  if (due < startTomorrow) return 'Today';
  const startAfter = new Date(startTomorrow); startAfter.setDate(startAfter.getDate() + 1);
  if (due < startAfter) return 'Tomorrow';
  const in7 = new Date(startTomorrow); in7.setDate(in7.getDate() + 6);
  if (due < in7) return 'This week';
  return 'Later';
}
const BUCKET_ORDER = ['Overdue', 'Today', 'Tomorrow', 'This week', 'Later', 'Completed'];

export default function TasksPageWrapper() {
  return (
    <Suspense fallback={<div className="p-4 sm:p-6"><PageSkeleton variant="list" /></div>}>
      <TasksPage />
    </Suspense>
  );
}

function TasksPage() {
  const qc = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  const me = useAuth(s => s.user);
  const can = useCan();
  const canCreate = can('clients', 'create');
  const canEdit = can('clients', 'edit');
  const { data: users = [] } = useCrmUsers();

  const [view, setView] = useState<string>(searchParams.get('view') || 'mine');
  const [mode, setMode] = useState<'list' | 'board'>('list');
  const [search, setSearch] = useState('');
  const [assignee, setAssignee] = useState('');
  const [priority, setPriority] = useState('');
  const [type, setType] = useState('');
  const [clientId, setClientId] = useState('');
  const [dealId, setDealId] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [drawer, setDrawer] = useState<{ open: boolean; id?: string | null }>({ open: false });

  // Deep link: /admin/crm/tasks?task=<id> (used in reminder emails).
  useEffect(() => {
    const id = searchParams.get('task');
    if (id) setDrawer({ open: true, id });
  }, [searchParams]);

  function closeDrawer() {
    setDrawer({ open: false });
    if (searchParams.get('task')) router.replace('/admin/crm/tasks');
  }

  const filters = useMemo(() => {
    const p: any = {};
    if (search) p.search = search;
    if (assignee && view !== 'mine') p.assignedTo = assignee;
    if (priority) p.priority = priority;
    if (type) p.type = type;
    if (clientId) p.clientId = clientId;
    if (dealId) p.dealId = dealId;
    return p;
  }, [search, assignee, priority, type, clientId, dealId, view]);

  const { data, isLoading, isFetching, isPlaceholderData } = useQuery({
    queryKey: ['tasks', 'centre', view, filters],
    queryFn: () => api.get('/tasks', { params: { ...filters, view } }).then(r => r.data),
    placeholderData: keepPreviousData,
  });
  // The board also shows recently finished tasks next to the open ones.
  const { data: recentDone } = useQuery({
    queryKey: ['tasks', 'centre-done', filters],
    queryFn: () => api.get('/tasks', { params: { ...filters, view: 'completed', limit: 40 } }).then(r => r.data),
    enabled: mode === 'board' && view !== 'completed',
  });

  const { data: clients = [] } = useQuery({
    queryKey: ['clients-picker'],
    queryFn: () => api.get('/clients', { params: { limit: 500, sort: 'name' } }).then(r => r.data.data),
    staleTime: 60_000,
  });
  const { data: deals = [] } = useQuery({
    queryKey: ['deals-picker-open', clientId],
    queryFn: () => api.get('/deals', { params: { limit: 500, open: 'true', ...(clientId && { clientId }) } }).then(r => r.data.data),
    staleTime: 60_000,
  });

  const tasks: any[] = data?.data || [];
  const counts = data?.counts || {};
  const activeFilters = [assignee && view !== 'mine', priority, type, clientId, dealId].filter(Boolean).length;

  const grouped = useMemo(() => {
    const g: Record<string, any[]> = {};
    for (const t of tasks) (g[bucketOf(t)] ||= []).push(t);
    return BUCKET_ORDER.filter(b => g[b]?.length).map(b => ({ bucket: b, items: g[b] }));
  }, [tasks]);

  /* Quick add */
  const [qSubject, setQSubject] = useState('');
  const [qType, setQType] = useState('CALL');
  const [qDue, setQDue] = useState('tomorrow');
  const [qAssignee, setQAssignee] = useState('');
  const quickAdd = useMutation({
    mutationFn: () => api.post('/tasks', {
      subject: qSubject.trim(), type: qType,
      dueDate: (DUE_PRESETS.find(p => p.key === qDue)?.at() || nextBusinessMorning()).toISOString(),
      assignedTo: qAssignee || undefined,
      clientId: clientId || undefined, dealId: dealId || undefined,
    }),
    onSuccess: () => { invalidateTaskQueries(qc); setQSubject(''); toast.success('Task added'); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to add task'),
  });

  /* Board drag & drop → status */
  const move = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      status === 'DONE' ? api.post(`/tasks/${id}/complete`, {}) : api.put(`/tasks/${id}`, { status }),
    onSuccess: () => invalidateTaskQueries(qc),
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to move task'),
  });
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  function onDragEnd(e: DragEndEvent) {
    if (!canEdit) return;
    const t = e.active.data.current?.task;
    const status = e.over?.id as string | undefined;
    if (!t || !status || t.status === status) return;
    move.mutate({ id: t.id, status });
  }
  const boardTasks = useMemo(() => {
    const all = [...tasks, ...((view !== 'completed' && recentDone?.data) || [])];
    const seen = new Set<string>();
    const by: Record<string, any[]> = { OPEN: [], IN_PROGRESS: [], DONE: [], CANCELLED: [] };
    for (const t of all) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      by[t.status]?.push(t);
    }
    return by;
  }, [tasks, recentDone, view]);

  function clearFilters() {
    setAssignee(''); setPriority(''); setType(''); setClientId(''); setDealId('');
  }

  const select = 'text-sm border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-primary-400/30';

  return (
    <div className="p-4 sm:p-6 min-h-screen">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><ListTodo size={22} className="text-amber-500" /> Tasks</h1>
          <p className="text-xs text-gray-400 mt-0.5">Calls, meetings and follow-ups across clients, deals and candidates</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center border border-gray-200 rounded-xl overflow-hidden bg-white" data-tour="crm-tasks-view-toggle">
            <button onClick={() => setMode('list')} title="List"
              className={`w-9 h-9 flex items-center justify-center ${mode === 'list' ? 'bg-primary-400 text-white' : 'text-gray-400 hover:bg-gray-50'}`}>
              <LayoutList size={15} />
            </button>
            <button onClick={() => setMode('board')} title="Board by status"
              className={`w-9 h-9 flex items-center justify-center ${mode === 'board' ? 'bg-primary-400 text-white' : 'text-gray-400 hover:bg-gray-50'}`}>
              <Columns3 size={15} />
            </button>
          </div>
          {canCreate && (
          <button onClick={() => setDrawer({ open: true, id: null })} data-tour="crm-tasks-new"
            className="flex items-center gap-2 bg-primary-400 hover:bg-primary-500 text-white font-bold text-sm px-4 py-2.5 rounded-xl shadow-sm">
            <Plus size={15} /> New Task
          </button>
          )}
        </div>
      </div>

      {/* Views */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 mb-4" data-tour="crm-tasks-views">
        {VIEWS.map(v => {
          const Icon = v.icon;
          const active = view === v.key;
          const n = counts[v.key];
          return (
            <button key={v.key} onClick={() => setView(v.key)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition-all border ${
                active ? 'bg-primary-400 text-white border-primary-400 shadow-sm' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'
              }`}>
              <Icon size={14} className={!active && v.key === 'overdue' && n ? 'text-red-500' : ''} />
              {v.label}
              {n !== undefined && (
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                  active ? 'bg-white/20 text-white' : v.key === 'overdue' && n ? 'bg-red-100 text-red-600' : 'bg-gray-100 text-gray-500'
                }`}>{n}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Quick add */}
      {canCreate && (
      <form onSubmit={e => { e.preventDefault(); if (qSubject.trim()) quickAdd.mutate(); }}
        className="bg-white border border-gray-200 rounded-2xl shadow-sm p-2 flex flex-col md:flex-row gap-2 mb-4" data-tour="crm-tasks-quick-add">
        <div className="flex items-center gap-2 flex-1 px-2">
          {quickAdd.isPending ? <Spinner size={16} /> : <Plus size={16} className="text-amber-500 shrink-0" />}
          <input value={qSubject} onChange={e => setQSubject(e.target.value)} disabled={quickAdd.isPending}
            placeholder={`Quick add a task${clientId ? ' for the selected client' : ''} and press Enter…`}
            className="flex-1 py-2 text-sm bg-transparent focus:outline-none" />
        </div>
        <div className="flex flex-wrap gap-2">
          <select value={qType} onChange={e => setQType(e.target.value)} className={select}>
            {TASK_TYPES.map(t => <option key={t} value={t}>{TASK_TYPE_LABELS[t]}</option>)}
          </select>
          <select value={qDue} onChange={e => setQDue(e.target.value)} className={select}>
            {DUE_PRESETS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          <select value={qAssignee} onChange={e => setQAssignee(e.target.value)} className={select}>
            <option value="">Assign to me</option>
            {users.filter(u => u.id !== me?.id).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <button type="submit" disabled={!qSubject.trim() || quickAdd.isPending}
            className="inline-flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-600 text-white text-sm font-bold px-4 py-2 rounded-xl disabled:opacity-40">
            {quickAdd.isPending && <Spinner size={14} onDark />}
            Add
          </button>
        </div>
      </form>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 mb-4" data-tour="crm-tasks-filters">
        <div className="relative flex-1 min-w-[200px] max-w-sm" data-tour="crm-tasks-search">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search tasks or clients…"
            className="w-full pl-9 pr-4 py-2 text-sm border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-primary-400/30" />
        </div>
        <button onClick={() => setFiltersOpen(v => !v)} data-tour="crm-tasks-filters-toggle"
          className={`flex items-center gap-1.5 text-sm font-semibold px-3 py-2 rounded-xl border ${activeFilters ? 'border-amber-300 bg-amber-50 text-amber-700' : 'border-gray-200 bg-white text-gray-600'}`}>
          <Filter size={14} /> Filters{activeFilters ? ` (${activeFilters})` : ''}
        </button>
        {activeFilters > 0 && (
          <button onClick={clearFilters} className="text-xs font-semibold text-gray-500 hover:text-gray-800 flex items-center gap-1">
            <X size={12} /> Clear
          </button>
        )}
      </div>
      {filtersOpen && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 mb-4 bg-white border border-gray-100 rounded-2xl p-3 shadow-sm">
          <select value={view === 'mine' ? (me?.id || '') : assignee} disabled={view === 'mine'} onChange={e => setAssignee(e.target.value)} className={select}
            title={view === 'mine' ? 'My tasks always shows your own tasks' : ''}>
            <option value="">All assignees</option>
            <option value="me">Me</option>
            <option value="none">Unassigned</option>
            {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <select value={priority} onChange={e => setPriority(e.target.value)} className={select}>
            <option value="">All priorities</option>
            {PRIORITIES.map(p => <option key={p} value={p}>{p.charAt(0) + p.slice(1).toLowerCase()}</option>)}
          </select>
          <select value={type} onChange={e => setType(e.target.value)} className={select}>
            <option value="">All types</option>
            {TASK_TYPES.map(t => <option key={t} value={t}>{TASK_TYPE_LABELS[t]}</option>)}
          </select>
          <select value={clientId} onChange={e => { setClientId(e.target.value); setDealId(''); }} className={select}>
            <option value="">All clients</option>
            {clients.map((c: any) => <option key={c.id} value={c.id}>{c.companyName}</option>)}
          </select>
          <select value={dealId} onChange={e => setDealId(e.target.value)} className={select}>
            <option value="">All deals</option>
            {deals.map((d: any) => <option key={d.id} value={d.id}>{d.title}</option>)}
          </select>
        </div>
      )}

      {/* Content */}
      <LoadingOverlay show={(isFetching && isPlaceholderData) || move.isPending} label={move.isPending ? 'Moving task…' : undefined}>
      {isLoading ? (
        mode === 'list' ? (
          <div className="space-y-4" data-tour="crm-tasks-list" role="status" aria-label="Loading tasks">
            {[4, 3].map((n, g) => (
              <div key={g} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="px-4 py-2.5 border-b border-gray-100 bg-gray-50/50 flex items-center justify-between"><Skeleton className="h-3 w-20" /><Skeleton className="h-3 w-5" /></div>
                <div className="divide-y divide-gray-50">
                  {Array.from({ length: n }, (_, i) => (
                    <div key={i} className="flex items-start gap-3 px-4 py-3">
                      <Skeleton className="w-5 h-5 rounded-full shrink-0" />
                      <div className="flex-1 min-w-0 space-y-2"><Skeleton className="h-3" style={{ width: `${55 + (i * 13) % 35}%` }} /><Skeleton className="h-2.5 w-1/3" /></div>
                      <Skeleton className="h-3 w-20 hidden sm:block" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex gap-4 overflow-x-auto pb-4" data-tour="crm-tasks-list" role="status" aria-label="Loading tasks">
            {BOARD_COLUMNS.map(status => (
              <div key={status} className="w-72 shrink-0 rounded-2xl border border-gray-100 bg-gray-50 p-2.5 space-y-2.5">
                <Skeleton className="h-4 w-24 m-1" />
                {Array.from({ length: 3 }, (_, i) => (
                  <div key={i} className="bg-white rounded-xl border border-gray-200 p-3 space-y-2"><Skeleton className="h-3 w-4/5" /><Skeleton className="h-2.5 w-1/2" /></div>
                ))}
              </div>
            ))}
          </div>
        )
      ) : mode === 'list' ? (
        tasks.length === 0 ? (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm text-center py-16 text-gray-400" data-tour="crm-tasks-list">
            <CheckCircle2 size={34} className="mx-auto mb-3 text-emerald-300" />
            <p className="font-semibold text-gray-500">{view === 'completed' ? 'No completed tasks yet' : 'Nothing to do here'}</p>
            {canCreate && <p className="text-sm mt-1">Use the quick-add bar above to create a task.</p>}
          </div>
        ) : (
          <div className="space-y-4" data-tour="crm-tasks-list">
            {grouped.map(({ bucket, items }) => (
              <div key={bucket} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className={`px-4 py-2.5 border-b border-gray-100 flex items-center justify-between ${bucket === 'Overdue' ? 'bg-red-50/50' : 'bg-gray-50/50'}`}>
                  <p className={`text-xs font-bold uppercase tracking-wide ${bucket === 'Overdue' ? 'text-red-600' : 'text-gray-500'}`}>{bucket}</p>
                  <span className="text-[11px] font-bold text-gray-400">{items.length}</span>
                </div>
                <div className="divide-y divide-gray-50">
                  {items.map(t => <TaskRow key={t.id} task={t} onOpen={() => setDrawer({ open: true, id: t.id })} />)}
                </div>
              </div>
            ))}
            {data?.total > tasks.length && (
              <p className="text-xs text-gray-400 text-center">Showing {tasks.length} of {data.total}. Narrow the filters to see more.</p>
            )}
          </div>
        )
      ) : (
        <DndContext sensors={sensors} onDragEnd={onDragEnd}>
          <div className="flex gap-4 overflow-x-auto pb-4" data-tour="crm-tasks-list">
            {BOARD_COLUMNS.map(status => (
              <BoardColumn key={status} status={status} tasks={boardTasks[status]} onOpen={id => setDrawer({ open: true, id })} />
            ))}
          </div>
        </DndContext>
      )}
      </LoadingOverlay>

      <TaskDrawer open={drawer.open} taskId={drawer.id} onClose={closeDrawer} defaults={{ clientId: clientId || undefined, dealId: dealId || undefined }} />
    </div>
  );
}

function BoardColumn({ status, tasks, onOpen }: { status: string; tasks: any[]; onOpen: (id: string) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const tone: Record<string, string> = { OPEN: '#5F7891', IN_PROGRESS: '#C3A16A', DONE: '#1F8A57', CANCELLED: '#94a3b8' };
  return (
    <div ref={setNodeRef}
      className={`w-72 shrink-0 rounded-2xl border transition-colors ${isOver ? 'bg-primary-50/60 border-primary-300' : 'bg-gray-50 border-gray-100'}`}>
      <div className="px-3.5 py-3 border-b border-gray-200/70 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full" style={{ background: tone[status] }} />
          <p className="text-sm font-bold text-gray-800">{TASK_STATUS_LABELS[status]}</p>
        </div>
        <span className="text-[11px] font-bold text-gray-400 bg-white border border-gray-200 rounded-full px-2 py-0.5">{tasks.length}</span>
      </div>
      <div className="p-2.5 space-y-2.5 min-h-[120px] max-h-[calc(100vh-360px)] overflow-y-auto">
        {tasks.length === 0 && <p className="text-[11px] text-gray-300 text-center py-6">No tasks</p>}
        {tasks.map(t => <BoardCard key={t.id} task={t} onOpen={() => onOpen(t.id)} />)}
      </div>
    </div>
  );
}

function BoardCard({ task, onOpen }: { task: any; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.id, data: { task } });
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 20 } : undefined;
  const Icon = TYPE_ICON[task.type];
  const overdue = isOverdue(task);
  return (
    <div ref={setNodeRef} style={style} {...listeners} {...attributes} onClick={onOpen}
      className={`bg-white rounded-xl border p-3 shadow-sm hover:shadow-md cursor-pointer touch-none ${overdue ? 'border-red-200' : 'border-gray-200'} ${isDragging ? 'opacity-60 ring-2 ring-primary-300' : ''}`}>
      <div className="flex items-start gap-2">
        {Icon && <Icon size={13} className="text-gray-400 mt-0.5 shrink-0" />}
        <p className={`text-sm font-semibold leading-snug line-clamp-2 ${task.status === 'DONE' ? 'line-through text-gray-400' : 'text-gray-800'}`}>{task.subject}</p>
      </div>
      {(task.client || task.deal) && (
        <p className="text-[11px] text-gray-400 mt-1 truncate">{[task.client?.companyName, task.deal?.title].filter(Boolean).join(' · ')}</p>
      )}
      <div className="flex items-center justify-between mt-2">
        <span className={`text-[10px] font-semibold ${overdue ? 'text-red-600' : 'text-gray-500'}`}>{fmtDateTime(task.dueDate)}</span>
        <div className="flex items-center gap-1">
          {task.priority !== 'MEDIUM' && <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${PRIORITY_STYLE[task.priority]}`}>{task.priority}</span>}
          {task.user && (
            <span className="w-5 h-5 rounded-full bg-primary-100 text-primary-600 text-[9px] font-bold flex items-center justify-center" title={task.user.name}>
              {task.user.name?.[0]?.toUpperCase()}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
