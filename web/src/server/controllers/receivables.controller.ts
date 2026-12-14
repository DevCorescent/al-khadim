// Invoice payments (receipts) and credit notes.
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { body, handler, HttpError, json, query } from '../http';
import { pagination, toNumber } from '../validate';
import { parseDay } from '../accounting/db';
import { ensureChartOfAccounts } from '../accounting/chart';
import { createCreditNote, deletePayment, recordPayment, voidCreditNote } from '../accounting/receivables';

const canRecord = (req: any) => requirePermission(req, 'invoices', 'edit', ['finance', 'create']);

/* GET /invoices/:id/payments */
export const listPayments = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'invoices', 'view', ['finance', 'view']);
  const payments = await prisma.invoicePayment.findMany({ where: { invoiceId: params.id }, orderBy: { date: 'asc' } });
  return json(payments);
});

/* POST /invoices/:id/payments  { amount, date, method, bankAccountId?, reference?, notes? } */
export const createPayment = handler<{ id: string }>(async (req, { params }) => {
  const user = await canRecord(req);
  const b = await body(req);
  const amount = toNumber(b.amount, 'amount');
  if (amount === undefined) throw new HttpError(400, 'amount is required');
  await ensureChartOfAccounts();
  const payment = await recordPayment(params.id, {
    amount,
    date: parseDay(b.date, 'date'),
    method: b.method || 'BANK_TRANSFER',
    bankAccountId: b.bankAccountId || null,
    reference: b.reference || null,
    notes: b.notes || null,
  }, user.id);
  return json(payment, 201);
});

/* DELETE /invoices/:id/payments/:paymentId */
export const removePayment = handler<{ id: string; paymentId: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'invoices', 'delete', ['finance', 'delete'], ['finance', 'approve']);
  const p = await prisma.invoicePayment.findUnique({ where: { id: params.paymentId }, select: { invoiceId: true } });
  if (!p || p.invoiceId !== params.id) throw new HttpError(404, 'Payment not found');
  await deletePayment(params.paymentId, user.id);
  return json({ message: 'Payment removed' });
});

/* GET /accounting/payments  — all receipts (filters: clientId, from, to, search) */
export const listAllPayments = handler(async (req) => {
  await requirePermission(req, 'finance', 'view', ['invoices', 'view']);
  const q = query(req);
  const where: any = {};
  if (q.clientId) where.invoice = { clientId: q.clientId };
  const from = parseDay(q.from, 'from');
  const to = parseDay(q.to, 'to');
  if (from || to) where.date = { ...(from && { gte: from }), ...(to && { lte: to }) };
  if (q.search) where.OR = [
    { receiptNo: { contains: q.search, mode: 'insensitive' } },
    { reference: { contains: q.search, mode: 'insensitive' } },
    { invoice: { invoiceNo: { contains: q.search, mode: 'insensitive' } } },
  ];
  const { skip, limit, page } = pagination(q, { defaultLimit: 50 });
  const [data, total] = await Promise.all([
    prisma.invoicePayment.findMany({
      where, skip, take: limit, orderBy: { date: 'desc' },
      include: { invoice: { select: { id: true, invoiceNo: true, currency: true, client: { select: { id: true, companyName: true } } } } },
    }),
    prisma.invoicePayment.count({ where }),
  ]);
  return json({ data, total, page, limit });
});

/* GET /accounting/credit-notes?invoiceId=&clientId= */
export const listCreditNotes = handler(async (req) => {
  await requirePermission(req, 'invoices', 'view', ['finance', 'view']);
  const q = query(req);
  const where: any = {};
  if (q.invoiceId) where.invoiceId = q.invoiceId;
  if (q.clientId) where.clientId = q.clientId;
  if (q.status) where.status = q.status;
  const { skip, limit, page } = pagination(q, { defaultLimit: 50 });
  const [data, total] = await Promise.all([
    prisma.creditNote.findMany({
      where, skip, take: limit, orderBy: { date: 'desc' },
      include: { invoice: { select: { id: true, invoiceNo: true } }, client: { select: { id: true, companyName: true } } },
    }),
    prisma.creditNote.count({ where }),
  ]);
  return json({ data, total, page, limit });
});

/* POST /accounting/credit-notes  { invoiceId? | clientId, date, subtotal, taxRate?, reason? } */
export const createCredit = handler(async (req) => {
  const user = await canRecord(req);
  const b = await body(req);
  const subtotal = toNumber(b.subtotal ?? b.amount, 'subtotal');
  if (subtotal === undefined) throw new HttpError(400, 'subtotal is required');
  await ensureChartOfAccounts();
  const cn = await createCreditNote({
    invoiceId: b.invoiceId || null,
    clientId: b.clientId || null,
    date: parseDay(b.date, 'date'),
    subtotal,
    taxRate: toNumber(b.taxRate, 'taxRate'),
    reason: b.reason || null,
  }, user.id);
  return json(cn, 201);
});

/* POST /accounting/credit-notes/:id/void */
export const voidCredit = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'invoices', 'edit', ['finance', 'edit']);
  return json(await voidCreditNote(params.id, user.id));
});
