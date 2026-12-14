'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { useCan } from '@/lib/auth';
import { Spinner } from '@/components/ui/Loaders';
import { Phone, Mail, Users, MessageCircle, CheckSquare, Circle, CheckCircle2, Bell, Building2, TrendingUp } from 'lucide-react';
import { PRIORITY_STYLE, TASK_STATUS_LABELS, TASK_STATUS_STYLE, TASK_TYPE_LABELS, fmtDateTime } from './crmMeta';
import { invalidateTaskQueries } from './TaskDrawer';

export const TYPE_ICON: Record<string, any> = {
  CALL: Phone, EMAIL: Mail, MEETING: Users, WHATSAPP: MessageCircle, TASK: CheckSquare, OTHER: Circle,
};

export function isOverdue(t: any) {
  return ['OPEN', 'IN_PROGRESS'].includes(t.status) && new Date(t.dueDate).getTime() < Date.now();
}

/** One task line: quick-complete checkbox, subject, related records, due date. */
export default function TaskRow({ task, onOpen, compact = false }: { task: any; onOpen: () => void; compact?: boolean }) {
  const qc = useQueryClient();
  const canEdit = useCan()('clients', 'edit');
  const Icon = TYPE_ICON[task.type] || Circle;
  const done = task.status === 'DONE';
  const overdue = isOverdue(task);

  const toggle = useMutation({
    mutationFn: () => done ? api.put(`/tasks/${task.id}`, { status: 'OPEN' }) : api.post(`/tasks/${task.id}/complete`, {}),
    onSuccess: () => { invalidateTaskQueries(qc); toast.success(done ? 'Task reopened' : 'Task completed'); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to update task'),
  });

  return (
    <div onClick={onOpen} className="group flex items-start gap-3 px-4 py-3 hover:bg-gray-50/80 cursor-pointer transition-colors">
      <button
        data-tour="crm-task-row-done"
        onClick={e => { e.stopPropagation(); toggle.mutate(); }}
        disabled={!canEdit || toggle.isPending || task.status === 'CANCELLED'}
        title={!canEdit ? 'You can view tasks but not change them' : done ? 'Reopen' : 'Mark done (add an outcome from the task to log it)'}
        className={`mt-0.5 w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
          done ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-gray-300 hover:border-emerald-500 text-transparent hover:text-emerald-500'
        }`}
      >
        {toggle.isPending ? <Spinner size={12} onDark={done} /> : <CheckCircle2 size={12} />}
      </button>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <Icon size={13} className="text-gray-400 shrink-0" />
          <p className={`text-sm font-semibold truncate ${done ? 'text-gray-400 line-through' : 'text-gray-800'}`}>{task.subject}</p>
          {task.priority !== 'MEDIUM' && (
            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${PRIORITY_STYLE[task.priority]}`}>{task.priority}</span>
          )}
          {task.status === 'IN_PROGRESS' || task.status === 'CANCELLED' ? (
            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${TASK_STATUS_STYLE[task.status]}`}>{TASK_STATUS_LABELS[task.status]}</span>
          ) : null}
          {task.remindAt && !task.reminderSentAt && !done && <Bell size={11} className="text-amber-500" />}
        </div>
        {!compact && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5 text-[11px] text-gray-400">
            <span>{TASK_TYPE_LABELS[task.type]}</span>
            {task.client && <span className="flex items-center gap-1"><Building2 size={10} />{task.client.companyName}</span>}
            {task.deal && <span className="flex items-center gap-1"><TrendingUp size={10} />{task.deal.title}</span>}
            {task.contact && <span>· {task.contact.name}</span>}
            {task.candidate && <span>· {task.candidate.firstName} {task.candidate.lastName}</span>}
          </div>
        )}
        {done && task.outcome && <p className="text-[11px] text-gray-500 mt-0.5 line-clamp-1">Outcome: {task.outcome}</p>}
      </div>
      <div className="text-right shrink-0">
        <p className={`text-[11px] font-semibold ${overdue ? 'text-red-600' : done ? 'text-gray-400' : 'text-gray-600'}`}>
          {done ? `Done ${fmtDateTime(task.completedAt)}` : fmtDateTime(task.dueDate)}
        </p>
        {overdue && <p className="text-[10px] font-bold text-red-500">Overdue</p>}
        {!compact && task.user && (
          <span className="inline-flex items-center justify-center w-5 h-5 mt-1 rounded-full bg-primary-100 text-primary-600 text-[9px] font-bold" title={task.user.name}>
            {task.user.name?.[0]?.toUpperCase()}
          </span>
        )}
      </div>
    </div>
  );
}
