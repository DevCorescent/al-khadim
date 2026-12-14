/**
 * Posting rules (accrual basis). Each `post*` function recomputes the journal lines
 * for one source document from the database and syncs them via `syncSourceEntry`.
 * Call them inside the same transaction that changes the document (pass `db: tx`).
 */
import { prisma } from '@/lib/prisma';
import { ensureBankLedger, expenseAccount, sysAccount } from './chart';
import { round2, type Db } from './db';
import { syncSourceEntry, type LineInput, type SyncOptions } from './ledger';
import { getAccountingSettings } from './settings';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Invoice states that are posted to the ledger. */
export function invoiceIsPosted(inv: { docType: string; status: string }) {
  return inv.docType === 'INVOICE' && !['DRAFT', 'CANCELLED'].includes(inv.status);
}

async function revenueAccount(db: Db): Promise<string> {
  const { defaultRevenueAccountId } = await getAccountingSettings(db);
  if (defaultRevenueAccountId) {
    const acc = await db.ledgerAccount.findUnique({ where: { id: defaultRevenueAccountId }, select: { id: true, type: true } });
    if (acc && acc.type === 'INCOME') return acc.id;
  }
  return sysAccount('SALES');
}

/** Bank ledger account for a BankAccount id, or UNDEPOSITED when none. */
async function cashAccount(bankAccountId: string | null | undefined, db: Db) {
  return bankAccountId ? ensureBankLedger(bankAccountId, db) : sysAccount('UNDEPOSITED');
}

/* ─── Invoices ─────────────────────────────────────────────── */
export async function postInvoice(invoiceId: string, opts: SyncOptions = {}) {
  const db = opts.db || prisma;
  const inv = await db.invoice.findUnique({ where: { id: invoiceId }, include: { client: { select: { companyName: true } } } });
  if (!inv || !invoiceIsPosted(inv)) return syncSourceEntry('INVOICE', invoiceId, null, opts);
  const total = round2(inv.totalAmount);
  const tax = round2(inv.tax);
  const net = round2(total - tax);
  const who = inv.client?.companyName || inv.billingName || '';
  const lines: LineInput[] = [
    { accountId: await sysAccount('AR'), debit: total, clientId: inv.clientId, description: `${inv.invoiceNo} ${who}`.trim() },
    { accountId: await revenueAccount(db), credit: net, clientId: inv.clientId, description: inv.subject || `Invoice ${inv.invoiceNo}` },
    { accountId: await sysAccount('VAT_OUTPUT'), credit: tax, clientId: inv.clientId, description: `Output VAT ${inv.taxRate}% — ${inv.invoiceNo}` },
  ];
  return syncSourceEntry('INVOICE', invoiceId, {
    date: inv.issueDate, memo: `Invoice ${inv.invoiceNo}${who ? ` — ${who}` : ''}`, reference: inv.invoiceNo, lines,
  }, opts);
}

/* ─── Invoice payments ─────────────────────────────────────── */
export async function postPayment(paymentId: string, opts: SyncOptions = {}) {
  const db = opts.db || prisma;
  const p = await db.invoicePayment.findUnique({
    where: { id: paymentId },
    include: { invoice: { select: { invoiceNo: true, clientId: true, docType: true, client: { select: { companyName: true } } } } },
  });
  if (!p) return syncSourceEntry('PAYMENT', paymentId, null, opts);
  let bankId = p.bankAccountId;
  if (p.accountTransactionId) {
    const t = await db.accountTransaction.findUnique({ where: { id: p.accountTransactionId }, select: { accountId: true } });
    bankId = t?.accountId ?? bankId;
  } else {
    bankId = null; // no bank movement recorded → undeposited funds
  }
  const amount = round2(p.amount);
  const counter = p.invoice.docType === 'INVOICE' ? await sysAccount('AR') : await sysAccount('CUSTOMER_ADVANCES');
  const entry = await syncSourceEntry('PAYMENT', paymentId, {
    date: p.date,
    memo: `Receipt ${p.receiptNo} — ${p.invoice.invoiceNo}${p.invoice.client?.companyName ? ` (${p.invoice.client.companyName})` : ''}`,
    reference: p.receiptNo,
    lines: [
      { accountId: await cashAccount(bankId, db), debit: amount, clientId: p.invoice.clientId, description: `${p.method}${p.reference ? ` ${p.reference}` : ''}` },
      { accountId: counter, credit: amount, clientId: p.invoice.clientId, description: `Payment for ${p.invoice.invoiceNo}` },
    ],
  }, opts);
  if (entry && p.journalEntryId !== entry.id) {
    await db.invoicePayment.update({ where: { id: p.id }, data: { journalEntryId: entry.id } });
  }
  return entry;
}

/* ─── Credit notes ─────────────────────────────────────────── */
export async function postCreditNote(creditNoteId: string, opts: SyncOptions = {}) {
  const db = opts.db || prisma;
  const cn = await db.creditNote.findUnique({ where: { id: creditNoteId }, include: { invoice: { select: { invoiceNo: true } }, client: { select: { companyName: true } } } });
  if (!cn || cn.status !== 'ISSUED') return syncSourceEntry('CREDIT_NOTE', creditNoteId, null, opts);
  const total = round2(cn.total);
  const tax = round2(cn.tax);
  const ref = cn.invoice?.invoiceNo ? ` against ${cn.invoice.invoiceNo}` : '';
  const entry = await syncSourceEntry('CREDIT_NOTE', creditNoteId, {
    date: cn.date,
    memo: `Credit note ${cn.creditNo}${ref} — ${cn.client.companyName}`,
    reference: cn.creditNo,
    lines: [
      { accountId: await revenueAccount(db), debit: round2(total - tax), clientId: cn.clientId, description: cn.reason || `Credit note ${cn.creditNo}` },
      { accountId: await sysAccount('VAT_OUTPUT'), debit: tax, clientId: cn.clientId, description: `Output VAT reversal — ${cn.creditNo}` },
      { accountId: await sysAccount('AR'), credit: total, clientId: cn.clientId, description: `${cn.creditNo}${ref}` },
    ],
  }, opts);
  if (entry && cn.journalEntryId !== entry.id) await db.creditNote.update({ where: { id: cn.id }, data: { journalEntryId: entry.id } });
  return entry;
}

/* ─── Expenses ─────────────────────────────────────────────── */
export async function postExpense(expenseId: string, opts: SyncOptions = {}) {
  const db = opts.db || prisma;
  const e = await db.expense.findUnique({ where: { id: expenseId } });
  if (!e || !['APPROVED', 'PAID'].includes(e.status)) return syncSourceEntry('EXPENSE', expenseId, null, opts);
  const vendor = e.vendor || null;
  return syncSourceEntry('EXPENSE', expenseId, {
    date: e.date,
    memo: `Expense ${e.expenseNo}${vendor ? ` — ${vendor}` : ''}: ${e.description}`.slice(0, 250),
    reference: e.expenseNo,
    lines: [
      { accountId: await expenseAccount(e.category), debit: round2(e.amount), vendor, description: e.description },
      { accountId: await sysAccount('VAT_INPUT'), debit: round2(e.taxAmount), vendor, description: `Input VAT — ${e.expenseNo}` },
      { accountId: await sysAccount('AP'), credit: round2(e.amount + e.taxAmount), vendor, description: e.expenseNo },
    ],
  }, opts);
}

export async function postExpensePayment(expenseId: string, opts: SyncOptions = {}) {
  const db = opts.db || prisma;
  const e = await db.expense.findUnique({ where: { id: expenseId } });
  if (!e || e.status !== 'PAID') return syncSourceEntry('EXPENSE_PAYMENT', expenseId, null, opts);
  const txns = await db.accountTransaction.findMany({ where: { relatedExpenseId: expenseId, type: 'EXPENSE_PAYMENT' } });
  const total = round2(e.amount + e.taxAmount);
  const lines: LineInput[] = [{ accountId: await sysAccount('AP'), debit: total, vendor: e.vendor, description: e.expenseNo }];
  let fromBanks = 0;
  for (const t of txns) {
    const amt = round2(-t.amount);
    fromBanks += amt;
    lines.push({ accountId: await ensureBankLedger(t.accountId, db), credit: amt, vendor: e.vendor, description: t.description || e.expenseNo });
  }
  const rest = round2(total - fromBanks);
  if (Math.abs(rest) >= 0.005) lines.push({ accountId: await sysAccount('UNDEPOSITED'), credit: rest, vendor: e.vendor, description: 'Paid without a bank account' });
  return syncSourceEntry('EXPENSE_PAYMENT', expenseId, {
    date: e.paidDate || e.updatedAt, memo: `Payment of ${e.expenseNo}${e.vendor ? ` — ${e.vendor}` : ''}`, reference: e.paymentRef || e.expenseNo, lines,
  }, opts);
}

/* ─── Payroll ──────────────────────────────────────────────── */
function payrollPeriodEnd(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0));
}

export async function postPayroll(payrollId: string, opts: SyncOptions = {}) {
  const db = opts.db || prisma;
  const p = await db.payroll.findUnique({ where: { id: payrollId }, include: { employee: { select: { firstName: true, lastName: true, employeeId: true } } } });
  if (!p || !['APPROVED', 'PAID'].includes(p.status)) return syncSourceEntry('PAYROLL', payrollId, null, opts);
  const name = `${p.employee.firstName} ${p.employee.lastName}`.trim();
  const period = `${MONTHS[p.month - 1]} ${p.year}`;
  return syncSourceEntry('PAYROLL', payrollId, {
    date: payrollPeriodEnd(p.year, p.month),
    memo: `Payroll ${period} — ${name}`,
    reference: `PAY-${p.year}-${String(p.month).padStart(2, '0')}-${p.employee.employeeId}`,
    lines: [
      { accountId: await sysAccount('SALARIES'), debit: round2(p.grossSalary), employeeId: p.employeeId, description: `Gross salary ${period}` },
      { accountId: await sysAccount('PAYROLL_PAYABLE'), credit: round2(p.netSalary), employeeId: p.employeeId, description: `Net pay ${period}` },
      { accountId: await sysAccount('PAYROLL_DEDUCTIONS'), credit: round2(p.deductions), employeeId: p.employeeId, description: `Deductions ${period}` },
    ],
  }, opts);
}

export async function postPayrollPayment(payrollId: string, opts: SyncOptions = {}) {
  const db = opts.db || prisma;
  const p = await db.payroll.findUnique({ where: { id: payrollId }, include: { employee: { select: { firstName: true, lastName: true } } } });
  if (!p || p.status !== 'PAID') return syncSourceEntry('PAYROLL_PAYMENT', payrollId, null, opts);
  const txns = await db.accountTransaction.findMany({ where: { relatedPayrollId: payrollId, type: 'PAYROLL_PAYMENT' } });
  const net = round2(p.netSalary);
  const name = `${p.employee.firstName} ${p.employee.lastName}`.trim();
  const period = `${MONTHS[p.month - 1]} ${p.year}`;
  const lines: LineInput[] = [{ accountId: await sysAccount('PAYROLL_PAYABLE'), debit: net, employeeId: p.employeeId, description: `Salary ${period}` }];
  let fromBanks = 0;
  for (const t of txns) {
    const amt = round2(-t.amount);
    fromBanks += amt;
    lines.push({ accountId: await ensureBankLedger(t.accountId, db), credit: amt, employeeId: p.employeeId, description: t.description || `Salary ${period}` });
  }
  const rest = round2(net - fromBanks);
  if (Math.abs(rest) >= 0.005) lines.push({ accountId: await sysAccount('UNDEPOSITED'), credit: rest, employeeId: p.employeeId, description: 'Paid without a bank account' });
  return syncSourceEntry('PAYROLL_PAYMENT', payrollId, {
    date: p.paymentDate || p.updatedAt, memo: `Salary payment ${period} — ${name}`, reference: `PAY-${p.year}-${String(p.month).padStart(2, '0')}`, lines,
  }, opts);
}

/* ─── Bank: manual transactions, transfers, opening balances ── */

/**
 * Posts a manual bank transaction (DEPOSIT / WITHDRAWAL / ADJUSTMENT) against
 * `counterAccountId`; when omitted, the counter account of the current entry is kept
 * (so a categorisation survives a ledger rebuild), else SUSPENSE.
 * TRANSFER_OUT posts the pair (needs `pairId` = the TRANSFER_IN txn, else looked up).
 * Payment-type transactions with no surviving document are posted against SUSPENSE
 * (or customer advances for receipts on proforma/quotations) so the bank ledger always
 * equals the bank balance.
 */
export async function postBankTxn(txnId: string, opts: SyncOptions & { counterAccountId?: string | null; pairId?: string | null } = {}) {
  const db = opts.db || prisma;
  const t = await db.accountTransaction.findUnique({ where: { id: txnId }, include: { account: { select: { name: true } } } });
  if (!t) return syncSourceEntry('BANK', txnId, null, opts);
  const bankLedger = await ensureBankLedger(t.accountId, db);
  const amt = round2(t.amount);

  if (t.type === 'TRANSFER_IN') return syncSourceEntry('BANK', txnId, null, opts); // posted with its TRANSFER_OUT
  if (await coveredByDocument(t, db)) return syncSourceEntry('BANK', txnId, null, opts);
  if (t.type === 'TRANSFER_OUT') {
    let pair = opts.pairId ? await db.accountTransaction.findUnique({ where: { id: opts.pairId } }) : null;
    if (!pair) pair = await findTransferPair(t, db);
    const dest = pair ? await ensureBankLedger(pair.accountId, db) : await sysAccount('SUSPENSE');
    return syncSourceEntry('BANK', txnId, {
      date: t.date, memo: t.description || `Transfer from ${t.account.name}`, reference: pair ? `TRF ${pair.id.slice(-6)}` : 'TRF',
      lines: [
        { accountId: dest, debit: -amt, description: 'Transfer in' },
        { accountId: bankLedger, credit: -amt, description: 'Transfer out' },
      ],
    }, opts);
  }

  let counter = opts.counterAccountId || null;
  if (!counter) {
    const cur = await db.journalEntry.findFirst({ where: { sourceType: 'BANK', sourceId: txnId, status: 'POSTED' }, include: { lines: true } });
    counter = cur?.lines.find((l) => l.accountId !== bankLedger)?.accountId || null;
  }
  if (!counter) {
    counter = t.type === 'INVOICE_PAYMENT' && t.relatedInvoiceId ? await sysAccount('CUSTOMER_ADVANCES') : await sysAccount('SUSPENSE');
  }
  return syncSourceEntry('BANK', txnId, {
    date: t.date,
    memo: t.description || `${t.type.replace(/_/g, ' ').toLowerCase()} — ${t.account.name}`,
    reference: t.type,
    lines: [
      { accountId: bankLedger, debit: amt > 0 ? amt : 0, credit: amt < 0 ? -amt : 0, description: t.description },
      { accountId: counter, debit: amt < 0 ? -amt : 0, credit: amt > 0 ? amt : 0, description: t.description },
    ],
  }, opts);
}

/** Payment-type bank transactions are posted by their document (receipt, expense, payroll). */
export async function coveredByDocument(t: { id: string; type: string; relatedExpenseId: string | null; relatedPayrollId: string | null }, db: Db = prisma) {
  if (t.type === 'INVOICE_PAYMENT') return (await db.invoicePayment.count({ where: { accountTransactionId: t.id } })) > 0;
  if (t.type === 'EXPENSE_PAYMENT' && t.relatedExpenseId) return (await db.expense.count({ where: { id: t.relatedExpenseId, status: 'PAID' } })) > 0;
  if (t.type === 'PAYROLL_PAYMENT' && t.relatedPayrollId) return (await db.payroll.count({ where: { id: t.relatedPayrollId, status: 'PAID' } })) > 0;
  return false;
}

/** The TRANSFER_IN created together with a TRANSFER_OUT (same amount/description, created within 10s). */
export async function findTransferPair(out: { id: string; amount: number; description: string | null; createdAt: Date; createdBy: string | null }, db: Db = prisma) {
  const candidates = await db.accountTransaction.findMany({
    where: {
      type: 'TRANSFER_IN',
      amount: { gte: -out.amount - 0.001, lte: -out.amount + 0.001 },
      createdAt: { gte: new Date(out.createdAt.getTime() - 10_000), lte: new Date(out.createdAt.getTime() + 10_000) },
    },
    orderBy: { createdAt: 'asc' },
  });
  return candidates.find((c) => c.description === out.description) || candidates[0] || null;
}

/** Opening balance of a bank account: Dr bank / Cr opening balance equity. */
export async function postOpening(bankAccountId: string, opts: SyncOptions = {}) {
  const db = opts.db || prisma;
  const b = await db.bankAccount.findUnique({ where: { id: bankAccountId } });
  if (!b || Math.abs(b.openingBalance) < 0.005) return syncSourceEntry('OPENING', bankAccountId, null, opts);
  const first = await db.accountTransaction.findFirst({ where: { accountId: b.id }, orderBy: { date: 'asc' }, select: { date: true } });
  const created = new Date(Date.UTC(b.createdAt.getUTCFullYear(), b.createdAt.getUTCMonth(), b.createdAt.getUTCDate()));
  const date = first && first.date < created
    ? new Date(Date.UTC(first.date.getUTCFullYear(), first.date.getUTCMonth(), first.date.getUTCDate()))
    : created;
  const amt = round2(b.openingBalance);
  return syncSourceEntry('OPENING', bankAccountId, {
    date, memo: `Opening balance — ${b.name}`, reference: 'OPENING',
    lines: [
      { accountId: await ensureBankLedger(b.id, db), debit: amt > 0 ? amt : 0, credit: amt < 0 ? -amt : 0 },
      { accountId: await sysAccount('OPENING_EQUITY'), debit: amt < 0 ? -amt : 0, credit: amt > 0 ? amt : 0 },
    ],
  }, opts);
}
