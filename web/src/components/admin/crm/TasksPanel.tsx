'use client';
/** Tasks for one client or deal, with a quick-add line and the task drawer. */
import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { useCan } from '@/lib/auth';
import api from '@/lib/api';
import { Skeleton, Spinner } from '@/components/ui/Loaders';
import { Plus, ListTodo } from 'lucide-react';
import TaskDrawer, { invalidateTaskQueries } from './TaskDrawer';
import TaskRow from './TaskRow';
import { nextBusinessMorning } from './taskDates';

interface Props {
  clientId?: string;
  dealId?: string;
  /** Client of the deal, so new tasks are linked to both. */
  dealClientId?: string;
  title?: string;
}

export default function TasksPanel({ clientId, dealId, dealClientId, title = 'Tasks' }: Props) {
  const qc = useQueryClient();
  // Tasks use the clients module (same check as the task centre).
  const canCreate = useCan()('clients', 'create');
  const [showDone, setShowDone] = useState(false);
  const [quick, setQuick] = useState('');
  const [drawer, setDrawer] = useState<{ open: boolean; id?: string | null }>({ open: false });

  const params: any = { limit: 200 };
  if (clientId) params.clientId = clientId;
  if (dealId) params.dealId = dealId;

  const { data: open, isLoading } = useQuery({
    queryKey: ['tasks', 'panel', clientId, dealId, 'open'],
    queryFn: () => api.get('/tasks', { params: { ...params, view: 'team' } }).then(r => r.data),
  });
  const { data: done, isLoading: doneLoading } = useQuery({
    queryKey: ['tasks', 'panel', clientId, dealId, 'done'],
    queryFn: () => api.get('/tasks', { params: { ...params, view: 'completed' } }).then(r => r.data),
    enabled: showDone,
  });

  const add = useMutation({
    mutationFn: (subject: string) => api.post('/tasks', {
      subject, type: 'CALL', dueDate: nextBusinessMorning().toISOString(),
      clientId: clientId || dealClientId || undefined, dealId: dealId || undefined,
    }),
    onSuccess: () => { invalidateTaskQueries(qc); setQuick(''); toast.success('Task added'); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to add task'),
  });

  const openTasks = open?.data || [];
  const doneTasks = done?.data || [];
  const doneCount = open?.counts?.completed ?? 0;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden" data-tour="crm-tasks-panel">
      <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ListTodo size={16} className="text-primary-400" />
          <p className="font-bold text-gray-800">{title}</p>
          <span className="text-[11px] font-bold text-gray-400 bg-gray-50 border border-gray-100 rounded-full px-2 py-0.5">{openTasks.length} open</span>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/admin/crm/tasks" className="text-xs text-primary-500 font-semibold hover:underline hidden sm:inline">Task centre</Link>
          {canCreate && <button onClick={() => setDrawer({ open: true, id: null })} data-tour="crm-tasks-panel-new"
            className="flex items-center gap-1 bg-primary-400 text-white text-xs font-bold px-3 py-1.5 rounded-xl hover:bg-primary-500">
            <Plus size={12} /> New task
          </button>}
        </div>
      </div>

      {canCreate && <form onSubmit={e => { e.preventDefault(); if (quick.trim()) add.mutate(quick.trim()); }}
        className="px-4 py-2.5 border-b border-gray-50 flex items-center gap-2" data-tour="crm-tasks-panel-quick-add">
        {add.isPending ? <Spinner size={14} /> : <Plus size={14} className="text-gray-300 shrink-0" />}
        <input value={quick} onChange={e => setQuick(e.target.value)} disabled={add.isPending}
          placeholder="Quick add — e.g. Send revised proposal (due next business day, press Enter)"
          className="flex-1 text-sm bg-transparent focus:outline-none placeholder:text-gray-300" />
      </form>}

      <div className="divide-y divide-gray-50">
        {isLoading && Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="flex items-start gap-3 px-4 py-3" aria-hidden>
            <Skeleton className="w-5 h-5 rounded-full shrink-0" />
            <div className="flex-1 min-w-0 space-y-2"><Skeleton className="h-3" style={{ width: `${70 - i * 12}%` }} /><Skeleton className="h-2.5 w-1/3" /></div>
          </div>
        ))}
        {!isLoading && openTasks.length === 0 && <p className="px-5 py-6 text-sm text-gray-400 text-center">No open tasks</p>}
        {openTasks.map((t: any) => <TaskRow key={t.id} task={t} onOpen={() => setDrawer({ open: true, id: t.id })} />)}
      </div>

      {doneCount > 0 && (
        <div className="border-t border-gray-100">
          <button onClick={() => setShowDone(v => !v)} className="w-full px-5 py-2.5 text-xs font-semibold text-gray-500 hover:bg-gray-50 text-left">
            {showDone ? 'Hide' : 'Show'} completed ({doneCount})
          </button>
          {showDone && doneLoading && <div className="flex items-center justify-center gap-2 py-4 text-xs text-gray-400"><Spinner size={13} /> Loading completed tasks…</div>}
          {showDone && (
            <div className="divide-y divide-gray-50">
              {doneTasks.map((t: any) => <TaskRow key={t.id} task={t} onOpen={() => setDrawer({ open: true, id: t.id })} />)}
            </div>
          )}
        </div>
      )}

      <TaskDrawer
        open={drawer.open}
        taskId={drawer.id}
        onClose={() => setDrawer({ open: false })}
        defaults={{ clientId: clientId || dealClientId, dealId }}
      />
    </div>
  );
}
