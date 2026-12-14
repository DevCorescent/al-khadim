// Recurring invoice schedules.
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { body, handler, HttpError, json, query } from '../http';
import { parseDay } from '../accounting/db';
import { FREQUENCIES, generateRecurringInvoice } from '../accounting/recurring';

const include = {
  client: { select: { id: true, companyName: true } },
};

async function withSource(rows: any[]) {
  const ids = rows.map((r) => r.sourceInvoiceId).filter(Boolean);
  const [sources, counts] = await Promise.all([
    ids.length ? prisma.invoice.findMany({ where: { id: { in: ids } }, select: { id: true, invoiceNo: true, totalAmount: true, currency: true, subject: true } }) : [],
    prisma.invoice.groupBy({ by: ['recurringInvoiceId'], where: { recurringInvoiceId: { in: rows.map((r) => r.id) } }, _count: { _all: true } }),
  ]);
  const sMap = new Map<string, any>((sources as any[]).map((s) => [s.id, s] as [string, any]));
  const cMap = new Map(counts.map((c) => [c.recurringInvoiceId, c._count._all]));
  return rows.map((r) => ({ ...r, sourceInvoice: r.sourceInvoiceId ? sMap.get(r.sourceInvoiceId) || null : null, generatedCount: cMap.get(r.id) || 0 }));
}

function parseInput(b: any, partial = false) {
  const data: any = {};
  if (!partial || b.name !== undefined) {
    if (!b.name || !String(b.name).trim()) throw new HttpError(400, 'name is required');
    data.name = String(b.name).trim();
  }
  if (!partial || b.frequency !== undefined) {
    const f = b.frequency || 'MONTHLY';
    if (!FREQUENCIES.includes(f)) throw new HttpError(400, `frequency must be one of ${FREQUENCIES.join(', ')}`);
    data.frequency = f;
  }
  if (b.intervalCount !== undefined) {
    const n = Number(b.intervalCount);
    if (!Number.isInteger(n) || n < 1 || n > 52) throw new HttpError(400, 'intervalCount must be 1–52');
    data.intervalCount = n;
  }
  if (!partial || b.nextRunDate !== undefined) {
    const d = parseDay(b.nextRunDate, 'nextRunDate');
    if (!d) throw new HttpError(400, 'nextRunDate is required');
    data.nextRunDate = d;
  }
  if (b.endDate !== undefined) data.endDate = parseDay(b.endDate, 'endDate') ?? null;
  if (b.dueDays !== undefined) {
    const n = Number(b.dueDays);
    if (!Number.isInteger(n) || n < 0 || n > 365) throw new HttpError(400, 'dueDays must be 0–365');
    data.dueDays = n;
  }
  for (const k of ['autoIssue', 'autoEmail', 'isActive']) if (b[k] !== undefined) data[k] = b[k] === true || b[k] === 'true';
  return data;
}

/* GET /accounting/recurring?clientId= */
export const list = handler(async (req) => {
  await requirePermission(req, 'invoices', 'view', ['finance', 'view']);
  const q = query(req);
  const rows = await prisma.recurringInvoice.findMany({
    where: { ...(q.clientId && { clientId: q.clientId }), ...(q.sourceInvoiceId && { sourceInvoiceId: q.sourceInvoiceId }) },
    include, orderBy: [{ isActive: 'desc' }, { nextRunDate: 'asc' }],
  });
  return json(await withSource(rows));
});

/* GET /accounting/recurring/:id */
export const get = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'invoices', 'view', ['finance', 'view']);
  const r = await prisma.recurringInvoice.findUnique({ where: { id: params.id }, include });
  if (!r) throw new HttpError(404, 'Recurring invoice not found');
  const [row] = await withSource([r]);
  const invoices = await prisma.invoice.findMany({
    where: { recurringInvoiceId: r.id }, orderBy: { issueDate: 'desc' }, take: 50,
    select: { id: true, invoiceNo: true, issueDate: true, dueDate: true, totalAmount: true, amountPaid: true, amountCredited: true, status: true, currency: true },
  });
  return json({ ...row, invoices });
});

/* POST /accounting/recurring  { sourceInvoiceId, name, frequency, intervalCount, nextRunDate, endDate, dueDays, autoIssue, autoEmail } */
export const create = handler(async (req) => {
  const user = await requirePermission(req, 'invoices', 'create');
  const b = await body(req);
  if (!b.sourceInvoiceId) throw new HttpError(400, 'sourceInvoiceId is required');
  const src = await prisma.invoice.findUnique({ where: { id: String(b.sourceInvoiceId) }, select: { id: true, clientId: true, invoiceNo: true, docType: true } });
  if (!src) throw new HttpError(400, 'Source invoice not found');
  const data = parseInput({ ...b, name: b.name || `Recurring ${src.invoiceNo}` });
  if (data.endDate && data.endDate < data.nextRunDate) throw new HttpError(400, 'endDate must be after the first run date');
  if (data.dueDays === undefined) {
    const client = await prisma.client.findUnique({ where: { id: src.clientId }, select: { paymentTermsDays: true } });
    data.dueDays = client?.paymentTermsDays ?? 30;
  }
  const rec = await prisma.recurringInvoice.create({
    data: { ...data, clientId: src.clientId, sourceInvoiceId: src.id, createdBy: user.id },
    include,
  });
  return json(rec, 201);
});

/* PUT /accounting/recurring/:id */
export const update = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'invoices', 'edit');
  const r = await prisma.recurringInvoice.findUnique({ where: { id: params.id } });
  if (!r) throw new HttpError(404, 'Recurring invoice not found');
  const b = await body(req);
  const data = parseInput(b, true);
  if (b.sourceInvoiceId !== undefined) {
    const src = await prisma.invoice.findUnique({ where: { id: String(b.sourceInvoiceId) }, select: { id: true, clientId: true } });
    if (!src) throw new HttpError(400, 'Source invoice not found');
    data.sourceInvoiceId = src.id;
    data.clientId = src.clientId;
  }
  const next = data.nextRunDate || r.nextRunDate;
  const end = data.endDate !== undefined ? data.endDate : r.endDate;
  if (end && end < next) throw new HttpError(400, 'endDate must be after the next run date');
  return json(await prisma.recurringInvoice.update({ where: { id: r.id }, data, include }));
});

/* DELETE /accounting/recurring/:id  (generated invoices are kept) */
export const remove = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'invoices', 'delete');
  const r = await prisma.recurringInvoice.findUnique({ where: { id: params.id } });
  if (!r) throw new HttpError(404, 'Recurring invoice not found');
  await prisma.$transaction([
    prisma.invoice.updateMany({ where: { recurringInvoiceId: r.id }, data: { recurringInvoiceId: null } }),
    prisma.recurringInvoice.delete({ where: { id: r.id } }),
  ]);
  return json({ message: 'Recurring schedule deleted' });
});

/* POST /accounting/recurring/:id/run — generate the next invoice now (dated today) */
export const runNow = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'invoices', 'create');
  const inv = await generateRecurringInvoice(params.id, new Date(), user.id);
  return json(inv, 201);
});
