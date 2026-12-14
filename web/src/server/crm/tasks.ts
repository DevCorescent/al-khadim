/**
 * Task centre logic (tasks are FollowUp rows). Shared by the follow-ups API (kept for
 * older screens), the tasks API, enquiry conversion and the CRM sweep.
 */
import { prisma } from '@/lib/prisma';
import { HttpError } from '../http';
import { pickFields, toDate } from '../validate';
import { emitAutomation } from '../automation/events';
import {
  CONTACT_TASK_TYPES, TASK_PRIORITIES, TASK_STATUSES, TASK_TYPES, WEB_URL,
} from './constants';
import { refreshDealScoreSoon } from './scoring';

const FIELDS = [
  'type', 'subject', 'notes', 'description', 'dueDate', 'isCompleted', 'clientId', 'candidateId',
  'assignedTo', 'priority', 'status', 'outcome', 'remindAt', 'dealId', 'contactId',
];

export const TASK_INCLUDE = {
  client: { select: { id: true, companyName: true } },
  candidate: { select: { id: true, firstName: true, lastName: true } },
  user: { select: { id: true, name: true, email: true } },
  deal: { select: { id: true, title: true, stage: true } },
  contact: { select: { id: true, name: true, email: true, phone: true, mobile: true } },
};

/**
 * Whitelists and normalises a create/update payload. `existing` is the current row
 * on update. Keeps status and isCompleted/completedAt in sync in both directions.
 */
export async function taskData(raw: any, existing: any | null) {
  const partial = !!existing;
  const data: any = pickFields(raw, FIELDS);
  if (data.subject !== undefined) data.subject = String(data.subject).trim();
  if ((!partial || 'subject' in data) && !data.subject) throw new HttpError(400, 'subject is required');
  if (!partial || 'dueDate' in data) {
    const due = toDate(data.dueDate, 'dueDate');
    if (!due) throw new HttpError(400, 'dueDate is required');
    data.dueDate = due;
  }
  if ('remindAt' in data) {
    data.remindAt = toDate(data.remindAt, 'remindAt') ?? null;
    if (!existing || +new Date(existing.remindAt || 0) !== +new Date(data.remindAt || 0)) data.reminderSentAt = null;
  }
  for (const [k, list] of [['type', TASK_TYPES], ['priority', TASK_PRIORITIES], ['status', TASK_STATUSES]] as const) {
    if (data[k] === '' || data[k] === null) delete data[k];
    if (data[k] !== undefined && !(list as readonly string[]).includes(data[k])) {
      throw new HttpError(400, `${k} must be one of ${list.join(', ')}`);
    }
  }
  for (const k of ['clientId', 'candidateId', 'assignedTo', 'dealId', 'contactId']) if (data[k] === '') data[k] = null;
  for (const k of ['notes', 'description', 'outcome']) if (data[k] === '') data[k] = null;

  // Related records: a deal or contact implies its client.
  if (data.dealId) {
    const deal = await prisma.deal.findUnique({ where: { id: data.dealId }, select: { clientId: true } });
    if (!deal) throw new HttpError(400, 'Deal not found');
    if (!data.clientId && !(existing?.clientId)) data.clientId = deal.clientId;
  }
  if (data.contactId) {
    const contact = await prisma.clientContact.findUnique({ where: { id: data.contactId }, select: { clientId: true } });
    if (!contact) throw new HttpError(400, 'Contact not found');
    if (!data.clientId && !(existing?.clientId)) data.clientId = contact.clientId;
  }

  // Status <-> isCompleted.
  if (data.isCompleted !== undefined) data.isCompleted = data.isCompleted === true || data.isCompleted === 'true';
  if (data.status !== undefined) {
    data.isCompleted = data.status === 'DONE';
  } else if (data.isCompleted !== undefined) {
    if (data.isCompleted) data.status = 'DONE';
    else if (!existing || existing.status === 'DONE') data.status = 'OPEN';
  }
  if (data.isCompleted !== undefined) {
    if (data.isCompleted) data.completedAt = existing?.isCompleted ? existing.completedAt : new Date();
    else data.completedAt = null;
  }
  return data;
}

const ACTIVITY_TYPE: Record<string, string> = { CALL: 'CALL', MEETING: 'MEETING', EMAIL: 'EMAIL', WHATSAPP: 'CALL' };

/** Side effects of a task being completed: activity log, last-contacted, scores. */
export async function onTaskCompleted(task: any, userId: string) {
  if (!task.clientId) return;
  const label = task.type === 'WHATSAPP' ? 'WhatsApp' : task.type.charAt(0) + task.type.slice(1).toLowerCase();
  await prisma.activity.create({
    data: {
      clientId: task.clientId,
      dealId: task.dealId || null,
      type: (ACTIVITY_TYPE[task.type] || 'TASK') as any,
      content: `${label} completed: ${task.subject}${task.outcome ? ` — ${task.outcome}` : ''}`,
      metadata: { taskId: task.id, taskType: task.type, outcome: task.outcome || null },
      createdBy: userId,
    },
  });
  if (CONTACT_TASK_TYPES.includes(task.type)) {
    await prisma.client.update({ where: { id: task.clientId }, data: { lastContactedAt: new Date() } });
  }
  if (task.dealId) refreshDealScoreSoon(task.dealId, task.clientId);
}

function fmtDate(d: Date | string | null | undefined) {
  if (!d) return '';
  return new Date(d).toLocaleString('en-GB', { timeZone: 'Asia/Dubai', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function taskLink(id: string) {
  return `${WEB_URL()}/admin/crm/tasks?task=${id}`;
}

function relatedTo(task: any) {
  return [task.deal?.title, task.client?.companyName, task.contact?.name].filter(Boolean).join(' · ')
    || (task.candidate ? `${task.candidate.firstName} ${task.candidate.lastName}` : '');
}

/** Emits TASK_ASSIGNED when the task's assignee is someone other than the actor. */
export async function notifyAssigned(taskId: string, actorId: string) {
  const task = await prisma.followUp.findUnique({ where: { id: taskId }, include: TASK_INCLUDE });
  if (!task?.assignedTo || task.assignedTo === actorId || !task.user) return;
  void emitAutomation('TASK_ASSIGNED', { type: 'USER', id: task.user.id, email: task.user.email, name: task.user.name }, {
    taskTitle: task.subject,
    dueDate: fmtDate(task.dueDate),
    priority: task.priority,
    relatedTo: relatedTo(task),
    link: taskLink(task.id),
  });
}

/** Builds the reminder email for a task (HTML fragment; the mailer adds the frame). */
export function reminderEmail(task: any) {
  const esc = (s: any) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
  const rel = relatedTo(task);
  const subject = `Reminder: ${task.subject}`;
  const html = `
    <p>Hi ${esc(task.user?.name || '')},</p>
    <p>This is a reminder for your task:</p>
    <table cellpadding="6" style="border-collapse:collapse;font-size:14px">
      <tr><td style="color:#64748b">Task</td><td><strong>${esc(task.subject)}</strong></td></tr>
      <tr><td style="color:#64748b">Type</td><td>${esc(task.type)}</td></tr>
      <tr><td style="color:#64748b">Priority</td><td>${esc(task.priority)}</td></tr>
      <tr><td style="color:#64748b">Due</td><td>${esc(fmtDate(task.dueDate))} (Gulf time)</td></tr>
      ${rel ? `<tr><td style="color:#64748b">Related to</td><td>${esc(rel)}</td></tr>` : ''}
      ${task.description ? `<tr><td style="color:#64748b">Details</td><td>${esc(task.description)}</td></tr>` : ''}
    </table>
    <p><a href="${taskLink(task.id)}">Open the task</a></p>`;
  return { subject, html };
}
