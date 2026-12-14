/**
 * Receivables: invoice payments (receipts), credit notes, and the invoice status /
 * balance that derive from them.
 */
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { HttpError } from '../http';
import { emitAutomation } from '../automation/events';
import { advisoryLock, fmtDate, fmtMoney, inTx, round2, startOfDay, type Db } from './db';
import { invoiceIsPosted, postCreditNote, postInvoice, postPayment } from './posting';
import type { SyncOptions } from './ledger';

export const PAYMENT_METHODS = ['BANK_TRANSFER', 'CHEQUE', 'CASH', 'CARD', 'ONLINE', 'OTHER'];
export const EPS = 0.005;

export function invoiceBalance(inv: { totalAmount: number; amountPaid?: number | null; amountCredited?: number | null }) {
  return round2(inv.totalAmount - (inv.amountPaid || 0) - (inv.amountCredited || 0));
}

/** "RCPT-2026-0001" / "CN-2026-0001" style numbers, serialised per prefix+year. */
export async function nextDocNo(tx: Prisma.TransactionClient, kind: 'RCPT' | 'CN', date: Date) {
  const year = date.getUTCFullYear();
  const prefix = `${kind}-${year}-`;
  await advisoryLock(tx, `doc-no-${prefix}`);
  const last = kind === 'RCPT'
    ? await tx.invoicePayment.findFirst({ where: { receiptNo: { startsWith: prefix } }, orderBy: { receiptNo: 'desc' }, select: { receiptNo: true } })
    : await tx.creditNote.findFirst({ where: { creditNo: { startsWith: prefix } }, orderBy: { creditNo: 'desc' }, select: { creditNo: true } });
  const lastNo = (last as any)?.receiptNo || (last as any)?.creditNo;
  const seq = (lastNo ? parseInt(lastNo.slice(prefix.length), 10) || 0 : 0) + 1;
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

/**
 * Recomputes amountPaid / amountCredited and the derived status of an invoice, then
 * re-posts it. Status rules (docType INVOICE, issued): balance ≤ 0 → PAID; something
 * paid/credited → PARTIALLY_PAID; nothing → SENT, or OVERDUE when past due.
 */
export async function refreshInvoice(invoiceId: string, opts: SyncOptions = {}) {
  const db = opts.db || prisma;
  const inv = await db.invoice.findUnique({ where: { id: invoiceId } });
  if (!inv) return null;
  const [paid, credited, lastPayment] = await Promise.all([
    db.invoicePayment.aggregate({ where: { invoiceId }, _sum: { amount: true } }),
    db.creditNote.aggregate({ where: { invoiceId, status: 'ISSUED' }, _sum: { total: true } }),
    db.invoicePayment.findFirst({ where: { invoiceId }, orderBy: { date: 'desc' }, select: { date: true } }),
  ]);
  const amountPaid = round2(paid._sum.amount || 0);
  const amountCredited = round2(credited._sum.total || 0);
  const data: any = { amountPaid, amountCredited };

  if (inv.docType === 'INVOICE' && !['DRAFT', 'CANCELLED'].includes(inv.status) && inv.totalAmount > EPS) {
    const balance = round2(inv.totalAmount - amountPaid - amountCredited);
    if (balance <= EPS) {
      data.status = 'PAID';
      data.paidDate = inv.status === 'PAID' && inv.paidDate ? inv.paidDate : lastPayment?.date || new Date();
    } else {
      data.paidDate = null;
      if (amountPaid + amountCredited > EPS) data.status = 'PARTIALLY_PAID';
      else if (['PAID', 'PARTIALLY_PAID'].includes(inv.status)) {
        data.status = inv.dueDate && inv.dueDate < startOfDay(new Date()) ? 'OVERDUE' : 'SENT';
      }
    }
  }
  const changed = Object.entries(data).some(([k, v]) => {
    const cur = (inv as any)[k];
    if (v instanceof Date || cur instanceof Date) return String(cur && new Date(cur).getTime()) !== String(v && new Date(v as any).getTime());
    return cur !== v;
  });
  const saved = changed ? await db.invoice.update({ where: { id: invoiceId }, data }) : inv;
  await postInvoice(invoiceId, opts);
  return saved;
}

export interface PaymentInput {
  date?: Date;
  amount: number;
  method?: string;
  reference?: string | null;
  bankAccountId?: string | null;
  notes?: string | null;
}

/** Records a receipt against an invoice (partial or full). Returns the payment. */
export async function recordPayment(
  invoiceId: string,
  input: PaymentInput,
  userId: string | null,
  opts: { db?: Db; allowDraft?: boolean; emit?: boolean } = {},
) {
  const amount = round2(input.amount);
  if (!(amount > 0)) throw new HttpError(400, 'Payment amount must be greater than zero');
  const method = input.method || 'BANK_TRANSFER';
  if (!PAYMENT_METHODS.includes(method)) throw new HttpError(400, `method must be one of ${PAYMENT_METHODS.join(', ')}`);
  const date = input.date || new Date();

  const result = await inTx(opts.db || prisma, async (tx) => {
    await advisoryLock(tx, `invoice-${invoiceId}`);
    const inv = await tx.invoice.findUnique({ where: { id: invoiceId }, include: { client: { select: { companyName: true, email: true } } } });
    if (!inv) throw new HttpError(404, 'Invoice not found');
    if (inv.docType !== 'INVOICE') throw new HttpError(400, 'Payments can only be recorded on tax invoices (not proforma invoices or quotations)');
    if (inv.status === 'CANCELLED') throw new HttpError(400, 'This invoice is cancelled');
    if (inv.status === 'DRAFT' && !opts.allowDraft) throw new HttpError(400, 'Issue (send) the invoice before recording a payment');
    const balance = invoiceBalance(inv);
    if (amount > balance + EPS) {
      throw new HttpError(400, `Amount ${fmtMoney(amount)} exceeds the balance due of ${fmtMoney(balance)}`);
    }
    let bank: { id: string; name: string } | null = null;
    if (input.bankAccountId) {
      const b = await tx.bankAccount.findUnique({ where: { id: input.bankAccountId } });
      if (!b) throw new HttpError(400, 'Bank account not found');
      if (!b.isActive) throw new HttpError(400, 'Bank account is inactive');
      bank = b;
    }
    const receiptNo = await nextDocNo(tx, 'RCPT', date);
    const txn = bank
      ? await tx.accountTransaction.create({
        data: {
          accountId: bank.id, type: 'INVOICE_PAYMENT', amount, date,
          description: `Receipt ${receiptNo} — ${inv.invoiceNo}${inv.client?.companyName ? ` (${inv.client.companyName})` : ''}`,
          relatedInvoiceId: inv.id, createdBy: userId,
        },
      })
      : null;
    const payment = await tx.invoicePayment.create({
      data: {
        receiptNo, invoiceId, date, amount, method,
        reference: input.reference || null, notes: input.notes || null,
        bankAccountId: bank?.id ?? null, accountTransactionId: txn?.id ?? null, createdBy: userId,
      },
    });
    await postPayment(payment.id, { db: tx, userId });
    const updated = await refreshInvoice(inv.id, { db: tx, userId });
    return { payment, invoice: { ...inv, ...updated } };
  });

  if (opts.emit !== false) emitPaymentReceived(result.payment, result.invoice as any);
  return result.payment;
}

/** Deletes a receipt and its bank transaction, reverting the invoice balance/status. */
export async function deletePayment(paymentId: string, userId: string | null, db: Db = prisma) {
  return inTx(db, async (tx) => {
    const p = await tx.invoicePayment.findUnique({ where: { id: paymentId } });
    if (!p) throw new HttpError(404, 'Payment not found');
    await advisoryLock(tx, `invoice-${p.invoiceId}`);
    await tx.invoicePayment.delete({ where: { id: p.id } });
    await postPayment(p.id, { db: tx, userId }); // voids its entry (checks the lock date)
    if (p.accountTransactionId) await tx.accountTransaction.deleteMany({ where: { id: p.accountTransactionId } });
    await refreshInvoice(p.invoiceId, { db: tx, userId });
    return p;
  });
}

export interface CreditNoteInput {
  invoiceId?: string | null;
  clientId?: string | null;
  date?: Date;
  /** Net amount (before VAT). */
  subtotal: number;
  taxRate?: number;
  reason?: string | null;
}

export async function createCreditNote(input: CreditNoteInput, userId: string | null, db: Db = prisma) {
  const subtotal = round2(input.subtotal);
  if (!(subtotal > 0)) throw new HttpError(400, 'Credit amount must be greater than zero');
  const date = input.date || new Date();
  return inTx(db, async (tx) => {
    let clientId = input.clientId || null;
    let taxRate = input.taxRate;
    let currency = 'AED';
    if (input.invoiceId) {
      await advisoryLock(tx, `invoice-${input.invoiceId}`);
      const inv = await tx.invoice.findUnique({ where: { id: input.invoiceId } });
      if (!inv) throw new HttpError(404, 'Invoice not found');
      if (!invoiceIsPosted(inv)) throw new HttpError(400, 'Credit notes can only be raised against issued tax invoices');
      clientId = inv.clientId;
      taxRate = taxRate ?? inv.taxRate;
      currency = inv.currency;
      const tax = round2(subtotal * ((taxRate || 0) / 100));
      const balance = invoiceBalance(inv);
      if (subtotal + tax > balance + EPS) {
        throw new HttpError(400, `Credit total ${fmtMoney(subtotal + tax)} exceeds the invoice balance of ${fmtMoney(balance)}`);
      }
    }
    if (!clientId) throw new HttpError(400, 'invoiceId or clientId is required');
    const client = await tx.client.findUnique({ where: { id: clientId }, select: { id: true } });
    if (!client) throw new HttpError(400, 'Client not found');
    const rate = taxRate ?? 5;
    const tax = round2(subtotal * (rate / 100));
    const creditNo = await nextDocNo(tx, 'CN', date);
    const cn = await tx.creditNote.create({
      data: {
        creditNo, invoiceId: input.invoiceId || null, clientId, date, reason: input.reason || null,
        subtotal, taxRate: rate, tax, total: round2(subtotal + tax), currency, status: 'ISSUED', createdBy: userId,
      },
    });
    await postCreditNote(cn.id, { db: tx, userId });
    if (cn.invoiceId) await refreshInvoice(cn.invoiceId, { db: tx, userId });
    return tx.creditNote.findUnique({ where: { id: cn.id } });
  });
}

export async function voidCreditNote(id: string, userId: string | null, db: Db = prisma) {
  return inTx(db, async (tx) => {
    const cn = await tx.creditNote.findUnique({ where: { id } });
    if (!cn) throw new HttpError(404, 'Credit note not found');
    if (cn.status === 'VOID') throw new HttpError(400, 'Credit note is already void');
    if (cn.invoiceId) await advisoryLock(tx, `invoice-${cn.invoiceId}`);
    await tx.creditNote.update({ where: { id }, data: { status: 'VOID' } });
    await postCreditNote(id, { db: tx, userId });
    if (cn.invoiceId) await refreshInvoice(cn.invoiceId, { db: tx, userId });
    return tx.creditNote.findUnique({ where: { id } });
  });
}

/* ─── Automation events ───────────────────────────────────── */

type InvoiceLike = {
  id: string; invoiceNo: string; totalAmount: number; currency: string; dueDate: Date | null;
  amountPaid?: number; amountCredited?: number;
  billingEmail?: string | null; billingName?: string | null;
  client?: { companyName?: string | null; email?: string | null } | null;
};

async function withClient(inv: InvoiceLike): Promise<InvoiceLike> {
  if (inv.client?.email !== undefined && inv.client?.companyName !== undefined) return inv;
  const full = await prisma.invoice.findUnique({ where: { id: inv.id }, include: { client: { select: { companyName: true, email: true } } } });
  return { ...inv, ...(full || {}) } as InvoiceLike;
}

export function emitInvoiceIssued(invoice: InvoiceLike) {
  void (async () => {
    const inv = await withClient(invoice);
    const companyName = inv.billingName || inv.client?.companyName || '';
    await emitAutomation('INVOICE_ISSUED', {
      type: 'INVOICE', id: inv.id, email: inv.billingEmail || inv.client?.email || null, name: companyName,
    }, {
      invoiceNo: inv.invoiceNo, amount: fmtMoney(inv.totalAmount), currency: inv.currency,
      dueDate: fmtDate(inv.dueDate), companyName,
    });
  })().catch((e) => console.error('[accounting] emit INVOICE_ISSUED', e?.message || e));
}

export function emitPaymentReceived(payment: { receiptNo: string; amount: number; date: Date }, invoice: InvoiceLike) {
  void (async () => {
    const inv = await withClient(invoice);
    const companyName = inv.billingName || inv.client?.companyName || '';
    await emitAutomation('PAYMENT_RECEIVED', {
      type: 'INVOICE', id: inv.id, email: inv.billingEmail || inv.client?.email || null, name: companyName,
    }, {
      invoiceNo: inv.invoiceNo, amountPaid: fmtMoney(payment.amount), paymentAmount: fmtMoney(payment.amount), balanceDue: fmtMoney(invoiceBalance(inv as any)),
      receiptNo: payment.receiptNo, paymentDate: fmtDate(payment.date), currency: inv.currency, companyName,
    }, { dedupeKey: payment.receiptNo });
  })().catch((e) => console.error('[accounting] emit PAYMENT_RECEIVED', e?.message || e));
}
