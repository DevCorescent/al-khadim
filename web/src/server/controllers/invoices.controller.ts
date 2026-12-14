// Ported from api/src/routes/invoices.js
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { body, handler, HttpError, json, query } from '../http';
import { pagination, toDate, toNumber } from '../validate';
import { parseUpload } from '../upload';
import { deleteUpload } from '../storage';
import { Prisma } from '@/generated/prisma/client';
import { cleanDesign } from '@/lib/invoiceDesign';
import { DOC_PREFIX, nextNumber, withUniqueRetry } from '../accounting/invoiceNumber';
import { postBankTxn, postInvoice } from '../accounting/posting';
import { syncSourceEntry } from '../accounting/ledger';
import { ensureChartOfAccounts } from '../accounting/chart';
import { EPS, emitInvoiceIssued, emitPaymentReceived, invoiceBalance, recordPayment, refreshInvoice } from '../accounting/receivables';

/* ─── helpers ─────────────────────────────────────────────── */
/** Interactive transactions do several round-trips; allow for a slow database. */
const TX_OPTIONS = { maxWait: 10_000, timeout: 60_000 };
const DOC_TYPES = Object.keys(DOC_PREFIX);
const STATUSES = ['DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED', 'ACCEPTED', 'REJECTED'];
const DISCOUNT_TYPES = ['FIXED', 'PERCENT'];
/** Invoices that have been issued but not yet (fully) paid. */
const OUTSTANDING_STATUSES = ['SENT', 'OVERDUE', 'PARTIALLY_PAID'];

function calcTotals(items: any[] = [], discountVal: any, discountType: any, taxRate: any) {
  const subtotal  = items.reduce((s, i) => s + (parseFloat(i.qty) * parseFloat(i.unitPrice)), 0);
  const discAmt   = discountType === 'PERCENT'
    ? subtotal * (parseFloat(discountVal || 0) / 100)
    : parseFloat(discountVal || 0);
  const taxable   = Math.max(0, subtotal - discAmt);
  const taxAmt    = taxable * (parseFloat(taxRate || 0) / 100);
  const total     = taxable + taxAmt;
  return { subtotal, discount: discAmt, tax: taxAmt, totalAmount: total, amount: subtotal };
}

/** Validates line items and normalises qty/unitPrice/total. */
function normaliseItems(items: any): { description: string; qty: number; unit: string | null; unitPrice: number; total: number; fromDate: Date | null; toDate: Date | null; sortOrder: number }[] {
  if (!Array.isArray(items)) throw new HttpError(400, 'items must be an array');
  return items.map((it: any, idx: number) => {
    if (!it || typeof it !== 'object') throw new HttpError(400, `items[${idx}] is invalid`);
    if (!it.description || !String(it.description).trim()) throw new HttpError(400, `items[${idx}].description is required`);
    const qty       = toNumber(it.qty, `items[${idx}].qty`) ?? 1;
    const unitPrice = toNumber(it.unitPrice, `items[${idx}].unitPrice`) ?? 0;
    return {
      description: String(it.description),
      qty,
      unit:        it.unit || null,
      unitPrice,
      total:       qty * unitPrice,
      fromDate:    toDate(it.fromDate, `items[${idx}].fromDate`) ?? null,
      toDate:      toDate(it.toDate, `items[${idx}].toDate`) ?? null,
      sortOrder:   idx,
    };
  });
}

function checkEnum(value: any, allowed: string[], field: string) {
  if (value !== undefined && !allowed.includes(value)) {
    throw new HttpError(400, `${field} must be one of ${allowed.join(', ')}`);
  }
}

/** [Jan 1, Jan 1 next year) of the given year, validated. */
function yearRange(year: any) {
  const y = parseInt(year, 10);
  if (!Number.isInteger(y) || y < 1900 || y > 9999) throw new HttpError(400, 'year must be a valid year');
  return { gte: new Date(Date.UTC(y, 0, 1)), lt: new Date(Date.UTC(y + 1, 0, 1)) };
}

const includeAll = {
  client: { select: { id: true, companyName: true, contactPerson: true, email: true, phone: true, address: true, city: true, country: true } },
  items: { orderBy: { sortOrder: 'asc' as const } },
};

/* ─── GET /  list ─────────────────────────────────────────── */
export const list = handler(async (req) => {
  await requirePermission(req, 'invoices', 'view');
  const q = query(req);
  const { clientId, status, docType, search, year } = q;
  const where: any = {};
  if (clientId) where.clientId = clientId;
  if (status)   where.status   = status;
  if (docType)  where.docType  = docType;
  if (year)     where.issueDate = yearRange(year);
  if (search) {
    where.OR = [
      { invoiceNo: { contains: search, mode: 'insensitive' } },
      { client: { companyName: { contains: search, mode: 'insensitive' } } },
      { subject: { contains: search, mode: 'insensitive' } },
    ];
  }
  const { skip, limit } = pagination(q, { defaultLimit: 50 });
  const [docs, total] = await Promise.all([
    prisma.invoice.findMany({ where, include: includeAll, orderBy: { createdAt: 'desc' }, skip, take: limit }),
    prisma.invoice.count({ where }),
  ]);
  return json({ data: docs, total });
});

/* ─── GET /stats  financial summary (everything scoped to ?year) ── */
export const stats = handler(async (req) => {
  await requirePermission(req, 'invoices', 'view');
  const { year = new Date().getFullYear() } = query(req);
  const where = { issueDate: yearRange(year) };

  const [all, byClient, byStatus, byType] = await Promise.all([
    prisma.invoice.findMany({ where }),
    prisma.invoice.groupBy({ by: ['clientId'], where: { ...where, docType: 'INVOICE', status: { notIn: ['DRAFT', 'CANCELLED'] } }, _sum: { totalAmount: true }, orderBy: { _sum: { totalAmount: 'desc' } }, take: 10 }),
    prisma.invoice.groupBy({ by: ['status'], where: { ...where, docType: 'INVOICE' }, _sum: { totalAmount: true }, _count: true }),
    prisma.invoice.groupBy({ by: ['docType'], where, _sum: { totalAmount: true }, _count: true }),
  ]);

  // Posted (issued) tax invoices only; amounts collected come from recorded payments.
  const invoices = all.filter((i) => i.docType === 'INVOICE');
  const issued = invoices.filter((i) => !['DRAFT', 'CANCELLED'].includes(i.status));
  const totalInvoiced   = issued.reduce((s, i) => s + i.totalAmount, 0);
  const totalPaid       = issued.reduce((s, i) => s + (i.amountPaid || 0), 0);
  const totalCredited   = issued.reduce((s, i) => s + (i.amountCredited || 0), 0);
  const totalOverdue    = issued.filter((i) => i.status === 'OVERDUE' || (i.dueDate && i.dueDate < new Date() && invoiceBalance(i) > EPS)).reduce((s, i) => s + Math.max(0, invoiceBalance(i)), 0);
  const totalDraft      = invoices.filter((i) => i.status === 'DRAFT').reduce((s, i) => s + i.totalAmount, 0);
  const totalOutstanding = issued.reduce((s, i) => s + Math.max(0, invoiceBalance(i)), 0);

  // Monthly aggregation
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const monthly = months.map((m, idx) => {
    const monthDocs = issued.filter((i) => new Date(i.issueDate).getUTCMonth() === idx);
    return {
      month: m,
      invoiced: monthDocs.reduce((s, i) => s + i.totalAmount, 0),
      paid:     monthDocs.reduce((s, i) => s + (i.amountPaid || 0), 0),
      overdue:  monthDocs.filter((i) => i.status === 'OVERDUE').reduce((s, i) => s + Math.max(0, invoiceBalance(i)), 0),
    };
  });

  // Top clients with names
  const clientIds = byClient.map((c) => c.clientId);
  const clientNames = await prisma.client.findMany({ where: { id: { in: clientIds } }, select: { id: true, companyName: true } });
  const nameMap = Object.fromEntries(clientNames.map((c) => [c.id, c.companyName]));
  const topClients = byClient.map((c) => ({ name: nameMap[c.clientId] || c.clientId, value: c._sum.totalAmount || 0 }));

  return json({
    kpis: { totalInvoiced, totalPaid, totalCredited, totalOverdue, totalDraft, totalOutstanding,
             collectionRate: totalInvoiced ? ((totalPaid / totalInvoiced) * 100).toFixed(1) : '0.0',
             totalDocuments: all.length, invoiceCount: invoices.length },
    monthly,
    topClients,
    byStatus: byStatus.map((s: any) => ({ name: s.status, value: s._sum.totalAmount || 0, count: s._count })),
    byType:   byType.map((t: any) => ({ name: t.docType.replace('_', ' '), value: t._sum.totalAmount || 0, count: t._count })),
  });
});

/* ─── GET /:id ────────────────────────────────────────────── */
export const get = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'invoices', 'view');
  const doc = await prisma.invoice.findUnique({
    where: { id: params.id },
    include: {
      ...includeAll,
      payments: { orderBy: { date: 'asc' } },
      creditNotes: { orderBy: { date: 'asc' } },
    },
  });
  if (!doc) return json({ error: 'Document not found' }, 404);
  const bankIds = Array.from(new Set(doc.payments.map((p) => p.bankAccountId).filter(Boolean))) as string[];
  const banks = bankIds.length ? await prisma.bankAccount.findMany({ where: { id: { in: bankIds } }, select: { id: true, name: true } }) : [];
  const bankName = Object.fromEntries(banks.map((b) => [b.id, b.name]));
  const recurring = doc.recurringInvoiceId
    ? await prisma.recurringInvoice.findUnique({ where: { id: doc.recurringInvoiceId }, select: { id: true, name: true } })
    : await prisma.recurringInvoice.findFirst({ where: { sourceInvoiceId: doc.id }, select: { id: true, name: true } });
  return json({
    ...doc,
    balanceDue: invoiceBalance(doc),
    recurring,
    payments: doc.payments.map((p) => ({ ...p, bankAccountName: p.bankAccountId ? bankName[p.bankAccountId] || null : null })),
  });
});

/** Images that may be printed into invoice HTML: uploads, or the app's own brand assets. */
export const LOGO_PATH = /^(uploads\/images\/[\w-]+\.(png|jpe?g|webp)|brand\/[\w.-]+\.(png|jpe?g|webp))$/i;
const INVOICE_SETTINGS_KEY = 'invoiceSettings';

/* ─── scalar fields helper ────────────────────────────────── */
/** Optional text columns: '' / null clear them. */
const NULLABLE_TEXT = [
  'subject', 'description', 'terms', 'notes',
  'fromName', 'fromAddress', 'fromEmail', 'fromPhone', 'fromTaxNo', 'fromRegNo',
  'billingName', 'billingAddress', 'billingEmail', 'billingPhone', 'billingHsnSac', 'billingTaxNo',
  'paymentTerms', 'fromWebsite', 'fromEmailAlt', 'bankAccountName', 'bankBranch',
  'logoText', 'logoUrl', 'watermark', 'footerText',
  'paymentRef', 'bankName', 'bankAccount', 'bankIBAN', 'bankSwift', 'bankRoutingNo', 'bankSortCode',
];
/** Text columns with a default: '' / null fall back to it. */
const DEFAULTED_TEXT: Record<string, string> = {
  status: 'DRAFT', currency: 'AED', taxLabel: 'VAT', // currency: replaced by companyCurrency() at create
  template: 'classic', primaryColor: '#6366f1', accentColor: '#ffffff', fontFamily: 'helvetica',
  logoShape: 'rounded', tableStyle: 'striped', paymentMethod: 'BANK_TRANSFER',
};
const BOOLEANS: Record<string, boolean> = { showHeader: true, showFooter: true, showSignature: false };

const toBool = (v: any) => v === true || v === 'true' || v === 1 || v === '1' || v === 'on';

/**
 * Invoice header columns from the request body. With `partial`, only the keys
 * that were actually sent are returned (so a status-only update touches only
 * status); otherwise missing keys get their defaults (create).
 */
function scalarFields(rest: any, partial = false, defaultCurrency = DEFAULTED_TEXT.currency) {
  const has = (k: string) => rest[k] !== undefined;
  const out: any = {};
  if (!partial || has('clientId')) out.clientId = rest.clientId;
  for (const k of NULLABLE_TEXT) if (!partial || has(k)) out[k] = rest[k] || null;
  for (const [k, def] of Object.entries(DEFAULTED_TEXT)) {
    if (!partial || has(k)) out[k] = rest[k] || (k === 'currency' ? defaultCurrency : def);
  }
  for (const [k, def] of Object.entries(BOOLEANS)) if (!partial || has(k)) out[k] = has(k) && rest[k] !== null ? toBool(rest[k]) : def;
  if (!partial || has('watermarkOpacity')) {
    const n = toNumber(rest.watermarkOpacity, 'watermarkOpacity');
    out.watermarkOpacity = n !== undefined ? Math.round(n) : 12;
  }
  if (!partial || has('designOptions')) {
    let design;
    try { design = cleanDesign(rest.designOptions, p => LOGO_PATH.test(p)); }
    catch (e: any) { throw new HttpError(400, e.message); }
    out.designOptions = design ?? Prisma.DbNull;
  }
  checkEnum(out.status, STATUSES, 'status');
  // Only a logo uploaded through /invoices/logo: the path is printed into the invoice HTML.
  if (out.logoUrl && !LOGO_PATH.test(String(out.logoUrl))) throw new HttpError(400, 'Invalid logo image');
  if (out.billingHsnSac && !/^\d{2,8}$/.test(String(out.billingHsnSac).trim())) {
    throw new HttpError(400, 'HSN/SAC code must be 2-8 digits');
  }
  return out;
}

/**
 * The company currency from Settings → General (SiteConfig `general.currency`), used
 * when an invoice is saved without one; AED when it isn't set. Read only.
 */
async function companyCurrency(): Promise<string> {
  try {
    const row = await prisma.siteConfig.findUnique({ where: { key: 'general' }, select: { value: true } });
    const c = String((row?.value as any)?.currency || '').trim().toUpperCase();
    return /^[A-Z]{3}$/.test(c) ? c : 'AED';
  } catch {
    return 'AED';
  }
}

/* ─── POST /  create ──────────────────────────────────────── */
export const create = handler(async (req) => {
  const user = await requirePermission(req, 'invoices', 'create');
  const { items = [], discountType = 'FIXED', discount = 0, taxRate = 0, docType = 'INVOICE', accountId, ...rest } = await body(req);
  if (!rest.clientId) return json({ error: 'clientId is required' }, 400);
  checkEnum(docType, DOC_TYPES, 'docType');
  checkEnum(discountType, DISCOUNT_TYPES, 'discountType');
  const discountNum = toNumber(discount, 'discount') ?? 0;
  const taxRateNum  = toNumber(taxRate, 'taxRate') ?? 0;
  const lines       = normaliseItems(items);
  const header      = scalarFields(rest, false, rest.currency ? undefined : await companyCurrency());
  const issueDate   = toDate(rest.issueDate, 'issueDate');
  const dueDate     = toDate(rest.dueDate, 'dueDate');
  const validUntil  = toDate(rest.validUntil, 'validUntil');
  const totals      = calcTotals(lines, discountNum, discountType, taxRateNum);

  if (header.status === 'PARTIALLY_PAID') return json({ error: 'PARTIALLY_PAID is set automatically when a part payment is recorded' }, 400);
  // A tax invoice created as PAID is issued, then a payment for the full amount is recorded.
  const paidOnCreate = docType === 'INVOICE' && header.status === 'PAID';
  if (paidOnCreate) header.status = 'SENT';
  if (paidOnCreate && !(totals.totalAmount > EPS)) return json({ error: 'A zero-value invoice cannot be marked paid' }, 400);
  if (accountId && paidOnCreate) {
    const account = await prisma.bankAccount.findUnique({ where: { id: String(accountId) } });
    if (!account) return json({ error: 'Account not found' }, 400);
    if (!account.isActive) return json({ error: 'Account is inactive' }, 400);
  }

  const client = await prisma.client.findUnique({ where: { id: rest.clientId }, select: { id: true } });
  if (!client) return json({ error: 'Client not found' }, 400);
  if (docType === 'INVOICE') await ensureChartOfAccounts();

  try {
    const { doc, payment } = await withUniqueRetry(async (attempt) => prisma.$transaction(async (tx) => {
      const created = await tx.invoice.create({
        data: {
          invoiceNo: await nextNumber(docType, attempt, rest.designOptions), docType,
          ...header,
          discountType, taxRate: taxRateNum,
          issueDate:  issueDate || new Date(),
          dueDate:    dueDate ?? null,
          validUntil: validUntil ?? null,
          ...(header.status === 'PAID' && { paidDate: new Date() }),
          ...totals,
          items: { create: lines },
        } as any,
      });
      await postInvoice(created.id, { db: tx, userId: user.id });
      let pay = null;
      if (paidOnCreate) {
        pay = await recordPayment(created.id, {
          amount: created.totalAmount,
          date: toDate(rest.paidDate, 'paidDate') || new Date(),
          method: ['BANK_TRANSFER', 'CHEQUE', 'CASH', 'CARD', 'ONLINE', 'OTHER'].includes(created.paymentMethod) ? created.paymentMethod : 'OTHER',
          reference: created.paymentRef,
          bankAccountId: accountId ? String(accountId) : null,
        }, user.id, { db: tx, emit: false });
      }
      return { doc: await tx.invoice.findUnique({ where: { id: created.id }, include: includeAll }), payment: pay };
    }, TX_OPTIONS));
    if (doc && doc.docType === 'INVOICE' && doc.status !== 'DRAFT' && doc.status !== 'CANCELLED') emitInvoiceIssued(doc);
    if (doc && payment) emitPaymentReceived(payment, doc);
    return json(doc, 201);
  } catch (err: any) {
    if (err instanceof HttpError) throw err;
    return json({ error: err.message }, 400);
  }
});

/* ─── PUT /:id  update ────────────────────────────────────── */
export const update = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'invoices', 'edit');
  const { items, discountType, discount, taxRate, accountId, ...rest } = await body(req);
  const existing = await prisma.invoice.findUnique({ where: { id: params.id } });
  if (!existing) return json({ error: 'Not found' }, 404);

  // Only the fields that were sent are updated (status-only saves from the list/detail pages).
  const update: any = scalarFields(rest, true, existing.currency || 'AED');
  if (rest.clientId !== undefined && !rest.clientId) return json({ error: 'clientId cannot be empty' }, 400);
  if (rest.docType !== undefined) {
    checkEnum(rest.docType, DOC_TYPES, 'docType');
    update.docType = rest.docType;
  }
  const issueDate = toDate(rest.issueDate, 'issueDate');
  if (issueDate) update.issueDate = issueDate;
  if (rest.dueDate    !== undefined) update.dueDate    = toDate(rest.dueDate, 'dueDate');
  if (rest.validUntil !== undefined) update.validUntil = toDate(rest.validUntil, 'validUntil');
  checkEnum(discountType, DISCOUNT_TYPES, 'discountType');
  const discountNum = toNumber(discount, 'discount');
  const taxRateNum  = toNumber(taxRate, 'taxRate');
  const lines = items !== undefined ? normaliseItems(items) : undefined;

  const effDocType = update.docType ?? existing.docType;
  const hasMoney = (existing.amountPaid || 0) > EPS || (existing.amountCredited || 0) > EPS;
  const statusChange = update.status !== undefined && update.status !== existing.status;
  if (statusChange && update.status === 'PARTIALLY_PAID') {
    return json({ error: 'PARTIALLY_PAID is set automatically when a part payment is recorded' }, 400);
  }
  if (hasMoney && update.docType !== undefined && update.docType !== existing.docType) {
    return json({ error: 'This invoice has payments or credit notes; remove the payments first before changing its type.' }, 409);
  }
  if (hasMoney && update.clientId !== undefined && update.clientId !== existing.clientId) {
    return json({ error: 'This invoice has payments or credit notes; remove the payments first before changing the client.' }, 409);
  }
  if (hasMoney && statusChange && update.status !== 'PAID') {
    return json({
      error: `This invoice has ${existing.amountPaid > EPS ? 'payments' : 'credit notes'} recorded. Remove the payments first (Payments panel on the invoice) before changing its status to ${update.status}.`,
    }, 409);
  }
  // A tax invoice moved to PAID gets a payment for its full balance (see recordPayment).
  const payInFull = effDocType === 'INVOICE' && statusChange && update.status === 'PAID';
  if (payInFull) update.status = existing.status === 'DRAFT' || existing.status === 'CANCELLED' ? 'SENT' : existing.status;
  if (!statusChange && update.status !== undefined) delete update.status;

  // Non-invoice documents (proforma) keep the old "mark paid → optional bank receipt" behaviour.
  const becomesPaid = effDocType !== 'INVOICE' && update.status === 'PAID' && !existing.paidDate;
  if (accountId && (becomesPaid || payInFull)) {
    const account = await prisma.bankAccount.findUnique({ where: { id: accountId } });
    if (!account) return json({ error: 'Account not found' }, 400);
    if (!account.isActive) return json({ error: 'Account is inactive' }, 400);
  }
  if (update.clientId) {
    const client = await prisma.client.findUnique({ where: { id: update.clientId }, select: { id: true } });
    if (!client) return json({ error: 'Client not found' }, 400);
  }
  await ensureChartOfAccounts();

  try {
    const { doc, payment } = await prisma.$transaction(async (tx) => {
      // Totals are recomputed whenever something they depend on changes.
      if (lines !== undefined || discountNum !== undefined || taxRateNum !== undefined || discountType !== undefined) {
        const effDiscount     = discountNum  ?? existing.discount;
        const effDiscountType = discountType ?? existing.discountType;
        const effTaxRate      = taxRateNum   ?? existing.taxRate;
        // A stored PERCENT discount is kept as an amount, so re-derive the percentage
        // only when the caller didn't send a new one and the type stays PERCENT.
        const baseItems = lines ?? await tx.invoiceItem.findMany({ where: { invoiceId: params.id } });
        let discountArg: number = effDiscount;
        if (discountNum === undefined && effDiscountType === 'PERCENT' && existing.discountType === 'PERCENT' && existing.subtotal) {
          discountArg = (existing.discount / existing.subtotal) * 100;
        }
        const totals = calcTotals(baseItems, discountArg, effDiscountType, effTaxRate);
        Object.assign(update, totals, { discountType: effDiscountType, taxRate: effTaxRate });
        const settled = (existing.amountPaid || 0) + (existing.amountCredited || 0);
        if (totals.totalAmount < settled - EPS) {
          throw new HttpError(409, `The new total (${totals.totalAmount.toFixed(2)}) is less than the ${settled.toFixed(2)} already paid/credited. Remove payments or credit notes first.`);
        }
      }

      if (lines !== undefined) {
        // Replace items
        await tx.invoiceItem.deleteMany({ where: { invoiceId: params.id } });
        await tx.invoiceItem.createMany({ data: lines.map((it) => ({ ...it, invoiceId: params.id })) });
      }

      // Claim the transition to PAID atomically so a concurrent re-save can't post twice.
      let claimedPayment = false;
      if (becomesPaid) {
        const claimed = await tx.invoice.updateMany({ where: { id: params.id, paidDate: null }, data: { paidDate: new Date() } });
        claimedPayment = claimed.count === 1;
      }

      const saved = await tx.invoice.update({ where: { id: params.id }, data: update });

      if (claimedPayment && accountId) {
        const txn = await tx.accountTransaction.create({
          data: {
            accountId,
            type: 'INVOICE_PAYMENT',
            amount: saved.totalAmount,
            description: `Payment received for ${saved.invoiceNo}`,
            relatedInvoiceId: saved.id,
            createdBy: user.id,
          },
        });
        // Advance on a proforma/quotation: Dr bank, Cr customer advances.
        await postBankTxn(txn.id, { db: tx, userId: user.id });
      }

      let pay = null;
      if (payInFull) {
        const balance = invoiceBalance(saved);
        if (balance > EPS) {
          pay = await recordPayment(saved.id, {
            amount: balance,
            date: toDate(rest.paidDate, 'paidDate') || new Date(),
            method: ['BANK_TRANSFER', 'CHEQUE', 'CASH', 'CARD', 'ONLINE', 'OTHER'].includes(saved.paymentMethod) ? saved.paymentMethod : 'OTHER',
            reference: saved.paymentRef,
            bankAccountId: accountId || null,
          }, user.id, { db: tx, emit: false });
        }
      }
      // Re-derive balance/status and keep the ledger entry in sync.
      await refreshInvoice(saved.id, { db: tx, userId: user.id });
      return { doc: await tx.invoice.findUnique({ where: { id: saved.id }, include: includeAll }), payment: pay };
    }, TX_OPTIONS);

    if (doc && doc.docType === 'INVOICE' && existing.status === 'DRAFT' && !['DRAFT', 'CANCELLED'].includes(doc.status)) emitInvoiceIssued(doc);
    if (doc && payment) emitPaymentReceived(payment, doc);
    return json(doc);
  } catch (err: any) {
    if (err instanceof HttpError) throw err;
    if (err?.code === 'P2025') return json({ error: 'Not found' }, 404);
    return json({ error: err.message }, 400);
  }
});

/* ─── DELETE /:id ─────────────────────────────────────────── */
export const remove = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'invoices', 'delete');
  const existing = await prisma.invoice.findUnique({ where: { id: params.id }, select: { id: true } });
  if (!existing) return json({ error: 'Not found' }, 404);
  const [payments, credits] = await Promise.all([
    prisma.invoicePayment.count({ where: { invoiceId: params.id } }),
    prisma.creditNote.count({ where: { invoiceId: params.id, status: 'ISSUED' } }),
  ]);
  if (payments) return json({ error: `This invoice has ${payments} payment(s) recorded. Remove the payments first, or cancel the invoice instead.` }, 409);
  if (credits) return json({ error: 'This invoice has issued credit notes. Void them first, or keep the invoice.' }, 409);
  await prisma.$transaction(async (tx) => {
    await syncSourceEntry('INVOICE', params.id, null, { db: tx, userId: user.id });
    await tx.invoice.delete({ where: { id: params.id } });
  }, TX_OPTIONS);
  return json({ message: 'Deleted' });
});

/* ─── POST /:id/duplicate ─────────────────────────────────── */
export const duplicate = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'invoices', 'create');
  const src   = await prisma.invoice.findUnique({ where: { id: params.id }, include: { items: true } });
  if (!src) return json({ error: 'Not found' }, 404);
  try {
    const { id, createdAt, updatedAt, paidDate, invoiceNo: _no, items: srcItems, amountPaid: _p, amountCredited: _c, recurringInvoiceId: _r, ...srcData } = src;
    const doc = await withUniqueRetry(async (attempt) => prisma.invoice.create({
      data: {
        ...srcData,
        invoiceNo: await nextNumber(src.docType, attempt, src.designOptions),
        designOptions: src.designOptions ?? Prisma.DbNull,
        status: 'DRAFT',
        issueDate: new Date(),
        items: { create: srcItems.map(({ id: _id, invoiceId: _iv, createdAt: _c, ...item }: any) => item) },
      } as any,
      include: includeAll,
    }));
    return json(doc, 201);
  } catch (err: any) {
    return json({ error: err.message }, 400);
  }
});

/* ─── Logo image ──────────────────────────────────────────── */

async function defaultLogo(): Promise<string | null> {
  const row = await prisma.siteConfig.findUnique({ where: { key: INVOICE_SETTINGS_KEY } });
  return ((row?.value as any)?.defaultLogoUrl as string) || null;
}

async function setDefaultLogo(defaultLogoUrl: string | null, userId: string) {
  const row = await prisma.siteConfig.findUnique({ where: { key: INVOICE_SETTINGS_KEY } });
  const value = { ...((row?.value as any) || {}), defaultLogoUrl };
  await prisma.siteConfig.upsert({
    where: { key: INVOICE_SETTINGS_KEY },
    create: { key: INVOICE_SETTINGS_KEY, value, updatedBy: userId },
    update: { value, updatedBy: userId },
  });
}

/* GET /invoices/logo — the company's default invoice logo */
export const getLogo = handler(async (req) => {
  await requirePermission(req, 'invoices', 'view');
  return json({ defaultLogoUrl: await defaultLogo() });
});

/* POST /invoices/logo  (multipart: logo, makeDefault?) — upload a logo image */
export const uploadLogo = handler(async (req) => {
  const user = await requirePermission(req, 'invoices', 'create', ['invoices', 'edit']);
  const { file, body: fields } = await parseUpload(req, ['logo']);
  if (!file) return json({ error: 'Choose an image to upload' }, 400);
  if (!LOGO_PATH.test(file.path)) {
    await deleteUpload(file.path);
    return json({ error: 'The logo must be a PNG, JPG or WebP image' }, 400);
  }
  const makeDefault = [].concat(fields.makeDefault as any)[0] === 'true';
  if (makeDefault) await setDefaultLogo(file.path, user.id);
  return json({ logoUrl: file.path, defaultLogoUrl: makeDefault ? file.path : await defaultLogo() }, 201);
});

/* PUT /invoices/logo  { defaultLogoUrl: string | null } — set or clear the default */
export const setLogo = handler(async (req) => {
  const user = await requirePermission(req, 'invoices', 'create', ['invoices', 'edit']);
  const { defaultLogoUrl } = (await body(req)) || {};
  if (defaultLogoUrl !== null && (typeof defaultLogoUrl !== 'string' || !LOGO_PATH.test(defaultLogoUrl))) {
    return json({ error: 'Invalid logo image' }, 400);
  }
  await setDefaultLogo(defaultLogoUrl, user.id);
  return json({ defaultLogoUrl });
});
