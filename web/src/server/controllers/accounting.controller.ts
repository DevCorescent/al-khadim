// Accounting: chart of accounts, journal, financial reports, settings, ledger rebuild.
import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { LedgerAccountType } from '@/generated/prisma/client';
import { requirePermission } from '../permissions';
import { requireStaff } from '../auth';
import { body, handler, HttpError, json, query } from '../http';
import { pagination, toNumber } from '../validate';
import { dayStr, parseDay, round2 } from '../accounting/db';
import { ensureChartOfAccounts, invalidateChartCache } from '../accounting/chart';
import { SOURCE_TYPES, postManualEntry, reverseEntry, voidEntry } from '../accounting/ledger';
import { postBankTxn } from '../accounting/posting';
import { getAccountingSettings, saveAccountingSettings } from '../accounting/settings';
import {
  arAging, balanceSheet, cashFlow, chartWithBalances, clientStatement, generalLedger, profitAndLoss, trialBalance, vatReturn,
} from '../accounting/reports';
import { rebuildLedger } from '../accounting/rebuild';

const TYPES = Object.values(LedgerAccountType) as string[];

const canView = (req: NextRequest) => requirePermission(req, 'finance', 'view');
const canViewReceivables = (req: NextRequest) => requirePermission(req, 'finance', 'view', ['invoices', 'view']);

function today() {
  return parseDay(new Date().toISOString().slice(0, 10))!;
}
/** ?from&to (YYYY-MM-DD, inclusive). Defaults: start of this year → today. */
function range(q: Record<string, any>) {
  const now = today();
  const from = parseDay(q.from, 'from') || new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const to = parseDay(q.to, 'to') || now;
  if (to < from) throw new HttpError(400, '"to" must be on or after "from"');
  return { from, to };
}

/* ═══ Chart of accounts ═══════════════════════════════════════ */

/* GET /accounting/accounts?asOf= */
export const listAccounts = handler(async (req) => {
  await requirePermission(req, 'finance', 'view', ['invoices', 'view']);
  await ensureChartOfAccounts();
  const q = query(req);
  const rows = await chartWithBalances(parseDay(q.asOf, 'asOf'));
  return json(q.activeOnly === 'true' ? rows.filter((r) => r.isActive) : rows);
});

async function validateParent(parentId: any, type: string, selfId?: string) {
  if (!parentId) return null;
  const parent = await prisma.ledgerAccount.findUnique({ where: { id: String(parentId) } });
  if (!parent) throw new HttpError(400, 'Parent account not found');
  if (parent.type !== type) throw new HttpError(400, 'A sub-account must have the same type as its parent');
  if (selfId) {
    // No cycles.
    let cur: string | null = parent.id;
    for (let i = 0; cur && i < 20; i++) {
      if (cur === selfId) throw new HttpError(400, 'An account cannot be placed under itself');
      cur = (await prisma.ledgerAccount.findUnique({ where: { id: cur }, select: { parentId: true } }))?.parentId ?? null;
    }
  }
  return parent.id;
}

/* POST /accounting/accounts */
export const createAccount = handler(async (req) => {
  await requirePermission(req, 'finance', 'edit', ['finance', 'create']);
  const b = await body(req);
  const code = String(b.code || '').trim();
  const name = String(b.name || '').trim();
  if (!code || !name) throw new HttpError(400, 'code and name are required');
  if (!/^[\w.-]{1,20}$/.test(code)) throw new HttpError(400, 'code may only contain letters, digits, "-", "." and "_"');
  if (!TYPES.includes(b.type)) throw new HttpError(400, `type must be one of ${TYPES.join(', ')}`);
  if (await prisma.ledgerAccount.findUnique({ where: { code } })) throw new HttpError(409, `Account code ${code} is already used`);
  const parentId = await validateParent(b.parentId, b.type);
  const acc = await prisma.ledgerAccount.create({
    data: { code, name, type: b.type, subtype: b.subtype || null, description: b.description || null, parentId },
  });
  invalidateChartCache();
  return json(acc, 201);
});

/* PUT /accounting/accounts/:id */
export const updateAccount = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'finance', 'edit');
  const acc = await prisma.ledgerAccount.findUnique({ where: { id: params.id }, include: { _count: { select: { lines: true } } } });
  if (!acc) throw new HttpError(404, 'Account not found');
  const b = await body(req);
  const system = !!(acc.systemKey || acc.bankAccountId || acc.expenseCategory);
  const data: any = {};
  if (b.name !== undefined) {
    if (!String(b.name).trim()) throw new HttpError(400, 'name cannot be empty');
    if (acc.bankAccountId) throw new HttpError(400, 'Rename the bank account itself (Finance → Accounts); its ledger account follows');
    data.name = String(b.name).trim();
  }
  if (b.description !== undefined) data.description = b.description || null;
  if (b.subtype !== undefined && !system) data.subtype = b.subtype || null;
  if (b.code !== undefined && String(b.code).trim() !== acc.code) {
    const code = String(b.code).trim();
    if (!/^[\w.-]{1,20}$/.test(code)) throw new HttpError(400, 'Invalid code');
    if (await prisma.ledgerAccount.findUnique({ where: { code } })) throw new HttpError(409, `Account code ${code} is already used`);
    data.code = code;
  }
  if (b.type !== undefined && b.type !== acc.type) {
    if (system) throw new HttpError(400, 'The type of a system account cannot be changed');
    if (!TYPES.includes(b.type)) throw new HttpError(400, 'Invalid type');
    if (acc._count.lines) throw new HttpError(409, 'This account has postings; its type cannot be changed');
    data.type = b.type;
  }
  if (b.parentId !== undefined) data.parentId = await validateParent(b.parentId, data.type || acc.type, acc.id);
  if (b.isActive !== undefined) {
    const active = b.isActive === true || b.isActive === 'true';
    if (!active && system) throw new HttpError(400, 'System accounts cannot be deactivated');
    data.isActive = active;
  }
  const saved = await prisma.ledgerAccount.update({ where: { id: acc.id }, data });
  invalidateChartCache();
  return json(saved);
});

/* DELETE /accounting/accounts/:id */
export const deleteAccount = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'finance', 'delete');
  const acc = await prisma.ledgerAccount.findUnique({ where: { id: params.id }, include: { _count: { select: { lines: true, children: true } } } });
  if (!acc) throw new HttpError(404, 'Account not found');
  if (acc.systemKey || acc.bankAccountId || acc.expenseCategory) throw new HttpError(400, 'System accounts cannot be deleted');
  if (acc._count.lines) throw new HttpError(409, 'This account has postings and cannot be deleted. Deactivate it instead.');
  if (acc._count.children) throw new HttpError(409, 'Move or delete its sub-accounts first');
  const settings = await getAccountingSettings();
  if (settings.defaultRevenueAccountId === acc.id) throw new HttpError(409, 'This is the default revenue account (Accounting settings)');
  await prisma.ledgerAccount.delete({ where: { id: acc.id } });
  invalidateChartCache();
  return json({ message: 'Account deleted' });
});

/* ═══ Journal ═════════════════════════════════════════════════ */

const entryInclude = {
  lines: { include: { account: { select: { id: true, code: true, name: true, type: true } } } },
};

/* GET /accounting/journal?from&to&sourceType&accountId&status&search&page&limit */
export const listJournal = handler(async (req) => {
  await canView(req);
  const q = query(req);
  const where: any = {};
  const from = parseDay(q.from, 'from');
  const to = parseDay(q.to, 'to');
  if (from || to) where.date = { ...(from && { gte: from }), ...(to && { lt: new Date(to.getTime() + 86_400_000) }) };
  if (q.sourceType) where.sourceType = q.sourceType;
  if (q.status && !['POSTED', 'VOID', 'ALL'].includes(q.status)) throw new HttpError(400, 'status must be POSTED, VOID or ALL');
  if (q.status !== 'ALL') where.status = q.status || 'POSTED';
  if (q.accountId) where.lines = { some: { accountId: q.accountId } };
  if (q.sourceId) where.sourceId = q.sourceId;
  if (q.search) {
    where.OR = [
      { entryNo: { contains: q.search, mode: 'insensitive' } },
      { memo: { contains: q.search, mode: 'insensitive' } },
      { reference: { contains: q.search, mode: 'insensitive' } },
    ];
  }
  const { skip, limit, page } = pagination(q, { defaultLimit: 50 });
  const [data, total] = await Promise.all([
    prisma.journalEntry.findMany({ where, include: entryInclude, orderBy: [{ date: 'desc' }, { entryNo: 'desc' }], skip, take: limit }),
    prisma.journalEntry.count({ where }),
  ]);
  return json({ data, total, page, limit });
});

/** Admin link for an entry's source document. */
async function sourceLink(sourceType: string, sourceId: string | null) {
  if (!sourceId) return null;
  switch (sourceType) {
    case 'INVOICE': return { href: `/admin/crm/invoices/${sourceId}`, label: 'Open invoice' };
    case 'PAYMENT': {
      const p = await prisma.invoicePayment.findUnique({ where: { id: sourceId }, select: { invoiceId: true } });
      return p ? { href: `/admin/crm/invoices/${p.invoiceId}`, label: 'Open invoice' } : null;
    }
    case 'CREDIT_NOTE': {
      const c = await prisma.creditNote.findUnique({ where: { id: sourceId }, select: { invoiceId: true, clientId: true } });
      if (!c) return null;
      return c.invoiceId ? { href: `/admin/crm/invoices/${c.invoiceId}`, label: 'Open invoice' } : { href: `/admin/finance/statements?clientId=${c.clientId}`, label: 'Client statement' };
    }
    case 'EXPENSE': case 'EXPENSE_PAYMENT': return { href: `/admin/finance/expenses/${sourceId}`, label: 'Open expense' };
    case 'PAYROLL': case 'PAYROLL_PAYMENT': return { href: '/admin/payroll', label: 'Open payroll' };
    case 'BANK': {
      const t = await prisma.accountTransaction.findUnique({ where: { id: sourceId }, select: { accountId: true } });
      return t ? { href: `/admin/finance/accounts/${t.accountId}`, label: 'Open bank account' } : null;
    }
    case 'OPENING': return { href: `/admin/finance/accounts/${sourceId}`, label: 'Open bank account' };
    case 'REVERSAL': return { href: `/admin/finance/journal?entry=${sourceId}`, label: 'Reversed entry' };
    default: return null;
  }
}

/* GET /accounting/journal/:id */
export const getEntry = handler<{ id: string }>(async (req, { params }) => {
  await canView(req);
  const e = await prisma.journalEntry.findUnique({ where: { id: params.id }, include: entryInclude });
  if (!e) throw new HttpError(404, 'Journal entry not found');
  const clientIds = Array.from(new Set(e.lines.map((l) => l.clientId).filter(Boolean))) as string[];
  const employeeIds = Array.from(new Set(e.lines.map((l) => l.employeeId).filter(Boolean))) as string[];
  const [clients, employees, history, reversal] = await Promise.all([
    clientIds.length ? prisma.client.findMany({ where: { id: { in: clientIds } }, select: { id: true, companyName: true } }) : [],
    employeeIds.length ? prisma.employee.findMany({ where: { id: { in: employeeIds } }, select: { id: true, firstName: true, lastName: true } }) : [],
    e.sourceId && e.sourceType !== 'MANUAL'
      ? prisma.journalEntry.findMany({ where: { sourceType: e.sourceType, sourceId: e.sourceId }, select: { id: true, entryNo: true, status: true, date: true, totalAmount: true, voidReason: true, createdAt: true }, orderBy: { createdAt: 'asc' } })
      : [],
    prisma.journalEntry.findFirst({ where: { sourceType: 'REVERSAL', sourceId: e.id, status: 'POSTED' }, select: { id: true, entryNo: true } }),
  ]);
  const cMap = Object.fromEntries(clients.map((c) => [c.id, c.companyName]));
  const eMap = Object.fromEntries(employees.map((x) => [x.id, `${x.firstName} ${x.lastName}`]));
  return json({
    ...e,
    lines: e.lines.map((l) => ({ ...l, clientName: l.clientId ? cMap[l.clientId] || null : null, employeeName: l.employeeId ? eMap[l.employeeId] || null : null })),
    source: await sourceLink(e.sourceType, e.sourceId),
    history, reversedBy: reversal,
  });
});

/* POST /accounting/journal  { date, memo, reference, lines: [{accountId, debit, credit, description, clientId}] } */
export const createEntry = handler(async (req) => {
  const user = await requirePermission(req, 'finance', 'create');
  const b = await body(req);
  const date = parseDay(b.date, 'date');
  if (!date) throw new HttpError(400, 'date is required');
  if (!Array.isArray(b.lines)) throw new HttpError(400, 'lines must be an array');
  const accountIds = Array.from(new Set(b.lines.map((l: any) => String(l?.accountId || '')).filter(Boolean))) as string[];
  const accounts = await prisma.ledgerAccount.findMany({ where: { id: { in: accountIds } }, select: { id: true, isActive: true, code: true } });
  if (accounts.length !== accountIds.length) throw new HttpError(400, 'One or more accounts were not found');
  const inactive = accounts.find((a) => !a.isActive);
  if (inactive) throw new HttpError(400, `Account ${inactive.code} is inactive`);
  const lines = b.lines.map((l: any, i: number) => ({
    accountId: String(l.accountId || ''),
    debit: toNumber(l.debit, `lines[${i}].debit`) ?? 0,
    credit: toNumber(l.credit, `lines[${i}].credit`) ?? 0,
    description: l.description || null,
    clientId: l.clientId || null,
  }));
  if (lines.some((l: any) => l.debit < 0 || l.credit < 0)) throw new HttpError(400, 'Debit and credit amounts cannot be negative');
  const entry = await postManualEntry({ date, memo: b.memo || null, reference: b.reference || null, lines }, user.id);
  return json(entry, 201);
});

/* POST /accounting/journal/:id/void  { reason } */
export const voidJournal = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'finance', 'edit');
  const b = await body(req);
  return json(await voidEntry(params.id, b.reason || null));
});

/* POST /accounting/journal/:id/reverse  { date } */
export const reverseJournal = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'finance', 'create');
  const b = await body(req);
  return json(await reverseEntry(params.id, parseDay(b.date, 'date') || today(), user.id), 201);
});

/* PATCH /accounting/bank-transactions/:id  { ledgerAccountId } — categorise a manual bank movement */
export const categoriseBankTxn = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'finance', 'edit');
  const b = await body(req);
  const t = await prisma.accountTransaction.findUnique({ where: { id: params.id } });
  if (!t) throw new HttpError(404, 'Transaction not found');
  if (!['DEPOSIT', 'WITHDRAWAL', 'ADJUSTMENT'].includes(t.type)) throw new HttpError(400, 'Only manual deposits, withdrawals and adjustments can be re-categorised');
  const acc = await prisma.ledgerAccount.findUnique({ where: { id: String(b.ledgerAccountId || '') } });
  if (!acc || !acc.isActive) throw new HttpError(400, 'Choose an active ledger account');
  if (acc.bankAccountId) throw new HttpError(400, 'Use a transfer to move money between bank accounts');
  const entry = await postBankTxn(t.id, { userId: user.id, counterAccountId: acc.id });
  return json(entry);
});

/* ═══ Reports ═════════════════════════════════════════════════ */

/* GET /accounting/ledger?accountId&from&to */
export const ledger = handler(async (req) => {
  await canView(req);
  const q = query(req);
  if (!q.accountId) throw new HttpError(400, 'accountId is required');
  const { from, to } = range(q);
  return json(await generalLedger(String(q.accountId), from, to));
});

/* GET /accounting/trial-balance?asOf */
export const trialBalanceReport = handler(async (req) => {
  await canView(req);
  await ensureChartOfAccounts();
  return json(await trialBalance(parseDay(query(req).asOf, 'asOf') || today()));
});

/* GET /accounting/profit-loss?from&to&compare=1&monthly=1 */
export const profitLoss = handler(async (req) => {
  await requirePermission(req, 'finance', 'view', ['reports', 'view']);
  await ensureChartOfAccounts();
  const q = query(req);
  const { from, to } = range(q);
  return json(await profitAndLoss(from, to, { compare: q.compare === '1' || q.compare === 'true', monthly: q.monthly === '1' || q.monthly === 'true' }));
});

/* GET /accounting/balance-sheet?asOf */
export const balanceSheetReport = handler(async (req) => {
  await canView(req);
  await ensureChartOfAccounts();
  return json(await balanceSheet(parseDay(query(req).asOf, 'asOf') || today()));
});

/* GET /accounting/ar-aging?asOf&clientId */
export const arAgingReport = handler(async (req) => {
  await canViewReceivables(req);
  const q = query(req);
  return json(await arAging(parseDay(q.asOf, 'asOf') || today(), q.clientId || undefined));
});

/* GET /accounting/statement?clientId&from&to */
export const statement = handler(async (req) => {
  await canViewReceivables(req);
  await ensureChartOfAccounts();
  const q = query(req);
  if (!q.clientId) throw new HttpError(400, 'clientId is required');
  const now = today();
  const from = parseDay(q.from, 'from') || new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const to = parseDay(q.to, 'to') || now;
  if (to < from) throw new HttpError(400, '"to" must be on or after "from"');
  const company = await prisma.siteConfig.findUnique({ where: { key: 'general' } });
  return json({ ...(await clientStatement(String(q.clientId), from, to)), company: company?.value || null });
});

/* GET /accounting/vat-return?from&to */
export const vatReturnReport = handler(async (req) => {
  await canView(req);
  await ensureChartOfAccounts();
  const { from, to } = range(query(req));
  return json(await vatReturn(from, to));
});

/* GET /accounting/cash-flow?from&to */
export const cashFlowReport = handler(async (req) => {
  await canView(req);
  await ensureChartOfAccounts();
  const { from, to } = range(query(req));
  return json(await cashFlow(from, to));
});

/* ═══ Settings & maintenance ══════════════════════════════════ */

/* GET /accounting/settings */
export const getSettings = handler(async (req) => {
  await canView(req);
  return json(await getAccountingSettings());
});

/* PUT /accounting/settings  { lockDate, fiscalYearStartMonth, defaultRevenueAccountId } */
export const updateSettings = handler(async (req) => {
  const user = await requirePermission(req, 'finance', 'edit');
  const b = await body(req);
  const patch: any = {};
  if (b.lockDate !== undefined) {
    const next = b.lockDate ? dayStr(parseDay(b.lockDate, 'lockDate')!) : null;
    const current = (await getAccountingSettings()).lockDate || null;
    // Moving the lock date is a period-close control: approvers only.
    if (next !== current) await requirePermission(req, 'finance', 'approve');
    patch.lockDate = next;
  }
  if (b.fiscalYearStartMonth !== undefined) {
    const m = Number(b.fiscalYearStartMonth);
    if (!Number.isInteger(m) || m < 1 || m > 12) throw new HttpError(400, 'fiscalYearStartMonth must be 1–12');
    patch.fiscalYearStartMonth = m;
  }
  if (b.defaultRevenueAccountId !== undefined) {
    if (b.defaultRevenueAccountId) {
      const acc = await prisma.ledgerAccount.findUnique({ where: { id: String(b.defaultRevenueAccountId) } });
      if (!acc || acc.type !== 'INCOME') throw new HttpError(400, 'The default revenue account must be an income account');
      patch.defaultRevenueAccountId = acc.id;
    } else patch.defaultRevenueAccountId = null;
  }
  if (b.baseCurrency !== undefined) patch.baseCurrency = String(b.baseCurrency || 'AED').toUpperCase().slice(0, 3);
  return json(await saveAccountingSettings(patch, user.id));
});

/* POST /accounting/rebuild  { ignoreLock? }  — SUPER_ADMIN */
export const rebuild = handler(async (req) => {
  const user = await requireStaff(req, 'SUPER_ADMIN');
  const b = await body(req);
  const result = await rebuildLedger({ userId: user.id, ignoreLock: b.ignoreLock === true || b.ignoreLock === 'true' });
  return json(result);
});

/* GET /accounting/summary — receivables KPIs for dashboards */
export const summary = handler(async (req) => {
  await canViewReceivables(req);
  const aging = await arAging(today());
  const overdue = round2(aging.totals.d1_30 + aging.totals.d31_60 + aging.totals.d61_90 + aging.totals.d90p);
  return json({ arOutstanding: aging.totals.total, arOverdue: overdue, aging: aging.totals, sourceTypes: SOURCE_TYPES });
});
