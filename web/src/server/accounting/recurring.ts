/**
 * Recurring invoices: a schedule that copies a source invoice (items, terms, design,
 * billing details) into a new invoice every N weeks/months/quarters/years.
 */
import { prisma } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma/client';
import { HttpError } from '../http';
import { nextNumber, withUniqueRetry } from './invoiceNumber';
import { TX_OPTIONS, startOfDay } from './db';
import { postInvoice } from './posting';
import { emitInvoiceIssued } from './receivables';
import { ensureChartOfAccounts } from './chart';

export const FREQUENCIES = ['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY'];

/** `date` advanced by one period (frequency × intervalCount), keeping month-end days sane. */
export function advanceDate(date: Date, frequency: string, intervalCount = 1): Date {
  const n = Math.max(1, intervalCount || 1);
  const d = new Date(date);
  if (frequency === 'WEEKLY') {
    d.setUTCDate(d.getUTCDate() + 7 * n);
    return d;
  }
  const months = frequency === 'YEARLY' ? 12 * n : frequency === 'QUARTERLY' ? 3 * n : n;
  const day = d.getUTCDate();
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1, d.getUTCHours(), d.getUTCMinutes()));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target;
}

/** Fields never copied from the source invoice. */
const SKIP = new Set([
  'id', 'invoiceNo', 'createdAt', 'updatedAt', 'paidDate', 'status', 'issueDate', 'dueDate', 'validUntil',
  'amountPaid', 'amountCredited', 'recurringInvoiceId', 'items', 'client', 'payments', 'creditNotes', 'accountTransactions',
]);

/** Creates the next invoice of a schedule (dated `runDate`) and advances the schedule. */
export async function generateRecurringInvoice(recurringId: string, runDate = new Date(), userId?: string | null) {
  const rec = await prisma.recurringInvoice.findUnique({ where: { id: recurringId } });
  if (!rec) throw new HttpError(404, 'Recurring invoice not found');
  if (!rec.sourceInvoiceId) throw new HttpError(400, 'This schedule has no source invoice to copy');
  const src = await prisma.invoice.findUnique({ where: { id: rec.sourceInvoiceId }, include: { items: { orderBy: { sortOrder: 'asc' } } } });
  if (!src) throw new HttpError(400, 'The source invoice of this schedule was deleted');
  await ensureChartOfAccounts();

  const issueDate = startOfDay(runDate);
  const dueDate = new Date(issueDate);
  dueDate.setUTCDate(dueDate.getUTCDate() + Math.max(0, rec.dueDays));
  const status = rec.autoIssue ? 'SENT' : 'DRAFT';

  // Service period on items moves along with the schedule (e.g. monthly placements).
  const shift = src.issueDate ? issueDate.getTime() - startOfDay(src.issueDate).getTime() : 0;
  const shiftDate = (d: Date | null) => (d ? new Date(d.getTime() + shift) : null);

  const data: any = {};
  for (const [k, v] of Object.entries(src)) if (!SKIP.has(k)) data[k] = v;

  const invoice = await withUniqueRetry((attempt) => prisma.$transaction(async (tx) => {
    const created = await tx.invoice.create({
      data: {
        ...data,
        designOptions: src.designOptions ?? Prisma.DbNull,
        clientId: rec.clientId,
        invoiceNo: await nextNumber(src.docType, attempt, src.designOptions),
        status, issueDate, dueDate, validUntil: null, paidDate: null,
        amountPaid: 0, amountCredited: 0, recurringInvoiceId: rec.id,
        items: {
          create: src.items.map((it) => ({
            description: it.description, qty: it.qty, unit: it.unit, unitPrice: it.unitPrice, total: it.total,
            fromDate: shiftDate(it.fromDate), toDate: shiftDate(it.toDate), sortOrder: it.sortOrder,
          })),
        },
      },
    });
    await postInvoice(created.id, { db: tx, userId });
    let next = advanceDate(rec.nextRunDate, rec.frequency, rec.intervalCount);
    while (next <= issueDate) next = advanceDate(next, rec.frequency, rec.intervalCount);
    const finished = rec.endDate && next > rec.endDate;
    await tx.recurringInvoice.update({
      where: { id: rec.id },
      data: { lastRunAt: new Date(), runCount: { increment: 1 }, nextRunDate: next, ...(finished && { isActive: false }) },
    });
    return created;
  }, TX_OPTIONS));

  if (rec.autoIssue && rec.autoEmail && invoice.docType === 'INVOICE') emitInvoiceIssued(invoice);
  return invoice;
}

/** Runs every active schedule that is due (called from the accounting sweep). */
export async function runDueRecurring(now = new Date()) {
  const due = await prisma.recurringInvoice.findMany({ where: { isActive: true, nextRunDate: { lte: now } } });
  const results: { id: string; invoiceNo?: string; error?: string }[] = [];
  for (const rec of due) {
    if (rec.endDate && rec.nextRunDate > rec.endDate) {
      await prisma.recurringInvoice.update({ where: { id: rec.id }, data: { isActive: false } });
      continue;
    }
    try {
      // The invoice is dated on its scheduled run day.
      const inv = await generateRecurringInvoice(rec.id, rec.nextRunDate);
      results.push({ id: rec.id, invoiceNo: inv.invoiceNo });
    } catch (e: any) {
      console.error('[accounting] recurring invoice', rec.id, e?.message || e);
      results.push({ id: rec.id, error: e?.message || String(e) });
    }
  }
  return results;
}
