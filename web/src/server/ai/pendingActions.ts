/**
 * Proposed actions ("pending actions") for the admin AI assistant.
 *
 * The model can never change data. Its write tools (tools/actions.ts) only build a
 * proposal: a kind, a human-readable preview and a server-side payload of resolved
 * ids. The proposal is stored in the TOOL ChatMessage's `structured.pendingAction`
 * (so it lives in the user's own conversation and nowhere else) and shown as a
 * confirm card. Only POST /api/ai-assistant/actions/:id/confirm runs it, which:
 *   1. finds the proposal in a conversation owned by the caller,
 *   2. atomically claims it (PENDING → EXECUTING) so it can't run twice,
 *   3. re-checks the module permission against the caller's live permissions,
 *   4. runs the EXISTING controller for that operation in-process as the caller
 *      (same validation, same permission check, same automation events / HR logs),
 *   5. records who confirmed it (AuditLog + the row's status) and appends a note to
 *      the conversation so the model knows it happened.
 * The client can only send new values for the fields a kind marks `editable`; the
 * payload itself never comes from the client.
 */
import { randomUUID } from 'crypto';
import { prisma } from '@/lib/prisma';
import { HttpError } from '../http';
import { hasPermission } from '../permissions';
import { callAsStaff } from '../internalAuth';
import * as followUps from '../controllers/followUps.controller';
import * as deals from '../controllers/deals.controller';
import * as activities from '../controllers/activities.controller';
import * as leave from '../controllers/leave.controller';
import * as candidates from '../controllers/candidates.controller';
import * as interviews from '../controllers/interviews.controller';
import * as campaigns from '../controllers/emailCampaigns.controller';
import * as automations from '../controllers/emailAutomations.controller';
import * as timesheets from '../controllers/timesheets.controller';

export type FieldInput = 'text' | 'textarea' | 'date' | 'datetime' | 'number' | 'select';

export interface PendingField {
  key: string;
  label: string;
  /** Display value (also the initial value of an editable input). */
  value: string | number | null;
  editable?: boolean;
  input?: FieldInput;
  options?: string[];
}

export interface PendingAction {
  id: string;
  kind: string;
  title: string;
  summary: string;
  fields: PendingField[];
  permission: { module: string; action: string };
  status: 'PENDING' | 'EXECUTING' | 'CONFIRMED' | 'CANCELLED' | 'FAILED';
  createdAt: string;
  expiresAt: string;
  /** Server-only: resolved ids and values the controller receives. */
  payload: Record<string, any>;
  result?: { message: string; href?: string | null; recordId?: string | null };
  error?: string | null;
  decidedAt?: string;
  decidedBy?: string;
}

interface ActionKind {
  title: string;
  permission: { module: string; action: string };
  /** Runs the existing controller as `userId`; returns the created/updated record. */
  run: (userId: string, p: Record<string, any>) => Promise<any>;
  done: (record: any, p: Record<string, any>) => { message: string; href?: string | null; recordId?: string | null };
}

const TTL_MS = 24 * 60 * 60 * 1000;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
/** Plain text (paragraphs / line breaks) → minimal, escaped email HTML. */
export const textToHtml = (text: string) =>
  String(text || '').trim().split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n');

export const ACTION_KINDS: Record<string, ActionKind> = {
  createTask: {
    title: 'Create task',
    permission: { module: 'clients', action: 'create' },
    run: (uid, p) => callAsStaff(uid, followUps.create, '/api/follow-ups', {
      body: { subject: p.subject, type: p.type, priority: p.priority, dueDate: p.dueDate, description: p.description || undefined, clientId: p.clientId || undefined, dealId: p.dealId || undefined, candidateId: p.candidateId || undefined, assignedTo: p.assignedTo || undefined },
    }),
    done: (r) => ({ message: `Task "${r.subject}" created${r.user?.name ? ` for ${r.user.name}` : ''}, due ${new Date(r.dueDate).toISOString().slice(0, 10)}.`, href: `/admin/crm/tasks?task=${r.id}`, recordId: r.id }),
  },
  createDeal: {
    title: 'Create deal',
    permission: { module: 'clients', action: 'create' },
    run: (uid, p) => callAsStaff(uid, deals.create, '/api/deals', {
      body: { title: p.title, clientId: p.clientId, value: p.value, stage: p.stage, expectedCloseDate: p.expectedCloseDate || undefined, source: p.source || 'AI assistant', serviceLine: p.serviceLine || undefined, headcount: p.headcount || undefined },
    }),
    done: (r) => ({ message: `Deal "${r.title}" created in ${r.stage}.`, href: `/admin/crm/deals/${r.id}`, recordId: r.id }),
  },
  logActivity: {
    title: 'Log client activity',
    permission: { module: 'clients', action: 'create' },
    run: (uid, p) => callAsStaff(uid, activities.create, '/api/activities', { body: { clientId: p.clientId, dealId: p.dealId || undefined, type: p.type, content: p.content } }),
    done: (r, p) => ({ message: `${r.type.charAt(0) + r.type.slice(1).toLowerCase()} logged on ${p.clientName}.`, href: `/admin/crm/clients/${r.clientId}`, recordId: r.id }),
  },
  approveLeave: {
    title: 'Approve leave',
    permission: { module: 'leave', action: 'approve' },
    run: (uid, p) => callAsStaff<{ id: string }>(uid, leave.approve, `/api/leave/${p.leaveId}/approve`, { body: { reason: p.note || undefined }, params: { id: p.leaveId } }),
    done: (r, p) => ({ message: `Leave for ${p.employeeName} approved.`, href: '/admin/leave', recordId: r.id }),
  },
  rejectLeave: {
    title: 'Reject leave',
    permission: { module: 'leave', action: 'reject' },
    run: (uid, p) => callAsStaff<{ id: string }>(uid, leave.reject, `/api/leave/${p.leaveId}/reject`, { body: { reason: p.reason }, params: { id: p.leaveId } }),
    done: (r, p) => ({ message: `Leave for ${p.employeeName} rejected.`, href: '/admin/leave', recordId: r.id }),
  },
  approveTimesheet: {
    title: 'Approve timesheet',
    permission: { module: 'attendance', action: 'edit' },
    run: (uid, p) => callAsStaff<{ id: string }>(uid, timesheets.approve, `/api/timesheets/${p.timesheetId}/approve`, { method: 'POST', params: { id: p.timesheetId } }),
    done: (r, p) => ({ message: `Timesheet of ${p.employeeName} (${p.period}) approved.`, href: '/admin/timesheets', recordId: r?.id || p.timesheetId }),
  },
  createCandidate: {
    title: 'Add candidate',
    permission: { module: 'candidates', action: 'create' },
    run: (uid, p) => callAsStaff(uid, candidates.create, '/api/candidates', {
      body: { firstName: p.firstName, lastName: p.lastName, email: p.email, phone: p.phone, nationality: p.nationality || undefined, currentLocation: p.currentLocation || undefined, headline: p.headline || undefined, source: p.source || 'AI assistant', notes: p.notes || undefined },
    }),
    done: (r) => ({ message: `Candidate ${r.firstName} ${r.lastName} added${r.cvId ? ` (${r.cvId})` : ''}.`, href: `/admin/candidates/${r.id}`, recordId: r.id }),
  },
  scheduleInterview: {
    title: 'Schedule interview',
    permission: { module: 'interviews', action: 'create' },
    run: (uid, p) => callAsStaff(uid, interviews.create, '/api/interviews', {
      body: { candidateId: p.candidateId, jobId: p.jobId, scheduledAt: p.scheduledAt, mode: p.mode, location: p.location || undefined, meetLink: p.meetLink || undefined, interviewers: p.interviewers || undefined, notes: p.notes || undefined },
    }),
    done: (r) => ({ message: `Interview scheduled for ${r.candidate?.firstName || ''} ${r.candidate?.lastName || ''} on ${new Date(r.scheduledAt).toISOString().slice(0, 16).replace('T', ' ')} UTC.`, href: '/admin/interviews', recordId: r.id }),
  },
  draftEmailCampaign: {
    title: 'Draft email campaign',
    permission: { module: 'emails', action: 'create' },
    run: (uid, p) => callAsStaff(uid, campaigns.create, '/api/emails/campaigns', {
      body: { name: p.name, subject: p.subject, html: textToHtml(p.body), targetMode: 'FILTER', recipientType: p.recipientType, filters: {}, ...(p.templateId && { templateId: p.templateId }) },
    }),
    done: (r) => ({ message: `Draft campaign "${r.name}" saved — nothing was sent. Review the audience and content before sending.`, href: `/admin/emails/campaigns/${r.id}/edit`, recordId: r.id }),
  },
  createEmailAutomation: {
    title: 'Create email automation (off)',
    permission: { module: 'emails', action: 'create' },
    run: (uid, p) => callAsStaff(uid, automations.create, '/api/emails/automations', {
      body: {
        name: p.name, description: p.description || 'Created from the AI assistant', trigger: p.trigger, isActive: false, delayMinutes: Number(p.delayMinutes) || 0,
        audience: p.audience, ...(p.templateId ? { templateId: p.templateId } : { subject: p.subject || null, html: p.body ? textToHtml(p.body) : null }),
      },
    }),
    done: (r) => ({ message: `Automation "${r.name}" created and left OFF — review it and switch it on when ready.`, href: '/admin/emails/automations', recordId: r.id }),
  },
};

/** Builds the stored proposal object returned by a proposal tool. */
export function newPendingAction(kind: keyof typeof ACTION_KINDS | string, summary: string, fields: PendingField[], payload: Record<string, any>): PendingAction {
  const def = ACTION_KINDS[kind];
  if (!def) throw new Error(`Unknown action kind ${kind}`);
  const now = Date.now();
  return {
    id: `pa_${randomUUID().replace(/-/g, '')}`,
    kind: String(kind), title: def.title, summary, fields, permission: def.permission,
    status: 'PENDING', createdAt: new Date(now).toISOString(), expiresAt: new Date(now + TTL_MS).toISOString(), payload,
  };
}

/** The proposal without its server-only payload (what the browser and the model see). */
export function publicPendingAction(pa: PendingAction) {
  const { payload: _p, ...rest } = pa;
  return rest;
}

/** Tool result as sent to the browser: strips server-only payloads. */
export function publicResult<T extends Record<string, any>>(result: T): T {
  return result?.pendingAction ? { ...result, pendingAction: publicPendingAction(result.pendingAction) } : result;
}

type StaffUser = { id: string; name?: string | null; role: string; customRole?: string | null; permissions?: any };

async function findOwned(id: string, userId: string) {
  if (typeof id !== 'string' || !/^pa_[a-f0-9]{32}$/.test(id)) throw new HttpError(404, 'Action not found');
  const msg = await prisma.chatMessage.findFirst({
    where: { role: 'TOOL', structured: { path: ['pendingAction', 'id'], equals: id }, conversation: { userId, surface: 'ADMIN' } },
  });
  const pa = (msg?.structured as any)?.pendingAction as PendingAction | undefined;
  if (!msg || !pa) throw new HttpError(404, 'Action not found');
  return { msg, pa };
}

async function setStatus(msgId: string, structured: any, pa: PendingAction, from: PendingAction['status'] | null) {
  const data = { structured: { ...structured, pendingAction: pa } };
  if (!from) return prisma.chatMessage.update({ where: { id: msgId }, data });
  const r = await prisma.chatMessage.updateMany({ where: { id: msgId, structured: { path: ['pendingAction', 'status'], equals: from } }, data });
  return r.count;
}

const EDIT_LIMIT = 5000;

/** Confirms and executes a proposal (see the file header for every check). */
export async function confirmPendingAction(id: string, user: StaffUser, edits: Record<string, unknown> = {}) {
  const { msg, pa } = await findOwned(id, user.id);
  if (pa.status !== 'PENDING') throw new HttpError(409, `This action is already ${pa.status.toLowerCase()}`);
  if (Date.parse(pa.expiresAt) < Date.now()) throw new HttpError(410, 'This proposal has expired — ask the assistant again');
  const def = ACTION_KINDS[pa.kind];
  if (!def) throw new HttpError(400, 'Unknown action');

  // Permission at execution time, against the caller's live permissions (and the controller checks again).
  if (!(await hasPermission(user as any, def.permission.module, def.permission.action))) {
    throw new HttpError(403, "You don't have permission to do this");
  }

  // Apply edits to editable fields only.
  const payload = { ...pa.payload };
  const fields = pa.fields.map((f) => ({ ...f }));
  if (edits && typeof edits === 'object' && !Array.isArray(edits)) {
    for (const f of fields) {
      if (!f.editable || !(f.key in edits)) continue;
      const raw = edits[f.key];
      if (raw !== null && typeof raw !== 'string' && typeof raw !== 'number') continue;
      let v: any = raw === null ? '' : String(raw).slice(0, EDIT_LIMIT);
      if (f.input === 'select' && f.options && !f.options.includes(v)) throw new HttpError(400, `${f.label} must be one of ${f.options.join(', ')}`);
      if (f.input === 'number') { v = v === '' ? null : Number(v); if (v !== null && !Number.isFinite(v)) throw new HttpError(400, `${f.label} must be a number`); }
      payload[f.key] = v;
      f.value = v;
    }
  }

  const structured = msg.structured as any;
  const claimed = await setStatus(msg.id, structured, { ...pa, fields, payload, status: 'EXECUTING' }, 'PENDING');
  if (claimed !== 1) throw new HttpError(409, 'This action is already being processed');

  try {
    const record = await def.run(user.id, payload);
    const result = def.done(record, payload);
    const final: PendingAction = { ...pa, fields, payload, status: 'CONFIRMED', result, error: null, decidedAt: new Date().toISOString(), decidedBy: user.name || user.id };
    await setStatus(msg.id, structured, final, null);
    await prisma.auditLog.create({
      data: { userId: user.id, action: `AI_ACTION_${pa.kind.toUpperCase()}`, module: def.permission.module, recordId: result.recordId || null, newData: { proposalId: pa.id, kind: pa.kind, payload, result } as any },
    }).catch((e) => console.error('[ai actions] audit log failed', e?.message));
    await prisma.chatMessage.create({
      data: { conversationId: msg.conversationId, role: 'ASSISTANT', content: `✅ ${pa.title} — confirmed by ${user.name || 'the user'} and completed: ${result.message}` },
    }).catch(() => {});
    await prisma.chatConversation.update({ where: { id: msg.conversationId }, data: { lastMessageAt: new Date() } }).catch(() => {});
    return publicPendingAction(final);
  } catch (err: any) {
    // Validation/permission failure: back to PENDING with the reason, so the user can edit and retry.
    const message = err?.message || 'The action failed';
    await setStatus(msg.id, structured, { ...pa, fields, payload, status: 'PENDING', error: message }, null).catch(() => {});
    throw new HttpError(err?.status && err.status < 500 ? err.status : 400, message);
  }
}

export async function cancelPendingAction(id: string, user: StaffUser) {
  const { msg, pa } = await findOwned(id, user.id);
  if (pa.status !== 'PENDING') throw new HttpError(409, `This action is already ${pa.status.toLowerCase()}`);
  const final: PendingAction = { ...pa, status: 'CANCELLED', decidedAt: new Date().toISOString(), decidedBy: user.name || user.id };
  const n = await setStatus(msg.id, msg.structured, final, 'PENDING');
  if (n !== 1) throw new HttpError(409, 'This action was already processed');
  return publicPendingAction(final);
}
