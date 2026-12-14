/**
 * Ledger backfill / rebuild. Idempotent: safe to run any number of times.
 *
 *  1. ensure the chart of accounts (and a ledger account per bank account)
 *  2. convert legacy "paid" invoices into InvoicePayment rows (linking an existing
 *     INVOICE_PAYMENT bank transaction when there is one)
 *  3. (re)post every invoice, payment, credit note, expense, payroll, manual bank
 *     transaction / transfer and bank opening balance
 *  4. void entries whose source document no longer exists
 */
import { prisma } from '@/lib/prisma';
import { ensureChartOfAccounts, ensureBankLedger, invalidateChartCache } from './chart';
import { inTx, round2 } from './db';
import { syncSourceEntry, type SourceType, type SyncOptions } from './ledger';
import {
  postBankTxn, postCreditNote, postExpense, postExpensePayment, postOpening, postPayment,
  postPayroll, postPayrollPayment,
} from './posting';
import { EPS, nextDocNo, refreshInvoice } from './receivables';
import { trialBalance } from './reports';

export interface RebuildResult {
  chartAccounts: number;
  legacyPaymentsLinked: number;
  paymentsBackfilled: number;
  processed: Record<string, number>;
  voidedOrphans: number;
  postedEntries: Record<string, number>;
  trialBalance: { totalDebit: number; totalCredit: number; balanced: boolean };
  bankReconciliation: { bankAccountId: string; name: string; bankBalance: number; ledgerBalance: number; difference: number }[];
  errors: { source: string; id: string; error: string }[];
  durationMs: number;
}

const METHODS = ['BANK_TRANSFER', 'CHEQUE', 'CASH', 'CARD', 'ONLINE', 'OTHER'];

export async function rebuildLedger(opts: { userId?: string | null; ignoreLock?: boolean } = {}): Promise<RebuildResult> {
  const started = Date.now();
  const errors: RebuildResult['errors'] = [];
  const processed: Record<string, number> = {};
  const sync: SyncOptions = { userId: opts.userId ?? null, ignoreLock: opts.ignoreLock };
  const attempt = async (source: string, id: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
      processed[source] = (processed[source] || 0) + 1;
    } catch (e: any) {
      errors.push({ source, id, error: e?.message || String(e) });
    }
  };

  /* 1. chart */
  invalidateChartCache();
  await ensureChartOfAccounts(true);
  for (const b of await prisma.bankAccount.findMany({ select: { id: true } })) await ensureBankLedger(b.id);

  /* 2a. legacy INVOICE_PAYMENT transactions → InvoicePayment rows */
  let legacyPaymentsLinked = 0;
  const linked = new Set((await prisma.invoicePayment.findMany({ where: { accountTransactionId: { not: null } }, select: { accountTransactionId: true } })).map((p) => p.accountTransactionId!));
  const legacy = await prisma.accountTransaction.findMany({
    where: { type: 'INVOICE_PAYMENT', relatedInvoiceId: { not: null }, amount: { gt: 0 } },
    include: { relatedInvoice: { select: { id: true, docType: true, paymentMethod: true, paymentRef: true } } },
    orderBy: { date: 'asc' },
  });
  for (const t of legacy) {
    if (linked.has(t.id) || !t.relatedInvoice || t.relatedInvoice.docType !== 'INVOICE') continue;
    await attempt('legacyPayment', t.id, () => inTx(prisma, async (tx) => {
      const receiptNo = await nextDocNo(tx, 'RCPT', t.date);
      await tx.invoicePayment.create({
        data: {
          receiptNo, invoiceId: t.relatedInvoice!.id, date: t.date, amount: round2(t.amount),
          method: METHODS.includes(t.relatedInvoice!.paymentMethod) ? t.relatedInvoice!.paymentMethod : 'OTHER',
          reference: t.relatedInvoice!.paymentRef, bankAccountId: t.accountId, accountTransactionId: t.id,
          notes: 'Imported from the bank transaction recorded when the invoice was marked paid', createdBy: t.createdBy,
        },
      });
    }));
    legacyPaymentsLinked++;
  }

  /* 2b. invoices marked PAID with no (or partial) recorded payment → payment for the rest */
  let paymentsBackfilled = 0;
  const paidInvoices = await prisma.invoice.findMany({
    where: { docType: 'INVOICE', status: 'PAID' },
    include: { payments: { select: { amount: true } }, creditNotes: { where: { status: 'ISSUED' }, select: { total: true } } },
  });
  for (const inv of paidInvoices) {
    const settled = inv.payments.reduce((s, p) => s + p.amount, 0) + inv.creditNotes.reduce((s, c) => s + c.total, 0);
    const rest = round2(inv.totalAmount - settled);
    if (rest <= EPS) continue;
    const date = inv.paidDate || inv.updatedAt;
    await attempt('backfillPayment', inv.id, () => inTx(prisma, async (tx) => {
      const receiptNo = await nextDocNo(tx, 'RCPT', date);
      await tx.invoicePayment.create({
        data: {
          receiptNo, invoiceId: inv.id, date, amount: rest,
          method: METHODS.includes(inv.paymentMethod) ? inv.paymentMethod : 'OTHER', reference: inv.paymentRef,
          notes: 'Backfilled: the invoice was marked paid without a bank account (held in Undeposited funds)',
        },
      });
    }));
    paymentsBackfilled++;
  }

  /* 3. (re)post everything */
  const invoices = await prisma.invoice.findMany({ select: { id: true } });
  for (const { id } of invoices) await attempt('invoice', id, () => refreshInvoice(id, sync));

  for (const { id } of await prisma.invoicePayment.findMany({ select: { id: true } })) await attempt('payment', id, () => postPayment(id, sync));
  for (const { id } of await prisma.creditNote.findMany({ select: { id: true } })) await attempt('creditNote', id, () => postCreditNote(id, sync));
  for (const { id } of await prisma.expense.findMany({ select: { id: true } })) {
    await attempt('expense', id, () => postExpense(id, sync));
    await attempt('expensePayment', id, () => postExpensePayment(id, sync));
  }
  for (const { id } of await prisma.payroll.findMany({ select: { id: true } })) {
    await attempt('payroll', id, () => postPayroll(id, sync));
    await attempt('payrollPayment', id, () => postPayrollPayment(id, sync));
  }

  // Bank transactions: pair transfers first so each TRANSFER_IN is matched once.
  const txns = await prisma.accountTransaction.findMany({ orderBy: [{ createdAt: 'asc' }] });
  const ins = txns.filter((t) => t.type === 'TRANSFER_IN');
  const usedIn = new Set<string>();
  for (const t of txns) {
    if (t.type === 'TRANSFER_IN') continue;
    if (t.type === 'TRANSFER_OUT') {
      const match = ins.find((i) => !usedIn.has(i.id) && Math.abs(i.amount + t.amount) < 0.001
        && Math.abs(i.createdAt.getTime() - t.createdAt.getTime()) <= 10_000 && i.description === t.description)
        || ins.find((i) => !usedIn.has(i.id) && Math.abs(i.amount + t.amount) < 0.001 && Math.abs(i.createdAt.getTime() - t.createdAt.getTime()) <= 10_000);
      if (match) usedIn.add(match.id);
      await attempt('bankTransfer', t.id, () => postBankTxn(t.id, { ...sync, pairId: match?.id ?? null }));
      continue;
    }
    await attempt('bankTxn', t.id, () => postBankTxn(t.id, sync));
  }
  // A TRANSFER_IN with no matching TRANSFER_OUT is posted on its own (against Uncategorised).
  for (const i of ins) {
    if (usedIn.has(i.id)) { await attempt('bankTransferIn', i.id, () => syncSourceEntry('BANK', i.id, null, sync)); continue; }
    await attempt('bankTransferIn', i.id, async () => {
      const { sysAccount } = await import('./chart');
      const bank = await ensureBankLedger(i.accountId);
      await syncSourceEntry('BANK', i.id, {
        date: i.date, memo: i.description || 'Unmatched transfer in', reference: 'TRF-UNMATCHED',
        lines: [{ accountId: bank, debit: i.amount }, { accountId: await sysAccount('SUSPENSE'), credit: i.amount }],
      }, sync);
    });
  }
  for (const { id } of await prisma.bankAccount.findMany({ select: { id: true } })) await attempt('opening', id, () => postOpening(id, sync));

  /* 4. void entries whose source is gone */
  let voidedOrphans = 0;
  const sourceTables: [SourceType, () => Promise<{ id: string }[]>][] = [
    ['INVOICE', () => prisma.invoice.findMany({ select: { id: true } })],
    ['PAYMENT', () => prisma.invoicePayment.findMany({ select: { id: true } })],
    ['CREDIT_NOTE', () => prisma.creditNote.findMany({ select: { id: true } })],
    ['EXPENSE', () => prisma.expense.findMany({ select: { id: true } })],
    ['EXPENSE_PAYMENT', () => prisma.expense.findMany({ select: { id: true } })],
    ['PAYROLL', () => prisma.payroll.findMany({ select: { id: true } })],
    ['PAYROLL_PAYMENT', () => prisma.payroll.findMany({ select: { id: true } })],
    ['BANK', () => prisma.accountTransaction.findMany({ select: { id: true } })],
    ['OPENING', () => prisma.bankAccount.findMany({ select: { id: true } })],
  ];
  for (const [type, load] of sourceTables) {
    const ids = new Set((await load()).map((r) => r.id));
    const posted = await prisma.journalEntry.findMany({ where: { sourceType: type, status: 'POSTED' }, select: { sourceId: true } });
    for (const e of posted) {
      if (e.sourceId && !ids.has(e.sourceId)) {
        await attempt('orphan', e.sourceId, () => syncSourceEntry(type, e.sourceId!, null, sync));
        voidedOrphans++;
      }
    }
  }

  /* summary */
  const grouped = await prisma.journalEntry.groupBy({ by: ['sourceType'], where: { status: 'POSTED' }, _count: { _all: true } });
  const postedEntries = Object.fromEntries(grouped.map((g) => [g.sourceType, g._count._all]));
  const tb = await trialBalance(new Date('9999-12-30T00:00:00Z'));
  const banks = await prisma.bankAccount.findMany({ include: { ledgerAccount: { select: { id: true } } } });
  const bankReconciliation = [];
  for (const b of banks) {
    const agg = await prisma.accountTransaction.aggregate({ where: { accountId: b.id }, _sum: { amount: true } });
    const bankBalance = round2(b.openingBalance + (agg._sum.amount || 0));
    const l = b.ledgerAccount
      ? await prisma.journalLine.aggregate({ where: { accountId: b.ledgerAccount.id, entry: { status: 'POSTED' } }, _sum: { debit: true, credit: true } })
      : null;
    const ledgerBalance = round2((l?._sum.debit || 0) - (l?._sum.credit || 0));
    bankReconciliation.push({ bankAccountId: b.id, name: b.name, bankBalance, ledgerBalance, difference: round2(bankBalance - ledgerBalance) });
  }
  return {
    chartAccounts: await prisma.ledgerAccount.count(),
    legacyPaymentsLinked, paymentsBackfilled, processed, voidedOrphans, postedEntries,
    trialBalance: { totalDebit: tb.totalDebit, totalCredit: tb.totalCredit, balanced: tb.balanced },
    bankReconciliation, errors, durationMs: Date.now() - started,
  };
}

