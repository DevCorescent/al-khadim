// Ported from api/src/routes/enquiries.js
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { body, handler, json, query } from '../http';
import { rateLimit } from '../rateLimit';
import { pagination, pickFields } from '../validate';
import { applyChecklistSafely } from '../utils/onboardingDocuments';
import { emitAutomation } from '../automation/events';
import { ensurePrimaryContact } from '../crm/contacts';
import { nextBusinessDay } from '../crm/constants';
import { notifyAssigned } from '../crm/tasks';
import { refreshClientScores, refreshDealScores } from '../crm/scoring';

/** Fields of the public enquiry form (src/app/enquiry/page.tsx). */
const PUBLIC_FIELDS = ['companyName', 'contactName', 'designation', 'email', 'phone', 'service', 'message'] as const;
/** Staff may also move the enquiry through its pipeline. */
const ADMIN_FIELDS = [...PUBLIC_FIELDS, 'status'] as const;
const STATUSES = ['NEW', 'IN_PROGRESS', 'CONVERTED', 'CLOSED'];
const REQUIRED = ['companyName', 'contactName', 'email', 'phone'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Picks the allowed keys, coerces them to trimmed strings ('' → null) and validates them. */
function enquiryData(raw: any, allowed: readonly string[], creating: boolean): { data?: any; error?: string } {
  const data: any = {};
  for (const [k, v] of Object.entries(pickFields(raw, allowed))) {
    const str = v === null ? '' : String(v).trim();
    data[k] = str === '' ? null : str;
  }
  for (const k of REQUIRED) {
    if ((creating || k in data) && !data[k]) return { error: 'Company name, contact name, email and phone are required' };
  }
  if (data.email && !EMAIL_RE.test(data.email)) return { error: 'Please enter a valid email address' };
  if ('status' in data && !STATUSES.includes(data.status)) return { error: `status must be one of ${STATUSES.join(', ')}` };
  return { data };
}

/** Public enquiry / contact form: 10 submissions per IP per 15 minutes. */
const publicLimiter = rateLimit({
  name: 'enquiry-public', windowMs: 15 * 60 * 1000, max: 10,
  message: 'Too many submissions from your network. Please wait a few minutes and try again.',
});

// Public endpoint for contact form
export const createPublic = handler(async (req) => {
  publicLimiter(req);
  const { data, error } = enquiryData(await body(req), PUBLIC_FIELDS, true);
  if (error) return json({ error }, 400);
  try {
    const enquiry = await prisma.clientEnquiry.create({ data });
    void emitAutomation('ENQUIRY_RECEIVED', { type: 'ENQUIRY', id: enquiry.id, email: enquiry.email, name: enquiry.contactName }, {
      companyName: enquiry.companyName, service: enquiry.service || '', message: enquiry.message || '', phone: enquiry.phone,
      contactName: enquiry.contactName, designation: enquiry.designation || '',
    });
    return json({ message: 'Enquiry submitted successfully', id: enquiry.id }, 201);
  } catch (err: any) {
    return json({ error: err.message }, 400);
  }
});

/** Without page/limit the list is a plain array (newest first), capped at this many rows. */
const UNPAGED_MAX = 500;

/**
 * GET /api/enquiries?status=&search=&page=&limit=
 * With `page` or `limit`: `{ data, total, page, limit }` (limit default 20, max 200), like
 * /api/clients and /api/candidates. Without either: the newest UNPAGED_MAX enquiries as a
 * plain array (the original shape).
 */
export const list = handler(async (req) => {
  await requirePermission(req, 'enquiries', 'view');
  const q = query(req);
  const where: any = {};
  if (q.status) {
    const statuses = String(q.status).split(',').filter(Boolean);
    if (statuses.some((st) => !STATUSES.includes(st))) return json({ error: `status must be one of ${STATUSES.join(', ')}` }, 400);
    where.status = statuses.length === 1 ? statuses[0] : { in: statuses };
  }
  const search = typeof q.search === 'string' ? q.search.trim() : '';
  if (search) {
    where.OR = ['companyName', 'contactName', 'email', 'phone', 'service'].map((f) => ({ [f]: { contains: search, mode: 'insensitive' } }));
  }
  const findArgs = {
    where,
    orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
    include: { client: { select: { id: true, companyName: true } }, deal: { select: { id: true, title: true } } },
  };
  if (q.page === undefined && q.limit === undefined) {
    return json(await prisma.clientEnquiry.findMany({ ...findArgs, take: UNPAGED_MAX }));
  }
  const { page, limit, skip } = pagination(q, { defaultLimit: 20, maxLimit: 200 });
  const [data, total] = await Promise.all([
    prisma.clientEnquiry.findMany({ ...findArgs, skip, take: limit }),
    prisma.clientEnquiry.count({ where }),
  ]);
  return json({ data, total, page, limit });
});

/**
 * DELETE /api/enquiries/:id — `enquiries: delete` permission. An enquiry that was
 * converted to a deal can't be deleted (the deal keeps its source link); delete or
 * unlink the deal first. Audit-logged by handler() like every other mutation.
 */
export const remove = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'enquiries', 'delete');
  const enquiry = await prisma.clientEnquiry.findUnique({ where: { id: params.id }, select: { id: true, deal: { select: { id: true } } } });
  if (!enquiry) return json({ error: 'Enquiry not found' }, 404);
  if (enquiry.deal) return json({ error: 'This enquiry was converted to a deal and cannot be deleted.' }, 409);
  await prisma.clientEnquiry.delete({ where: { id: enquiry.id } });
  return json({ message: 'Enquiry deleted' });
});

export const update = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'enquiries', 'edit');
  const { data, error } = enquiryData(await body(req), ADMIN_FIELDS, false);
  if (error) return json({ error }, 400);
  const existing = await prisma.clientEnquiry.findUnique({ where: { id: params.id }, select: { id: true, status: true, deal: { select: { id: true } } } });
  if (!existing) return json({ error: 'Enquiry not found' }, 404);
  // CONVERTED is set only by the Convert action (which creates the client and deal),
  // and a converted enquiry can't be moved back out of it.
  if ('status' in data && data.status !== existing.status) {
    if (data.status === 'CONVERTED') return json({ error: 'Use "Convert to Deal" to convert an enquiry' }, 400);
    if (existing.deal) return json({ error: 'This enquiry has already been converted' }, 400);
  }
  const enquiry = await prisma.clientEnquiry.update({ where: { id: params.id }, data });
  return json(enquiry);
});

/* Convert an enquiry into a Client (find-or-create by email) + a LEAD-stage Deal. */
export const convert = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'enquiries', 'edit');
  await requirePermission(req, 'clients', 'create');
  try {
    const enquiry = await prisma.clientEnquiry.findUnique({ where: { id: params.id }, include: { deal: true } });
    if (!enquiry) return json({ error: 'Enquiry not found' }, 404);
    if (enquiry.deal) return json({ error: 'This enquiry has already been converted' }, 400);

    let clientId = enquiry.clientId;
    let isNewClient = false;
    if (!clientId) {
      const existingClient = await prisma.client.findFirst({ where: { email: { equals: enquiry.email, mode: 'insensitive' } } });
      if (existingClient) {
        clientId = existingClient.id;
      } else {
        const newClient = await prisma.client.create({
          data: {
            companyName: enquiry.companyName,
            contactPerson: enquiry.contactName,
            email: enquiry.email,
            phone: enquiry.phone,
            source: 'Enquiry Form',
            status: 'APPROVED',
            lifecycleStage: 'LEAD',
            ownerId: user.id,
          },
        });
        clientId = newClient.id;
        isNewClient = true;
        await applyChecklistSafely(newClient.id, user.id);
      }
      await prisma.clientEnquiry.update({ where: { id: enquiry.id }, data: { clientId } });
    }

    // The enquirer becomes a contact of the client (the primary one for a new client).
    const client0 = await prisma.client.findUnique({ where: { id: clientId } });
    if (!client0) return json({ error: 'Client not found' }, 400);
    let contact = await prisma.clientContact.findFirst({
      where: { clientId, email: { equals: enquiry.email, mode: 'insensitive' } },
    });
    if (!contact) {
      const hasPrimary = await prisma.clientContact.count({ where: { clientId, isPrimary: true } });
      if (!hasPrimary && client0.email.toLowerCase() !== enquiry.email.toLowerCase()) await ensurePrimaryContact(client0);
      contact = await prisma.clientContact.create({
        data: {
          clientId, name: enquiry.contactName, designation: enquiry.designation, email: enquiry.email,
          phone: enquiry.phone, isPrimary: !hasPrimary && client0.email.toLowerCase() === enquiry.email.toLowerCase(),
        },
      });
    }
    // An existing client with no owner gets the converter; an existing client that was
    // never a customer moves to PROSPECT now that it has an open deal.
    const clientPatch: any = {};
    if (!client0.ownerId) clientPatch.ownerId = user.id;
    if (!isNewClient && ['LEAD', 'INACTIVE', 'CHURNED'].includes(client0.lifecycleStage)) clientPatch.lifecycleStage = 'PROSPECT';
    if (Object.keys(clientPatch).length) await prisma.client.update({ where: { id: clientId }, data: clientPatch });

    const deal = await prisma.deal.create({
      data: {
        title: `${enquiry.companyName} — ${enquiry.service || 'General Enquiry'}`,
        clientId,
        source: 'Enquiry Form',
        enquiryId: enquiry.id,
        stage: 'LEAD',
        probability: 10,
        ownerId: user.id,
        createdBy: user.id,
        contactId: contact.id,
        serviceLine: enquiry.service || null,
        nextStep: `Call back ${enquiry.contactName}`,
        nextStepAt: nextBusinessDay(),
      },
    });
    await prisma.activity.create({
      data: { clientId, dealId: deal.id, type: 'SYSTEM', content: `Deal created from converted enquiry`, createdBy: user.id },
    });

    // First task: call the enquirer back on the next UAE business day.
    const task = await prisma.followUp.create({
      data: {
        type: 'CALL',
        subject: `Call back ${enquiry.contactName}`,
        description: [
          `${enquiry.companyName} enquired about ${enquiry.service || 'our services'}.`,
          enquiry.message ? `Message: ${enquiry.message}` : '',
          `Phone: ${enquiry.phone} · Email: ${enquiry.email}`,
        ].filter(Boolean).join('\n'),
        dueDate: deal.nextStepAt!,
        priority: 'HIGH',
        status: 'OPEN',
        clientId, dealId: deal.id, contactId: contact.id,
        assignedTo: user.id, createdById: user.id,
      },
    });
    void notifyAssigned(task.id, user.id);

    const updatedEnquiry = await prisma.clientEnquiry.update({ where: { id: enquiry.id }, data: { status: 'CONVERTED' } });
    await refreshDealScores([deal.id]).catch(() => {});
    await refreshClientScores([clientId]).catch(() => {});
    const client = await prisma.client.findUnique({ where: { id: clientId } });

    return json({ client, deal, enquiry: updatedEnquiry, contact, task });
  } catch (err: any) {
    return json({ error: err.message }, 400);
  }
});
