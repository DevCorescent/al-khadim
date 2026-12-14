/**
 * Admin API for email automations (Admin → Emails → Automations).
 * Permission module: `emails`.
 */
import { prisma } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma/client';
import { requirePermission } from '../permissions';
import { body, handler, HttpError, json, query } from '../http';
import { pagination, pickFields } from '../validate';
import { sendMail } from '../utils/mailer';
import { getEmailTheme } from '../utils/emailTheme';
import { IDENTITIES } from '../utils/mailer';
import { isTrigger, triggerMeta, TRIGGER_TAGS, COMMON_TAGS, STAFF_ROLES } from '../automation/meta';
import { isMarketing, parseEmailList, renderAutomationEmail, ruleSource, type RuleWithTemplate } from '../automation/engine';
import { automationSweep } from '../automation/sweep';

const FIELDS = [
  'name', 'description', 'trigger', 'isActive', 'delayMinutes', 'templateId', 'subject', 'html',
  'audience', 'staffRoles', 'customEmails', 'conditions', 'module', 'sendOnce',
] as const;
const AUDIENCES = ['SUBJECT', 'STAFF', 'CUSTOM'];

function clean(raw: Record<string, any>, partial: boolean) {
  const f: Record<string, any> = pickFields(raw || {}, FIELDS);
  const data: Record<string, any> = {};
  if (f.name !== undefined) {
    if (typeof f.name !== 'string' || !f.name.trim()) throw new HttpError(400, 'Name is required');
    data.name = f.name.trim().slice(0, 150);
  } else if (!partial) throw new HttpError(400, 'Name is required');
  if (f.description !== undefined) data.description = f.description ? String(f.description).slice(0, 500) : null;
  if (f.trigger !== undefined) {
    if (!isTrigger(String(f.trigger))) throw new HttpError(400, 'Unknown trigger');
    data.trigger = f.trigger;
  } else if (!partial) throw new HttpError(400, 'Trigger is required');
  if (f.isActive !== undefined) data.isActive = !!f.isActive;
  if (f.sendOnce !== undefined) data.sendOnce = !!f.sendOnce;
  if (f.delayMinutes !== undefined) {
    const n = Number(f.delayMinutes);
    if (!Number.isFinite(n) || n < 0 || n > 525_600) throw new HttpError(400, 'Delay must be between 0 and 365 days');
    data.delayMinutes = Math.round(n);
  }
  if (f.templateId !== undefined) data.templateId = f.templateId || null;
  if (f.subject !== undefined) data.subject = f.subject ? String(f.subject).replace(/[\r\n]+/g, ' ').slice(0, 300) : null;
  if (f.html !== undefined) data.html = f.html ? String(f.html) : null;
  if (f.audience !== undefined) {
    if (!AUDIENCES.includes(f.audience)) throw new HttpError(400, 'audience must be SUBJECT, STAFF or CUSTOM');
    data.audience = f.audience;
  }
  if (f.staffRoles !== undefined) {
    if (!Array.isArray(f.staffRoles)) throw new HttpError(400, 'staffRoles must be an array');
    data.staffRoles = f.staffRoles.map(String).filter(Boolean).slice(0, 30);
  }
  if (f.customEmails !== undefined) data.customEmails = f.customEmails ? parseEmailList(String(f.customEmails)).join(', ') : null;
  if (f.conditions !== undefined) {
    if (f.conditions !== null && (typeof f.conditions !== 'object' || Array.isArray(f.conditions))) throw new HttpError(400, 'conditions must be an object');
    data.conditions = f.conditions === null ? Prisma.DbNull : f.conditions;
  }
  if (f.module !== undefined) data.module = IDENTITIES[f.module] ? f.module : 'system';
  return data;
}

async function checkRule(rule: { templateId?: string | null; subject?: string | null; html?: string | null; audience?: string; staffRoles?: string[]; customEmails?: string | null; isActive?: boolean }) {
  if (rule.templateId) {
    const t = await prisma.emailTemplate.findUnique({ where: { id: rule.templateId }, select: { id: true } });
    if (!t) throw new HttpError(400, 'The selected template does not exist');
  }
  if (rule.isActive) {
    if (!rule.templateId && !(rule.subject && rule.html)) throw new HttpError(400, 'Pick a template or write a subject and body before turning the automation on');
    if (rule.audience === 'STAFF' && !rule.staffRoles?.length) throw new HttpError(400, 'Pick at least one staff role');
    if (rule.audience === 'CUSTOM' && !rule.customEmails) throw new HttpError(400, 'Add at least one email address');
  }
}

/* GET /emails/automations/meta — triggers, merge tags, conditions, roles */
export const meta = handler(async (req) => {
  await requirePermission(req, 'emails', 'view');
  const custom = await prisma.customRole.findMany({ select: { name: true } }).catch(() => [] as { name: string }[]);
  const m = triggerMeta();
  return json({ ...m, staffRoles: [...STAFF_ROLES, ...custom.map((c) => c.name)] });
});

/* GET /emails/automations */
export const list = handler(async (req) => {
  await requirePermission(req, 'emails', 'view');
  const rows = await prisma.emailAutomation.findMany({
    orderBy: [{ trigger: 'asc' }, { createdAt: 'asc' }],
    include: { template: { select: { id: true, name: true } } },
  });
  // Delivery stats from the queued emails, per automation.
  const grouped: any[] = await (prisma.scheduledEmail.groupBy as any)({
    by: ['automationId', 'status'], where: { automationId: { not: null } }, _count: true,
  });
  const stats: Record<string, Record<string, number>> = {};
  for (const g of grouped) (stats[g.automationId] ||= {})[g.status] = g._count;
  return json(rows.map((r) => ({ ...r, delivery: stats[r.id] || {} })));
});

/* GET /emails/automations/:id */
export const get = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'emails', 'view');
  const rule = await prisma.emailAutomation.findUnique({
    where: { id: params.id },
    include: { template: { select: { id: true, name: true, subject: true } } },
  });
  if (!rule) return json({ error: 'Automation not found' }, 404);
  const [opened, clicked, sent, failed] = await Promise.all([
    prisma.scheduledEmail.count({ where: { automationId: rule.id, openedAt: { not: null } } }),
    prisma.scheduledEmail.count({ where: { automationId: rule.id, clickedAt: { not: null } } }),
    prisma.scheduledEmail.count({ where: { automationId: rule.id, status: 'SENT' } }),
    prisma.scheduledEmail.count({ where: { automationId: rule.id, status: 'FAILED' } }),
  ]);
  return json({ ...rule, stats: { sent, failed, opened, clicked } });
});

/* POST /emails/automations */
export const create = handler(async (req) => {
  const user = await requirePermission(req, 'emails', 'create');
  const data = clean(await body(req), false);
  await checkRule(data);
  const rule = await prisma.emailAutomation.create({ data: { ...(data as any), createdBy: user.id } });
  return json(rule, 201);
});

/* PUT /emails/automations/:id (also used by the list's on/off toggle) */
export const update = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'emails', 'edit');
  const existing = await prisma.emailAutomation.findUnique({ where: { id: params.id } });
  if (!existing) return json({ error: 'Automation not found' }, 404);
  const data = clean(await body(req), true);
  await checkRule({ ...existing, ...data } as any);
  const rule = await prisma.emailAutomation.update({ where: { id: params.id }, data: data as any });
  return json(rule);
});

/* DELETE /emails/automations/:id */
export const remove = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'emails', 'delete');
  await prisma.emailAutomation.delete({ where: { id: params.id } }).catch(() => null);
  return json({ message: 'Automation deleted' });
});

/* GET /emails/automations/:id/runs — run history + queued emails */
export const runs = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'emails', 'view');
  const { page, limit, skip } = pagination(query(req), { defaultLimit: 20, maxLimit: 100 });
  const [rows, total] = await Promise.all([
    prisma.scheduledEmail.findMany({
      where: { automationId: params.id },
      orderBy: { createdAt: 'desc' },
      skip, take: limit,
      select: {
        id: true, to: true, recipientName: true, subject: true, status: true, error: true, sendAt: true, sentAt: true,
        openedAt: true, clickedAt: true, openCount: true, clickCount: true, createdAt: true,
      },
    }),
    prisma.scheduledEmail.count({ where: { automationId: params.id } }),
  ]);
  return json({ data: rows, total, page, limit });
});

/**
 * POST /emails/automations/test — render a rule (saved by id, or the unsaved
 * editor state) with sample merge values and send it to the signed-in user
 * (or `to`). Nothing is queued, tracked or counted.
 */
export const test = handler(async (req) => {
  const user = await requirePermission(req, 'emails', 'send');
  const b = (await body(req)) || {};
  let rule: RuleWithTemplate;
  if (b.id) {
    const found = await prisma.emailAutomation.findUnique({ where: { id: String(b.id) }, include: { template: true } });
    if (!found) return json({ error: 'Automation not found' }, 404);
    rule = found;
  } else {
    const data = clean({ name: 'Test', trigger: b.trigger, ...b }, false);
    const template = data.templateId ? await prisma.emailTemplate.findUnique({ where: { id: data.templateId } }) : null;
    rule = { id: 'test', audience: 'SUBJECT', staffRoles: [], sendOnce: true, delayMinutes: 0, module: 'system', ...data, template } as any;
  }
  const to = String(b.to || user.email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return json({ error: 'A valid "to" address is required' }, 400);

  const theme = await getEmailTheme();
  const source = ruleSource(rule, theme);
  if (!source.subject || !source.html) return json({ error: 'Pick a template or write a subject and body first' }, 400);
  const sample: Record<string, any> = { brandName: theme.brandName };
  for (const t of [...COMMON_TAGS, ...(TRIGGER_TAGS[rule.trigger] || [])]) sample[t.key] = t.sample;
  sample.interviewDetailsHtml = `<p><strong>Position:</strong> ${sample.jobTitle || 'Site Engineer'}<br/><strong>When:</strong> ${sample.interviewDate || ''} at ${sample.interviewTime || ''} (UAE time)<br/><strong>Where:</strong> Online</p>`;
  sample.recipientName = user.name;
  const { subject, html } = renderAutomationEmail(source, sample, { email: to, name: user.name }, theme, {
    marketing: isMarketing(rule), trackingToken: null,
  });
  await sendMail({ module: rule.module || rule.template?.module || 'system', to, subject: `[Test] ${subject}`, html, kind: isMarketing(rule) ? 'marketing' : 'transactional' });
  return json({ message: `Test sent to ${to}` });
});

/* POST /emails/automations/sweep — run the timed checks now (instead of waiting ≤5 min) */
export const sweep = handler(async (req) => {
  await requirePermission(req, 'emails', 'send');
  await automationSweep();
  return json({ message: 'Timed automations checked' });
});
