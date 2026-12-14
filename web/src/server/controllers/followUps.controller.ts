// Ported from api/src/routes/followUps.js — follow-ups are the CRM tasks.
// /api/follow-ups keeps its original shape (a plain array) for older screens;
// /api/tasks (tasks.controller.ts) adds views and counts on top of the same logic.
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { body, handler, HttpError, json, query } from '../http';
import { notifyAssigned, onTaskCompleted, TASK_INCLUDE, taskData } from '../crm/tasks';
import { OPEN_TASK_STATUSES } from '../crm/constants';

const DAY = 86_400_000;
const GULF_OFFSET = 4 * 3_600_000;

/** Start/end of "today" in Gulf time, as UTC instants. */
export function todayBounds(now = new Date()) {
  const local = new Date(now.getTime() + GULF_OFFSET);
  local.setUTCHours(0, 0, 0, 0);
  const start = new Date(local.getTime() - GULF_OFFSET);
  return { start, end: new Date(start.getTime() + DAY) };
}

/** Filters shared by both list endpoints (everything except the view). */
export function taskFilters(q: Record<string, any>, userId: string) {
  const where: any = {};
  const { isCompleted, assignedTo, clientId, candidateId, dealId, contactId, priority, type, status, search } = q;
  if (isCompleted !== undefined && isCompleted !== '') where.isCompleted = isCompleted === 'true';
  if (assignedTo === 'me') where.assignedTo = userId;
  else if (assignedTo === 'none') where.assignedTo = null;
  else if (assignedTo) where.assignedTo = assignedTo;
  if (clientId) where.clientId = clientId;
  if (candidateId) where.candidateId = candidateId;
  if (dealId) where.dealId = dealId;
  if (contactId) where.contactId = contactId;
  if (priority) where.priority = priority;
  if (type) where.type = type;
  if (status) where.status = status;
  if (search) {
    where.OR = [
      { subject: { contains: String(search), mode: 'insensitive' } },
      { description: { contains: String(search), mode: 'insensitive' } },
      { client: { companyName: { contains: String(search), mode: 'insensitive' } } },
    ];
  }
  return where;
}

/** Extra where-clause for a task-centre view. */
export function viewWhere(view: string | undefined, userId: string) {
  const now = new Date();
  const { start, end } = todayBounds(now);
  const open = { status: { in: OPEN_TASK_STATUSES } };
  switch (view) {
    case 'mine':      return { ...open, assignedTo: userId };
    case 'team':      return open;
    case 'overdue':   return { ...open, dueDate: { lt: now } };
    case 'today':     return { ...open, dueDate: { gte: start, lt: end } };
    case 'upcoming':  return { ...open, dueDate: { gte: end } };
    case 'completed': return { status: { in: ['DONE', 'CANCELLED'] } };
    default:          return {};
  }
}

export const list = handler(async (req) => {
  const user = await requirePermission(req, 'clients', 'view');
  const q = query(req);
  const where = { ...taskFilters(q, user.id), ...viewWhere(q.view, user.id) };
  const followUps = await prisma.followUp.findMany({ where, orderBy: { dueDate: 'asc' }, include: TASK_INCLUDE });
  return json(followUps);
});

export const get = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'clients', 'view');
  const task = await prisma.followUp.findUnique({ where: { id: params.id }, include: TASK_INCLUDE });
  if (!task) throw new HttpError(404, 'Task not found');
  return json(task);
});

export const create = handler(async (req) => {
  const user = await requirePermission(req, 'clients', 'create');
  const data = await taskData(await body(req), null);
  if (!data.assignedTo) data.assignedTo = user.id;
  data.createdById = user.id;
  try {
    const task = await prisma.followUp.create({ data, include: TASK_INCLUDE });
    if (task.status === 'DONE') await onTaskCompleted(task, user.id);
    void notifyAssigned(task.id, user.id);
    return json(task, 201);
  } catch (err: any) {
    return json({ error: err.message }, 400);
  }
});

async function applyUpdate(id: string, raw: any, userId: string) {
  const existing = await prisma.followUp.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, 'Task not found');
  const data = await taskData(raw, existing);
  const task = await prisma.followUp.update({ where: { id }, data, include: TASK_INCLUDE });
  if (task.status === 'DONE' && existing.status !== 'DONE') await onTaskCompleted(task, userId);
  if (task.assignedTo && task.assignedTo !== existing.assignedTo) void notifyAssigned(task.id, userId);
  return task;
}

export const update = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'clients', 'edit');
  return json(await applyUpdate(params.id, await body(req), user.id));
});

/* POST /:id/complete { outcome? } — mark done with an outcome. */
export const complete = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'clients', 'edit');
  const { outcome } = await body(req);
  return json(await applyUpdate(params.id, { status: 'DONE', ...(outcome !== undefined && { outcome }) }, user.id));
});

export const remove = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'clients', 'delete');
  try {
    await prisma.followUp.delete({ where: { id: params.id } });
    return json({ message: 'Follow-up deleted' });
  } catch {
    return json({ error: 'Follow-up not found' }, 404);
  }
});
