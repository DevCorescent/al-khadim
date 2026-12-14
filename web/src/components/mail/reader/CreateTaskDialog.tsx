'use client';
import { useEffect, useState } from 'react';
import { addDays, format, setHours, setMinutes } from 'date-fns';
import { ListTodo, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import { useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { errorText, mailAi, useAiAvailability } from '@/lib/mail/api';
import type { FullMessage } from '@/lib/mail/types';
import { htmlToText, displayName } from '@/lib/mail/format';
import { Skeleton } from '@/components/ui/Loaders';
import { Button, Dialog, Field, inputCls } from '../ui';

const TYPES = [['EMAIL', 'Email'], ['CALL', 'Call'], ['MEETING', 'Meeting'], ['TASK', 'To-do'], ['WHATSAPP', 'WhatsApp'], ['OTHER', 'Other']];
const PRIORITIES = [['LOW', 'Low'], ['MEDIUM', 'Medium'], ['HIGH', 'High']];

const tomorrow9 = () => setMinutes(setHours(addDays(new Date(), 1), 9), 0);
const local = (d: Date) => format(d, "yyyy-MM-dd'T'HH:mm");

/**
 * "Create task" from an email: asks the AI for a title / due date / notes (POST /mail/ai/extract-task),
 * lets the user edit everything, and only then creates a CRM task via POST /api/tasks.
 */
export default function CreateTaskDialog({ message, open, onClose }: { message: FullMessage; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const aiOn = useAiAvailability((s) => s.available);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [aiUsed, setAiUsed] = useState(false);
  const [form, setForm] = useState({ subject: '', dueDate: local(tomorrow9()), type: 'EMAIL', priority: 'MEDIUM', description: '' });

  useEffect(() => {
    if (!open) return;
    const fallback = {
      subject: `Follow up: ${message.subject || 'email'} (${displayName(message)})`.slice(0, 180),
      description: `From ${displayName(message)} <${message.fromEmail}>\n\n${(message.bodyText || htmlToText(message.bodyHtml || '')).slice(0, 600)}`,
    };
    setForm((f) => ({ ...f, ...fallback, dueDate: local(tomorrow9()) }));
    setAiUsed(false);
    if (!aiOn) return;
    let cancelled = false;
    setLoading(true);
    mailAi.extractTask(message.id)
      .then((r) => {
        if (cancelled) return;
        setAiUsed(true);
        setForm((f) => ({
          ...f,
          subject: r.title || f.subject,
          dueDate: r.dueDate && !Number.isNaN(+new Date(r.dueDate)) ? local(new Date(r.dueDate)) : f.dueDate,
          description: [r.notes, `From ${displayName(message)} <${message.fromEmail}> · “${message.subject}”`].filter(Boolean).join('\n\n'),
        }));
      })
      .catch(() => { /* keep the plain prefill */ })
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [open, message, aiOn]);

  const crm = message.crm || {};
  const save = async () => {
    if (!form.subject.trim()) return toast.error('Add a title');
    setSaving(true);
    try {
      await api.post('/tasks', {
        subject: form.subject.trim(),
        type: form.type,
        priority: form.priority,
        dueDate: new Date(form.dueDate).toISOString(),
        description: form.description || null,
        clientId: crm.client?.id || crm.contact?.clientId || undefined,
        contactId: crm.contact?.id || undefined,
        candidateId: crm.candidate?.id || undefined,
      });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      toast.success('Task created');
      onClose();
    } catch (e) {
      toast.error(errorText(e, 'Could not create the task'));
    } finally { setSaving(false); }
  };

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const linked = crm.client?.name || crm.candidate?.name;

  return (
    <Dialog open={open} onClose={onClose} busy={saving} width={520}
      title={<span className="flex items-center gap-2"><ListTodo size={17} className="text-[#C3A16A]" /> Create a task</span>}
      description={aiUsed ? <span className="inline-flex items-center gap-1.5"><Sparkles size={12} className="text-[#C3A16A]" /> Drafted by AI from this email. Check it before saving.</span> : 'Adds a task to CRM → Tasks. Nothing is created until you save.'}
      footer={<><Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button><Button variant="primary" onClick={save} loading={saving} disabled={loading}>Create task</Button></>}>
      {loading ? (
        <div className="space-y-4 py-1" aria-busy><Skeleton className="h-10 rounded-xl" /><div className="grid grid-cols-2 gap-3"><Skeleton className="h-10 rounded-xl" /><Skeleton className="h-10 rounded-xl" /></div><Skeleton className="h-24 rounded-xl" /></div>
      ) : (
        <div className="space-y-4">
          <Field label="Title"><input data-autofocus className={inputCls} value={form.subject} onChange={set('subject')} maxLength={200} /></Field>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Due" className="sm:col-span-1"><input type="datetime-local" className={inputCls} value={form.dueDate} onChange={set('dueDate')} /></Field>
            <Field label="Type"><select className={inputCls} value={form.type} onChange={set('type')}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            <Field label="Priority"><select className={inputCls} value={form.priority} onChange={set('priority')}>{PRIORITIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          </div>
          <Field label="Notes"><textarea className={inputCls + ' h-28 py-2 resize-none'} value={form.description} onChange={set('description')} /></Field>
          {linked && <p className="text-[12px] text-slate-500">Linked to <span className="font-semibold text-[#102638]">{linked}</span> (matched by sender).</p>}
        </div>
      )}
    </Dialog>
  );
}
