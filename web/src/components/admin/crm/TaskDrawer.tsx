'use client';
/**
 * Task detail drawer: create or edit a CRM task, link it to a client / deal / contact,
 * set a reminder, and complete it with an outcome (which logs an activity server-side).
 */
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { useAuth, useCan } from '@/lib/auth';
import { Skeleton, Spinner } from '@/components/ui/Loaders';
import {
  X, CheckCircle2, Trash2, Building2, TrendingUp, User, Bell, Calendar, Phone, Mail, MessageCircle, RotateCcw,
} from 'lucide-react';
import {
  PRIORITIES, PRIORITY_STYLE, TASK_STATUSES, TASK_STATUS_LABELS, TASK_STATUS_STYLE, TASK_TYPES, TASK_TYPE_LABELS,
  fmtDateTime, toLocalInput, useCrmUsers, waDigits,
} from './crmMeta';

export interface TaskDefaults {
  clientId?: string;
  dealId?: string;
  contactId?: string;
  candidateId?: string;
  subject?: string;
  type?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** Existing task to edit; null/undefined to create a new one. */
  taskId?: string | null;
  defaults?: TaskDefaults;
}

const REMINDER_PRESETS = [
  { key: '', label: 'No reminder' },
  { key: '0', label: 'At due time' },
  { key: '15', label: '15 min before' },
  { key: '60', label: '1 hour before' },
  { key: '1440', label: '1 day before' },
  { key: 'custom', label: 'Custom…' },
];

function defaultDue() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(10, 0, 0, 0);
  return toLocalInput(d);
}

export function invalidateTaskQueries(qc: ReturnType<typeof useQueryClient>) {
  for (const key of ['tasks', 'client-detail', 'deal-detail', 'activities', 'crm-dashboard', 'deals-board', 'follow-ups']) {
    qc.invalidateQueries({ queryKey: [key] });
  }
}

export default function TaskDrawer({ open, onClose, taskId, defaults }: Props) {
  const qc = useQueryClient();
  const me = useAuth(s => s.user);
  const can = useCan();
  const canEdit = can('clients', 'edit');
  const canDelete = can('clients', 'delete');
  // Saving needs `edit` for an existing task, `create` for a new one (tasks use the clients module).
  const canSave = taskId ? canEdit : can('clients', 'create');
  const { data: users = [] } = useCrmUsers();
  const [form, setForm] = useState<any>({});
  const [reminder, setReminder] = useState('');
  const [completing, setCompleting] = useState(false);
  const [outcome, setOutcome] = useState('');

  const { data: task, isLoading } = useQuery({
    queryKey: ['tasks', 'one', taskId],
    queryFn: () => api.get(`/tasks/${taskId}`).then(r => r.data),
    enabled: open && !!taskId,
  });

  // Initialise the form when opening.
  useEffect(() => {
    if (!open) return;
    setCompleting(false);
    setOutcome('');
    if (taskId) {
      if (!task) return;
      setForm({
        subject: task.subject, type: task.type, priority: task.priority, status: task.status,
        dueDate: toLocalInput(task.dueDate), remindAt: toLocalInput(task.remindAt),
        assignedTo: task.assignedTo || '', clientId: task.clientId || '', dealId: task.dealId || '',
        contactId: task.contactId || '', description: task.description || task.notes || '', outcome: task.outcome || '',
      });
      setReminder(task.remindAt ? 'custom' : '');
    } else {
      setForm({
        subject: defaults?.subject || '', type: defaults?.type || 'CALL', priority: 'MEDIUM', status: 'OPEN',
        dueDate: defaultDue(), remindAt: '', assignedTo: me?.id || '',
        clientId: defaults?.clientId || '', dealId: defaults?.dealId || '', contactId: defaults?.contactId || '',
        description: '', outcome: '',
      });
      setReminder('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, taskId, task]);

  const { data: clients = [] } = useQuery({
    queryKey: ['clients-picker'],
    queryFn: () => api.get('/clients', { params: { limit: 500, sort: 'name' } }).then(r => r.data.data),
    enabled: open,
    staleTime: 60_000,
  });
  const { data: clientDeals = [] } = useQuery({
    queryKey: ['deals-picker', form.clientId],
    queryFn: () => api.get('/deals', { params: { clientId: form.clientId, limit: 200 } }).then(r => r.data.data),
    enabled: open && !!form.clientId,
  });
  const { data: contacts = [] } = useQuery({
    queryKey: ['client-contacts', form.clientId],
    queryFn: () => api.get(`/clients/${form.clientId}/contacts`).then(r => r.data),
    enabled: open && !!form.clientId,
  });

  const contact = useMemo(() => contacts.find((c: any) => c.id === form.contactId), [contacts, form.contactId]);

  function set(k: string, v: any) {
    setForm((f: any) => {
      const next = { ...f, [k]: v };
      if (k === 'clientId') { next.dealId = ''; next.contactId = ''; }
      return next;
    });
  }

  function computeRemindAt() {
    if (!reminder) return null;
    if (reminder === 'custom') return form.remindAt ? new Date(form.remindAt).toISOString() : null;
    if (!form.dueDate) return null;
    return new Date(new Date(form.dueDate).getTime() - Number(reminder) * 60_000).toISOString();
  }

  const save = useMutation({
    mutationFn: () => {
      const payload: any = {
        subject: form.subject, type: form.type, priority: form.priority, status: form.status,
        dueDate: form.dueDate ? new Date(form.dueDate).toISOString() : '',
        remindAt: computeRemindAt(),
        assignedTo: form.assignedTo || null, clientId: form.clientId || null,
        dealId: form.dealId || null, contactId: form.contactId || null,
        description: form.description || null,
      };
      if (form.status === 'DONE') payload.outcome = form.outcome || null;
      return taskId ? api.put(`/tasks/${taskId}`, payload) : api.post('/tasks', payload);
    },
    onSuccess: () => {
      invalidateTaskQueries(qc);
      toast.success(taskId ? 'Task updated' : 'Task created');
      onClose();
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to save task'),
  });

  const complete = useMutation({
    mutationFn: () => api.post(`/tasks/${taskId}/complete`, { outcome: outcome || undefined }),
    onSuccess: () => {
      invalidateTaskQueries(qc);
      toast.success('Task completed');
      onClose();
    },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to complete task'),
  });

  const reopen = useMutation({
    mutationFn: () => api.put(`/tasks/${taskId}`, { status: 'OPEN' }),
    onSuccess: () => { invalidateTaskQueries(qc); toast.success('Task reopened'); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to reopen task'),
  });

  const del = useMutation({
    mutationFn: () => api.delete(`/tasks/${taskId}`),
    onSuccess: () => { invalidateTaskQueries(qc); toast.success('Task deleted'); onClose(); },
    onError: (e: any) => toast.error(e.response?.data?.error || 'Failed to delete task'),
  });

  if (!open) return null;
  const isDone = task?.status === 'DONE';
  const loading = !!taskId && isLoading;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[1px]" onClick={onClose} />
      <aside className="relative w-full sm:max-w-lg h-full bg-white shadow-2xl flex flex-col" data-tour="crm-task-drawer">
        {/* Header */}
        <div className="px-5 py-4 border-b border-gray-100 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wide text-amber-600">{taskId ? 'Task' : 'New task'}</p>
            <h3 className="text-lg font-bold text-gray-900 truncate">{taskId ? (task?.subject || 'Loading…') : 'Create a task'}</h3>
            {task && (
              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${TASK_STATUS_STYLE[task.status]}`}>{TASK_STATUS_LABELS[task.status]}</span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${PRIORITY_STYLE[task.priority]}`}>{task.priority}</span>
                {task.reminderSentAt && <span className="text-[10px] text-gray-400">Reminder sent {fmtDateTime(task.reminderSentAt)}</span>}
              </div>
            )}
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center hover:bg-gray-200 shrink-0">
            <X size={16} />
          </button>
        </div>

        {loading ? (
          <div className="flex-1 overflow-hidden px-5 py-4 space-y-4" role="status" aria-label="Loading task">
            <Skeleton className="h-10 rounded-xl" />
            <div className="grid grid-cols-2 gap-3">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="space-y-2"><Skeleton className="h-2.5 w-16" /><Skeleton className="h-10 rounded-xl" /></div>
              ))}
            </div>
            <Skeleton className="h-24 rounded-xl" />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {/* Completion */}
            {taskId && canEdit && !isDone && task?.status !== 'CANCELLED' && (
              completing ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2.5">
                  <p className="text-sm font-bold text-emerald-800">Complete this task</p>
                  <textarea autoFocus value={outcome} onChange={e => setOutcome(e.target.value)} rows={3}
                    placeholder="Outcome — e.g. Spoke to HR manager, sending proposal Monday"
                    className="input resize-none text-sm" />
                  <p className="text-[11px] text-emerald-700/80">The outcome is logged on the client{task?.dealId ? ' and deal' : ''} timeline.</p>
                  <div className="flex gap-2 justify-end">
                    <button onClick={() => setCompleting(false)} className="btn-outline text-sm py-1.5 px-3">Cancel</button>
                    <button onClick={() => complete.mutate()} disabled={complete.isPending}
                      className="text-sm font-bold bg-emerald-600 text-white px-3.5 py-1.5 rounded-xl hover:bg-emerald-700 disabled:opacity-50">
                      <span className="inline-flex items-center gap-2">{complete.isPending && <Spinner size={13} onDark />}{complete.isPending ? 'Saving…' : 'Mark done'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <button onClick={() => setCompleting(true)} data-tour="crm-task-complete"
                  className="w-full flex items-center justify-center gap-2 text-sm font-bold bg-emerald-600 text-white py-2.5 rounded-xl hover:bg-emerald-700">
                  <CheckCircle2 size={15} /> Complete with outcome
                </button>
              )
            )}
            {isDone && (
              <div className="rounded-2xl border border-emerald-100 bg-emerald-50/40 p-3.5">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-bold text-emerald-800 flex items-center gap-1.5"><CheckCircle2 size={14} /> Completed {fmtDateTime(task.completedAt)}</p>
                  {canEdit && <button onClick={() => reopen.mutate()} disabled={reopen.isPending} className="text-xs font-semibold text-gray-500 hover:text-gray-800 flex items-center gap-1 disabled:opacity-60">
                    {reopen.isPending ? <Spinner size={12} /> : <RotateCcw size={12} />} Reopen
                  </button>}
                </div>
                {task.outcome && <p className="text-sm text-emerald-900 mt-1.5 whitespace-pre-wrap">{task.outcome}</p>}
              </div>
            )}

            <div>
              <label className="label">Subject *</label>
              <input value={form.subject || ''} onChange={e => set('subject', e.target.value)} className="input" placeholder="e.g. Call back about the 20 warehouse staff" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Type</label>
                <select value={form.type || 'CALL'} onChange={e => set('type', e.target.value)} className="input">
                  {TASK_TYPES.map(t => <option key={t} value={t}>{TASK_TYPE_LABELS[t]}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Priority</label>
                <select value={form.priority || 'MEDIUM'} onChange={e => set('priority', e.target.value)} className="input">
                  {PRIORITIES.map(p => <option key={p} value={p}>{p.charAt(0) + p.slice(1).toLowerCase()}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Due *</label>
                <input type="datetime-local" value={form.dueDate || ''} onChange={e => set('dueDate', e.target.value)} className="input" />
              </div>
              <div>
                <label className="label">Status</label>
                <select value={form.status || 'OPEN'} onChange={e => set('status', e.target.value)} className="input">
                  {TASK_STATUSES.map(s => <option key={s} value={s}>{TASK_STATUS_LABELS[s]}</option>)}
                </select>
              </div>
            </div>

            <div>
              <label className="label flex items-center gap-1"><Bell size={12} /> Reminder (email to assignee)</label>
              <div className="grid grid-cols-2 gap-3">
                <select value={reminder} onChange={e => setReminder(e.target.value)} className="input">
                  {REMINDER_PRESETS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
                </select>
                {reminder === 'custom' && (
                  <input type="datetime-local" value={form.remindAt || ''} onChange={e => set('remindAt', e.target.value)} className="input" />
                )}
              </div>
            </div>

            <div>
              <label className="label">Assigned to</label>
              <select value={form.assignedTo || ''} onChange={e => set('assignedTo', e.target.value)} className="input">
                <option value="">Unassigned</option>
                {users.map(u => <option key={u.id} value={u.id}>{u.name}{u.id === me?.id ? ' (me)' : ''}</option>)}
              </select>
            </div>

            <div className="rounded-2xl border border-gray-100 p-3.5 space-y-3 bg-gray-50/50">
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">Related to</p>
              <div>
                <label className="label flex items-center gap-1"><Building2 size={12} /> Client</label>
                <select value={form.clientId || ''} onChange={e => set('clientId', e.target.value)} className="input">
                  <option value="">None</option>
                  {clients.map((c: any) => <option key={c.id} value={c.id}>{c.companyName}</option>)}
                </select>
              </div>
              {form.clientId && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="label flex items-center gap-1"><TrendingUp size={12} /> Deal</label>
                    <select value={form.dealId || ''} onChange={e => set('dealId', e.target.value)} className="input">
                      <option value="">None</option>
                      {clientDeals.map((d: any) => <option key={d.id} value={d.id}>{d.title}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="label flex items-center gap-1"><User size={12} /> Contact</label>
                    <select value={form.contactId || ''} onChange={e => set('contactId', e.target.value)} className="input">
                      <option value="">None</option>
                      {contacts.map((c: any) => <option key={c.id} value={c.id}>{c.name}{c.designation ? ` — ${c.designation}` : ''}</option>)}
                    </select>
                  </div>
                </div>
              )}
              {contact && (
                <div className="flex flex-wrap gap-2">
                  {(contact.phone || contact.mobile) && (
                    <a href={`tel:${contact.mobile || contact.phone}`} className="text-xs font-semibold flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-gray-200 hover:border-primary-200">
                      <Phone size={11} /> Call
                    </a>
                  )}
                  {(contact.mobile || contact.phone) && (
                    <a href={`https://wa.me/${waDigits(contact.mobile || contact.phone)}`} target="_blank" rel="noreferrer" className="text-xs font-semibold flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-gray-200 hover:border-primary-200">
                      <MessageCircle size={11} /> WhatsApp
                    </a>
                  )}
                  {contact.email && (
                    <a href={`mailto:${contact.email}`} className="text-xs font-semibold flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-gray-200 hover:border-primary-200">
                      <Mail size={11} /> Email
                    </a>
                  )}
                </div>
              )}
              {task?.candidate && (
                <p className="text-xs text-gray-500">
                  Candidate: <Link href={`/admin/candidates/${task.candidate.id}`} className="font-semibold text-primary-500 hover:underline">{task.candidate.firstName} {task.candidate.lastName}</Link>
                </p>
              )}
              {taskId && (task?.client || task?.deal) && (
                <div className="flex flex-wrap gap-3 text-xs">
                  {task.client && <Link href={`/admin/crm/clients/${task.client.id}`} className="font-semibold text-primary-500 hover:underline">Open client</Link>}
                  {task.deal && <Link href={`/admin/crm/deals/${task.deal.id}`} className="font-semibold text-primary-500 hover:underline">Open deal</Link>}
                </div>
              )}
            </div>

            <div>
              <label className="label">Details</label>
              <textarea value={form.description || ''} onChange={e => set('description', e.target.value)} rows={4} className="input resize-none" placeholder="Context, talking points, links…" />
            </div>

            {form.status === 'DONE' && !isDone && (
              <div>
                <label className="label">Outcome</label>
                <textarea value={form.outcome || ''} onChange={e => set('outcome', e.target.value)} rows={2} className="input resize-none" />
              </div>
            )}

            {task && (
              <p className="text-[11px] text-gray-400 flex items-center gap-1">
                <Calendar size={11} /> Created {fmtDateTime(task.createdAt)} · updated {fmtDateTime(task.updatedAt)}
              </p>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-gray-100 flex items-center gap-2">
          {taskId && canDelete && (
            <button onClick={() => { if (confirm('Delete this task?')) del.mutate(); }} disabled={del.isPending}
              className="w-9 h-9 flex items-center justify-center rounded-xl border border-gray-200 text-gray-400 hover:text-red-500 hover:bg-red-50 disabled:opacity-60" title="Delete task">
              {del.isPending ? <Spinner size={14} /> : <Trash2 size={14} />}
            </button>
          )}
          <div className="flex-1" />
          <button onClick={onClose} className="btn-outline text-sm py-2 px-4">Cancel</button>
          {canSave && (
          <button onClick={() => save.mutate()} data-tour="crm-task-save" disabled={!form.subject?.trim() || !form.dueDate || save.isPending}
            className="btn-primary text-sm py-2 px-4 disabled:opacity-50">
            {save.isPending && <Spinner size={14} onDark />}{save.isPending ? 'Saving…' : taskId ? 'Save changes' : 'Create task'}
          </button>
          )}
        </div>
      </aside>
    </div>
  );
}
