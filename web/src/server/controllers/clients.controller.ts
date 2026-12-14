// Ported from api/src/routes/clients.js
import { prisma } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma/client';
import { hasPermission, requirePermission } from '../permissions';
import { body, handler, HttpError, json, query } from '../http';
import { escapeHtml, pagination, pickFields, scalarFields } from '../validate';
import { sendTemplatedMail } from '../utils/templateRenderer';
import { applyChecklistSafely } from '../utils/onboardingDocuments';
import { hasLetter, isEmail, isPhone } from './auth.controller';
import { emitAutomation } from '../automation/events';
import { ensurePrimaryContact, pushClientFieldsToPrimary } from '../crm/contacts';
import { ISSUED_INVOICE_WHERE, LIFECYCLE_STAGES, RATINGS, invoiceBalance } from '../crm/constants';

const INDUSTRY_SELECT = { id: true, key: true, name: true, color: true };

/** Columns staff may set directly; approval state goes through /approve and /reject. */
const CLIENT_FIELDS = scalarFields(Prisma.ClientScalarFieldEnum, [
  'status', 'approvedAt', 'approvedByUserId', 'rejectedAt', 'rejectionReason',
  'leadScore', 'lastContactedAt', // computed by the CRM
]);
const REQUIRED_FIELDS = ['companyName', 'contactPerson', 'email', 'phone'];

/** Whitelists, validates and normalises a create/update payload. */
function clientData(raw: any, partial: boolean) {
  const data: any = pickFields(raw, CLIENT_FIELDS);
  for (const f of REQUIRED_FIELDS) {
    if ((!partial || f in data) && (typeof data[f] !== 'string' || !data[f].trim())) {
      throw new HttpError(400, `${f} is required`);
    }
  }

  // Presence alone let "1234" through as a company name and "adnadn@gmail" as an
  // address, so each required field is also checked for shape. A field absent from a
  // partial update keeps whatever is already stored.
  const given = (f: string) => !partial || f in data;
  if (given('companyName') && !hasLetter(data.companyName)) {
    throw new HttpError(400, 'Company name must contain at least one letter');
  }
  if (given('contactPerson') && !hasLetter(data.contactPerson)) {
    throw new HttpError(400, 'Contact person must contain at least one letter');
  }
  if (given('email') && !isEmail(String(data.email).trim())) {
    throw new HttpError(400, 'Enter a valid email address, for example name@company.com');
  }
  if (given('phone') && !isPhone(data.phone)) {
    throw new HttpError(400, 'Enter a valid phone number (7 to 15 digits, optionally starting with +)');
  }
  if (data.altPhone !== undefined && String(data.altPhone).trim() && !isPhone(data.altPhone)) {
    throw new HttpError(400, 'Enter a valid alternate phone number (7 to 15 digits, optionally starting with +)');
  }
  if (data.email !== undefined) data.email = String(data.email).trim();

  if (data.industryId === '') data.industryId = null;
  if (data.isActive !== undefined) data.isActive = data.isActive === true || data.isActive === 'true';
  if (data.tags !== undefined) {
    const tags = Array.isArray(data.tags) ? data.tags : data.tags === null ? [] : [data.tags];
    data.tags = [...new Set(tags.map((t: any) => String(t).trim()).filter(Boolean))];
  }
  if (data.country === '' || data.country === null) delete data.country; // non-nullable, keeps its default
  // CRM / credit fields
  if (data.ownerId === '') data.ownerId = null;
  if (data.lifecycleStage !== undefined) {
    if (data.lifecycleStage === '' || data.lifecycleStage === null) delete data.lifecycleStage;
    else if (!LIFECYCLE_STAGES.includes(data.lifecycleStage)) throw new HttpError(400, `lifecycleStage must be one of ${LIFECYCLE_STAGES.join(', ')}`);
  }
  if (data.rating !== undefined) {
    if (data.rating === '' || data.rating === null) data.rating = null;
    else if (!RATINGS.includes(data.rating)) throw new HttpError(400, `rating must be one of ${RATINGS.join(', ')}`);
  }
  if (data.trn !== undefined) {
    const trn = data.trn == null ? '' : String(data.trn).replace(/\s/g, '');
    if (trn && !/^\d{15}$/.test(trn)) throw new HttpError(400, 'TRN must be 15 digits');
    data.trn = trn || null;
  }
  if (data.paymentTermsDays !== undefined) {
    if (data.paymentTermsDays === '' || data.paymentTermsDays === null) delete data.paymentTermsDays;
    else {
      const n = Number(data.paymentTermsDays);
      if (!Number.isInteger(n) || n < 0 || n > 365) throw new HttpError(400, 'Payment terms must be 0–365 days');
      data.paymentTermsDays = n;
    }
  }
  if (data.creditLimit !== undefined) {
    if (data.creditLimit === '' || data.creditLimit === null) data.creditLimit = null;
    else {
      const n = Number(data.creditLimit);
      if (!Number.isFinite(n) || n < 0) throw new HttpError(400, 'Credit limit must be a positive number');
      data.creditLimit = n;
    }
  }
  if (data.hsnSac !== undefined) {
    const code = data.hsnSac == null ? '' : String(data.hsnSac).trim();
    if (code && !/^\d{2,8}$/.test(code)) throw new HttpError(400, 'HSN/SAC code must be 2-8 digits');
    data.hsnSac = code || null;
  }
  return data;
}

const OPEN_DOC_STATUSES = ['REQUESTED', 'REJECTED'] as const;

/** `docs` filter on the clients list (Super Admin): which document state to show. */
function documentFilter(docs: string | undefined, now: Date): any {
  switch (docs) {
    case 'pending':  return { documentRequests: { some: { status: { in: [...OPEN_DOC_STATUSES] } } } };
    case 'overdue':  return { documentRequests: { some: { status: { in: [...OPEN_DOC_STATUSES] }, dueDate: { lt: now } } } };
    case 'review':   return { documentRequests: { some: { status: 'UPLOADED' } } };
    case 'complete': return { AND: [{ documentRequests: { some: {} } }, { documentRequests: { every: { status: 'APPROVED' } } }] };
    default:         return null;
  }
}

/**
 * Per-client document status for the given clients, plus totals across all
 * clients (for the "documents outstanding" alerts on the clients page).
 */
async function documentSummaries(clientIds: string[], now: Date) {
  const openOverdue = { status: { in: [...OPEN_DOC_STATUSES] }, dueDate: { lt: now } };
  const [byStatus, overdue, missing, allByStatus, allOverdue, pendingClients, overdueClients] = await Promise.all([
    prisma.clientDocumentRequest.groupBy({ by: ['clientId', 'status'], where: { clientId: { in: clientIds } }, _count: true }),
    prisma.clientDocumentRequest.groupBy({ by: ['clientId'], where: { clientId: { in: clientIds }, ...openOverdue }, _count: true }),
    prisma.clientDocumentRequest.findMany({
      where: { clientId: { in: clientIds }, status: { in: [...OPEN_DOC_STATUSES] } },
      select: { clientId: true, title: true, dueDate: true, status: true },
      orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
    }),
    prisma.clientDocumentRequest.groupBy({ by: ['status'], _count: true }),
    prisma.clientDocumentRequest.count({ where: openOverdue }),
    prisma.clientDocumentRequest.findMany({ where: { status: { in: [...OPEN_DOC_STATUSES] } }, distinct: ['clientId'], select: { clientId: true } }),
    prisma.clientDocumentRequest.findMany({ where: openOverdue, distinct: ['clientId'], select: { clientId: true } }),
  ]);

  const perClient: Record<string, any> = {};
  const blank = () => ({ total: 0, requested: 0, uploaded: 0, approved: 0, rejected: 0, overdue: 0, missing: [] as any[] });
  for (const g of byStatus) {
    const s = (perClient[g.clientId] ||= blank());
    s.total += g._count;
    s[g.status.toLowerCase()] += g._count;
  }
  for (const g of overdue) (perClient[g.clientId] ||= blank()).overdue = g._count;
  for (const m of missing) {
    (perClient[m.clientId] ||= blank()).missing.push({
      title: m.title, dueDate: m.dueDate, rejected: m.status === 'REJECTED', overdue: !!m.dueDate && m.dueDate < now,
    });
  }

  const count = (st: string) => allByStatus.find((g) => g.status === st)?._count || 0;
  const totals = {
    pending: count('REQUESTED') + count('REJECTED'),
    awaitingReview: count('UPLOADED'),
    overdue: allOverdue,
    clientsWithPending: pendingClients.length,
    clientsWithOverdue: overdueClients.length,
  };
  return { perClient, totals };
}

/** Revenue/invoice figures are finance data: only for roles that can see invoices or finance
 * (same rule as the reports overview and the dashboard). */
async function canSeeRevenue(user: Parameters<typeof hasPermission>[0]) {
  return await hasPermission(user, 'invoices', 'view') || await hasPermission(user, 'finance', 'view');
}

export const list = handler(async (req) => {
  const user = await requirePermission(req, 'clients', 'view');
  const revenue = await canSeeRevenue(user);
  const q = query(req);
  const { search, isActive, industry, industryId, status, docs, ownerId, lifecycleStage, rating, sort } = q;
  // Document requests are a Super Admin feature, so only they get the status and filter.
  const seesDocuments = user.role === 'SUPER_ADMIN';
  const now = new Date();
  const { page, limit, skip } = pagination(q, { defaultLimit: 20 });
  const where: any = {};
  if (search) {
    where.OR = [
      { companyName: { contains: search, mode: 'insensitive' } },
      { contactPerson: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
    ];
  }
  if (isActive !== undefined) where.isActive = isActive === 'true';
  if (industry) where.industry = industry;
  if (industryId) where.industryId = industryId;
  if (status) where.status = status;
  if (ownerId === 'none') where.ownerId = null;
  else if (ownerId) where.ownerId = ownerId;
  if (lifecycleStage) where.lifecycleStage = lifecycleStage;
  if (rating) where.rating = rating;
  const docWhere = seesDocuments ? documentFilter(docs, now) : null;
  if (docWhere) Object.assign(where, docWhere.AND ? { AND: [...(where.AND || []), ...docWhere.AND] } : docWhere);

  const [clients, total] = await Promise.all([
    prisma.client.findMany({
      where, skip, take: limit,
      orderBy: sort === 'leadScore' ? [{ leadScore: 'desc' }, { createdAt: 'desc' }]
        : sort === 'name' ? { companyName: 'asc' } : { createdAt: 'desc' },
      include: {
        _count: { select: { jobs: true, followUps: true, invoices: true, enquiries: true, deals: true } },
        invoices: {
          select: { totalAmount: true, status: true, docType: true, amountPaid: true, amountCredited: true, dueDate: true },
          ...(!revenue && { take: 0 }),
        },
        owner: { select: { id: true, name: true } },
        jobs: { select: { status: true } },
        industryRef: { select: INDUSTRY_SELECT },
      },
    }),
    prisma.client.count({ where }),
  ]);

  const enriched = clients.map(({ invoices: _inv, ...c }) => {
    const issued = _inv.filter((i) => i.docType === 'INVOICE' && !['DRAFT', 'CANCELLED'].includes(i.status));
    const outstanding = issued.reduce((s, i) => s + invoiceBalance(i), 0);
    const overdue = issued.filter((i) => i.status === 'OVERDUE' || (i.dueDate && i.dueDate < now)).reduce((s, i) => s + invoiceBalance(i), 0);
    return {
    ...c,
    ...(revenue && {
      outstanding,
      overdueBalance: overdue,
      overCreditLimit: c.creditLimit != null && c.creditLimit > 0 && outstanding > c.creditLimit,
    }),
    invoices: _inv,
    // Same basis as `outstanding` / the detail `financials` block: issued invoices only,
    // paid = money actually received (covers PARTIALLY_PAID too).
    totalRevenue: issued.reduce((s, i) => s + i.totalAmount, 0),
    paidRevenue:  issued.reduce((s, i) => s + (i.amountPaid || 0), 0),
    openJobs:     c.jobs.filter((j) => j.status === 'OPEN').length,
    filledJobs:   c.jobs.filter((j) => j.status === 'FILLED').length,
    };
  });

  if (!seesDocuments) return json({ data: enriched, total, page, limit });
  const { perClient, totals } = await documentSummaries(clients.map((c) => c.id), now);
  return json({
    data: enriched.map((c) => ({ ...c, documents: perClient[c.id] || null })),
    total, page, limit, documentTotals: totals,
  });
});

/* Full client detail with all analytics */
export const detail = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'clients', 'view');
  const revenue = await canSeeRevenue(user);
  try {
    const id = params.id;

    const [client, jobs, followUps, invoices, enquiries, clientUsers, profileShares, lastPayment] = await Promise.all([
      prisma.client.findUnique({
        where: { id },
        include: {
          industryRef: { select: INDUSTRY_SELECT },
          owner: { select: { id: true, name: true, email: true } },
          contacts: { orderBy: [{ isPrimary: 'desc' }, { isDecisionMaker: 'desc' }, { name: 'asc' }] },
        },
      }),
      prisma.job.findMany({
        where: { clientId: id },
        include: {
          applications: {
            include: { candidate: { select: { firstName: true, lastName: true, nationality: true } } },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.followUp.findMany({
        where: { clientId: id },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.invoice.findMany({
        where: { clientId: id },
        orderBy: { createdAt: 'desc' },
        ...(!revenue && { take: 0 }),
      }),
      prisma.clientEnquiry.findMany({
        where: { clientId: id },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.clientUser.findMany({
        where: { clientId: id },
        select: {
          id: true, name: true, email: true, role: true, isActive: true,
          lastLogin: true, acceptedAt: true, inviteExpiresAt: true, createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.profileShare.findMany({
        where: { clientId: id },
        orderBy: { sentAt: 'desc' },
        include: {
          candidate: { select: { id: true, firstName: true, lastName: true, photo: true } },
          job: { select: { id: true, title: true } },
          sentByUser: { select: { id: true, name: true } },
        },
      }),
      revenue
        ? prisma.invoicePayment.findFirst({ where: { invoice: { clientId: id } }, orderBy: { date: 'desc' }, select: { date: true, amount: true, receiptNo: true } })
        : Promise.resolve(null),
    ]);

    if (!client) return json({ error: 'Client not found' }, 404);

    // Receivables (issued invoices only; balance = total − paid − credited)
    const now = new Date();
    const issued = invoices.filter((i) => i.docType === 'INVOICE' && !['DRAFT', 'CANCELLED'].includes(i.status));
    const outstanding = issued.reduce((s, i) => s + invoiceBalance(i), 0);
    const overdueBalance = issued.filter((i) => i.status === 'OVERDUE' || (i.dueDate && i.dueDate < now)).reduce((s, i) => s + invoiceBalance(i), 0);

    // Revenue analytics — same basis as `financials` (balances, not totals by status, so
    // PARTIALLY_PAID and credited invoices are counted correctly).
    const totalRevenue   = issued.reduce((s, i) => s + i.totalAmount, 0);
    const paidRevenue    = issued.reduce((s, i) => s + (i.amountPaid || 0), 0);
    const pendingRevenue = outstanding;
    const overdueRevenue = overdueBalance;
    const financials = revenue ? {
      billed: issued.reduce((s, i) => s + i.totalAmount, 0),
      paid: issued.reduce((s, i) => s + (i.amountPaid || 0), 0),
      credited: issued.reduce((s, i) => s + (i.amountCredited || 0), 0),
      outstanding,
      overdue: overdueBalance,
      openInvoices: issued.filter((i) => invoiceBalance(i) > 0.005).length,
      creditLimit: client.creditLimit,
      creditAvailable: client.creditLimit != null ? client.creditLimit - outstanding : null,
      overCreditLimit: client.creditLimit != null && client.creditLimit > 0 && outstanding > client.creditLimit,
      paymentTermsDays: client.paymentTermsDays,
      lastPayment,
      statementUrl: `/admin/finance/statements?clientId=${client.id}`,
    } : null;

    // Revenue by month (current year)
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const currentYear = new Date().getFullYear();
    const revenueByMonth = months.map((m, idx) => {
      const mi = issued.filter((i) => {
        const d = new Date(i.createdAt);
        return d.getFullYear() === currentYear && d.getMonth() === idx;
      });
      return {
        month: m,
        total: mi.reduce((s, i) => s + i.totalAmount, 0),
        paid:  mi.reduce((s, i) => s + (i.amountPaid || 0), 0),
      };
    });

    // Job analytics
    const totalJobs  = jobs.length;
    const openJobs   = jobs.filter((j) => j.status === 'OPEN').length;
    const filledJobs = jobs.filter((j) => j.status === 'FILLED').length;
    const closedJobs = jobs.filter((j) => j.status === 'CLOSED').length;
    const fillRate   = totalJobs ? ((filledJobs / totalJobs) * 100).toFixed(1) : '0.0';

    // Candidate placements (JOINED applications across client's jobs)
    const placements = jobs.flatMap((j) =>
      j.applications.filter((cj) => cj.status === 'JOINED').map((cj) => ({
        candidateName: `${cj.candidate.firstName} ${cj.candidate.lastName}`,
        nationality: cj.candidate.nationality,
        jobTitle: j.title,
        date: cj.appliedAt,
      })),
    );

    // Follow-up activity
    const totalFollowUps     = followUps.length;
    const completedFollowUps = followUps.filter((f) => f.isCompleted).length;
    const pendingFollowUps   = followUps.filter((f) => !f.isCompleted).length;

    const followUpByType = followUps.reduce((acc: Record<string, number>, f) => {
      acc[f.type] = (acc[f.type] || 0) + 1; return acc;
    }, {});

    // Activity timeline (last 20 events across all entities)
    const timeline = [
      ...invoices.slice(0, 5).map((i) => ({
        type: 'invoice', date: i.createdAt, title: `Invoice ${i.invoiceNo}`,
        subtitle: `AED ${i.totalAmount.toLocaleString()} — ${i.status}`, color: '#6366f1',
      })),
      ...jobs.slice(0, 5).map((j) => ({
        type: 'job', date: j.createdAt, title: `Job: ${j.title}`,
        subtitle: j.status as string, color: '#10b981',
      })),
      ...followUps.slice(0, 5).map((f) => ({
        type: 'followup', date: f.createdAt, title: f.subject,
        subtitle: `${f.type} — ${f.isCompleted ? 'Done' : 'Pending'}`, color: '#f59e0b',
      })),
      ...enquiries.slice(0, 3).map((e) => ({
        type: 'enquiry', date: e.createdAt, title: `Enquiry: ${e.service || 'General'}`,
        subtitle: e.status as string, color: '#a855f7',
      })),
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 20);

    return json({
      client,
      analytics: {
        revenue: { totalRevenue, paidRevenue, pendingRevenue, overdueRevenue, collectionRate: totalRevenue ? ((paidRevenue / totalRevenue) * 100).toFixed(1) : '0.0' },
        jobs: { totalJobs, openJobs, filledJobs, closedJobs, fillRate },
        placements: placements.length,
        followUps: { totalFollowUps, completedFollowUps, pendingFollowUps, byType: Object.entries(followUpByType).map(([name, value]) => ({ name, value })) },
        enquiries: enquiries.length,
      },
      revenueByMonth,
      jobs: jobs.map((j) => ({ ...j, applications: j.applications.slice(0, 5) })),
      invoices,
      followUps,
      enquiries,
      placements,
      timeline,
      clientUsers,
      profileShares,
      financials,
    });
  } catch (err: any) {
    console.error('client detail error', err);
    return json({ error: err.message }, 500);
  }
});

/* Distinct tags across all clients, for a tag-picker autocomplete. */
export const allTags = handler(async (req) => {
  await requirePermission(req, 'clients', 'view');
  const clients = await prisma.client.findMany({ where: { tags: { isEmpty: false } }, select: { tags: true } });
  const all = new Set<string>();
  clients.forEach((c) => c.tags.forEach((t) => all.add(t)));
  return json([...all].sort());
});

export const get = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'clients', 'view');
  const client = await prisma.client.findUnique({
    where: { id: params.id },
    include: {
      jobs: { orderBy: { createdAt: 'desc' }, take: 10 },
      followUps: { orderBy: { dueDate: 'asc' }, take: 10 },
      invoices: { orderBy: { createdAt: 'desc' }, take: 5 },
      industryRef: { select: INDUSTRY_SELECT },
    },
  });
  if (!client) return json({ error: 'Client not found' }, 404);
  return json(client);
});

/**
 * One company per email address, matching what company self-signup already enforces
 * (clientAuth.register). Without it the same company could be added repeatedly, which
 * is what produced the duplicate cards QA reported. Compared case-insensitively.
 */
async function assertEmailNotTaken(email: string, exceptId?: string) {
  const clash = await prisma.client.findFirst({
    where: { email: { equals: email, mode: 'insensitive' }, ...(exceptId && { id: { not: exceptId } }) },
    select: { companyName: true },
  });
  if (clash) {
    throw new HttpError(409, `A client with this email already exists (${clash.companyName})`);
  }
}

export const create = handler(async (req) => {
  const user = await requirePermission(req, 'clients', 'create');
  const data = clientData(await body(req), false);
  await assertEmailNotTaken(data.email);
  if (data.ownerId === undefined) data.ownerId = user.id;
  try {
    // The primary contact is created with the client so the two always exist together.
    const client = await prisma.$transaction(async (tx) => {
      const c = await tx.client.create({ data });
      await ensurePrimaryContact(c, tx as any);
      return c;
    });
    // Staff-added clients start approved, so onboarding documents are requested right away.
    if (client.status === 'APPROVED') await applyChecklistSafely(client.id, user.id);
    return json(client, 201);
  } catch (err: any) {
    return json({ error: err.message }, 400);
  }
});

export const update = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'clients', 'edit');
  const data = clientData(await body(req), true);
  if (data.email !== undefined) await assertEmailNotTaken(data.email, params.id);
  try {
    const client = await prisma.client.update({ where: { id: params.id }, data });
    await pushClientFieldsToPrimary(client.id, data);
    return json(client);
  } catch (err: any) {
    if (err?.code === 'P2025') return json({ error: 'Client not found' }, 404);
    return json({ error: err.message }, 400);
  }
});

export const remove = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'clients', 'delete');
  try {
    await prisma.client.delete({ where: { id: params.id } });
    return json({ message: 'Client deleted' });
  } catch (err: any) {
    if (err?.code === 'P2003') {
      return json({ error: 'This client has linked records (jobs, invoices, deals, ...) and cannot be deleted. Deactivate it instead.' }, 409);
    }
    return json({ error: 'Client not found' }, 404);
  }
});

/* ── Approve a pending self-signup company (super admin / admin only) ── */
export const approve = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'clients', 'edit');
  if (!['SUPER_ADMIN', 'ADMIN'].includes(user.role)) throw new HttpError(403, 'Insufficient permissions');
  try {
    const client = await prisma.client.update({
      where: { id: params.id },
      data: { status: 'APPROVED', approvedAt: new Date(), approvedByUserId: user.id, rejectedAt: null, rejectionReason: null },
    });
    await applyChecklistSafely(client.id, user.id);
    void emitAutomation('CLIENT_APPROVED', { type: 'CLIENT', id: client.id, email: client.email, name: client.contactPerson }, {
      companyName: client.companyName, contactPerson: client.contactPerson,
    });
    sendTemplatedMail({
      templateSlug: 'client-profile-approved',
      to: client.email,
      data: { contactPerson: client.contactPerson, companyName: client.companyName },
    }).catch((e) => console.error('client approve email failed', e));
    return json(client);
  } catch {
    return json({ error: 'Client not found' }, 404);
  }
});

/* ── Reject a pending self-signup company (super admin / admin only) ── */
export const reject = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'clients', 'edit');
  if (!['SUPER_ADMIN', 'ADMIN'].includes(user.role)) throw new HttpError(403, 'Insufficient permissions');
  try {
    const { reason } = await body(req);
    const client = await prisma.client.update({
      where: { id: params.id },
      data: { status: 'REJECTED', rejectedAt: new Date(), rejectionReason: reason || null },
    });
    sendTemplatedMail({
      templateSlug: 'client-profile-rejected',
      to: client.email,
      data: {
        contactPerson: client.contactPerson,
        companyName: client.companyName,
        reasonBlock: reason ? ` Reason: ${escapeHtml(reason)}` : '',
      },
    }).catch((e) => console.error('client reject email failed', e));
    return json(client);
  } catch {
    return json({ error: 'Client not found' }, 404);
  }
});
