/**
 * Financial statements computed from the general ledger (POSTED entries only),
 * plus document-based receivables reports (aging, statements) and the VAT return.
 */
import { prisma } from '@/lib/prisma';
import { HttpError } from '../http';
import { dayStr, nextDay, round2 } from './db';
import { fiscalYearStart, getAccountingSettings } from './settings';
import { EPS } from './receivables';

type Sums = Map<string, { debit: number; credit: number }>;

/** Debit/credit totals per account for POSTED entries with from ≤ date < to. */
export async function sumsByAccount(from?: Date | null, to?: Date | null, extra: any = {}): Promise<Sums> {
  const date: any = {};
  if (from) date.gte = from;
  if (to) date.lt = to;
  const rows = await prisma.journalLine.groupBy({
    by: ['accountId'],
    where: { ...extra, entry: { status: 'POSTED', ...(from || to ? { date } : {}) } },
    _sum: { debit: true, credit: true },
  });
  return new Map(rows.map((r) => [r.accountId, { debit: r._sum.debit || 0, credit: r._sum.credit || 0 }]));
}

const debitNormal = (type: string) => type === 'ASSET' || type === 'EXPENSE';

/** Balance in the account's natural direction. */
export function naturalBalance(type: string, s?: { debit: number; credit: number }) {
  if (!s) return 0;
  return round2(debitNormal(type) ? s.debit - s.credit : s.credit - s.debit);
}

export async function allAccounts(includeInactive = true) {
  return prisma.ledgerAccount.findMany({
    where: includeInactive ? {} : { isActive: true },
    orderBy: { code: 'asc' },
  });
}

/* ─── Chart with balances ──────────────────────────────────── */
export async function chartWithBalances(asOf?: Date) {
  const [accounts, sums, counts] = await Promise.all([
    allAccounts(true),
    sumsByAccount(null, asOf ? nextDay(asOf) : null),
    prisma.journalLine.groupBy({ by: ['accountId'], _count: { _all: true } }),
  ]);
  const countMap = new Map(counts.map((c) => [c.accountId, c._count._all]));
  const rows = accounts.map((a) => {
    const s = sums.get(a.id) || { debit: 0, credit: 0 };
    return {
      ...a,
      debit: round2(s.debit), credit: round2(s.credit),
      balance: naturalBalance(a.type, s),
      lineCount: countMap.get(a.id) || 0,
    };
  });
  // Roll child balances up into parents (same type only).
  const byId = new Map(rows.map((r) => [r.id, { ...r, totalBalance: r.balance }]));
  const depth = (id: string, seen = new Set<string>()): number => {
    const r = byId.get(id);
    if (!r?.parentId || seen.has(id)) return 0;
    seen.add(id);
    return 1 + depth(r.parentId, seen);
  };
  const ordered = Array.from(byId.values()).sort((a, b) => depth(b.id) - depth(a.id));
  for (const r of ordered) {
    if (r.parentId && byId.has(r.parentId)) {
      const p = byId.get(r.parentId)!;
      if (p.type === r.type) p.totalBalance = round2(p.totalBalance + r.totalBalance);
    }
  }
  return accounts.map((a) => byId.get(a.id)!);
}

/* ─── Trial balance ────────────────────────────────────────── */
export async function trialBalance(asOf: Date) {
  const [accounts, sums] = await Promise.all([allAccounts(true), sumsByAccount(null, nextDay(asOf))]);
  const rows = accounts
    .map((a) => {
      const s = sums.get(a.id) || { debit: 0, credit: 0 };
      const net = round2(s.debit - s.credit);
      return { id: a.id, code: a.code, name: a.name, type: a.type, totalDebit: round2(s.debit), totalCredit: round2(s.credit), debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 };
    })
    .filter((r) => r.totalDebit || r.totalCredit);
  const totalDebit = round2(rows.reduce((s, r) => s + r.debit, 0));
  const totalCredit = round2(rows.reduce((s, r) => s + r.credit, 0));
  return { asOf: dayStr(asOf), rows, totalDebit, totalCredit, balanced: Math.abs(totalDebit - totalCredit) < 0.01 };
}

/* ─── General ledger ───────────────────────────────────────── */
export async function generalLedger(accountId: string, from: Date, to: Date) {
  const account = await prisma.ledgerAccount.findUnique({ where: { id: accountId }, include: { parent: { select: { id: true, code: true, name: true } } } });
  if (!account) throw new HttpError(404, 'Account not found');
  const toEx = nextDay(to);
  const [before, lines] = await Promise.all([
    sumsByAccount(null, from, { accountId }),
    prisma.journalLine.findMany({
      where: { accountId, entry: { status: 'POSTED', date: { gte: from, lt: toEx } } },
      include: { entry: { select: { id: true, entryNo: true, date: true, memo: true, reference: true, sourceType: true, sourceId: true, createdAt: true } } },
    }),
  ]);
  lines.sort((a, b) => a.entry.date.getTime() - b.entry.date.getTime() || a.entry.createdAt.getTime() - b.entry.createdAt.getTime() || a.entry.entryNo.localeCompare(b.entry.entryNo));
  const sign = debitNormal(account.type) ? 1 : -1;
  const opening = naturalBalance(account.type, before.get(accountId));
  let bal = opening;
  const clientIds = Array.from(new Set(lines.map((l) => l.clientId).filter(Boolean))) as string[];
  const clients = clientIds.length ? await prisma.client.findMany({ where: { id: { in: clientIds } }, select: { id: true, companyName: true } }) : [];
  const clientName = Object.fromEntries(clients.map((c) => [c.id, c.companyName]));
  const rows = lines.map((l) => {
    bal = round2(bal + sign * (l.debit - l.credit));
    return {
      id: l.id, entryId: l.entry.id, entryNo: l.entry.entryNo, date: l.entry.date, memo: l.entry.memo, reference: l.entry.reference,
      sourceType: l.entry.sourceType, sourceId: l.entry.sourceId, description: l.description,
      clientId: l.clientId, clientName: l.clientId ? clientName[l.clientId] || null : null, vendor: l.vendor, employeeId: l.employeeId,
      debit: round2(l.debit), credit: round2(l.credit), balance: bal,
    };
  });
  const totalDebit = round2(rows.reduce((s, r) => s + r.debit, 0));
  const totalCredit = round2(rows.reduce((s, r) => s + r.credit, 0));
  return { account, from: dayStr(from), to: dayStr(to), opening, rows, totalDebit, totalCredit, closing: bal };
}

/* ─── Profit & loss ────────────────────────────────────────── */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

async function monthlySums(from: Date, toEx: Date) {
  const rows = await prisma.$queryRaw<{ account_id: string; y: number; m: number; debit: number; credit: number }[]>`
    SELECT l.account_id, EXTRACT(YEAR FROM e.date)::int AS y, EXTRACT(MONTH FROM e.date)::int AS m,
           COALESCE(SUM(l.debit),0)::float8 AS debit, COALESCE(SUM(l.credit),0)::float8 AS credit
    FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
    WHERE e.status = 'POSTED' AND e.date >= ${from} AND e.date < ${toEx}
    GROUP BY 1, 2, 3`;
  return rows;
}

export async function profitAndLoss(from: Date, to: Date, opts: { compare?: boolean; monthly?: boolean } = {}) {
  const toEx = nextDay(to);
  const span = toEx.getTime() - from.getTime();
  const prevTo = new Date(from.getTime() - 86_400_000);
  const prevFrom = new Date(from.getTime() - span);
  const [accounts, cur, prev, monthly] = await Promise.all([
    allAccounts(true),
    sumsByAccount(from, toEx),
    opts.compare ? sumsByAccount(prevFrom, from) : Promise.resolve(new Map() as Sums),
    opts.monthly ? monthlySums(from, toEx) : Promise.resolve([] as any[]),
  ]);
  const months: { key: string; label: string }[] = [];
  if (opts.monthly) {
    let c = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
    while (c < toEx && months.length < 36) {
      months.push({ key: `${c.getUTCFullYear()}-${c.getUTCMonth() + 1}`, label: `${MONTHS[c.getUTCMonth()]} ${c.getUTCFullYear()}` });
      c = new Date(Date.UTC(c.getUTCFullYear(), c.getUTCMonth() + 1, 1));
    }
  }
  const monthMap = new Map<string, Map<string, { debit: number; credit: number }>>();
  for (const r of monthly) {
    const k = `${r.y}-${r.m}`;
    if (!monthMap.has(r.account_id)) monthMap.set(r.account_id, new Map());
    monthMap.get(r.account_id)!.set(k, { debit: Number(r.debit), credit: Number(r.credit) });
  }

  const section = (key: string, label: string, filter: (a: any) => boolean) => {
    const rows = accounts.filter(filter).map((a) => ({
      id: a.id, code: a.code, name: a.name, parentId: a.parentId,
      amount: naturalBalance(a.type, cur.get(a.id)),
      prev: opts.compare ? naturalBalance(a.type, prev.get(a.id)) : undefined,
      months: opts.monthly ? months.map((m) => naturalBalance(a.type, monthMap.get(a.id)?.get(m.key))) : undefined,
    })).filter((r) => Math.abs(r.amount) >= 0.005 || Math.abs(r.prev || 0) >= 0.005 || (r.months || []).some((v) => Math.abs(v) >= 0.005));
    const total = round2(rows.reduce((s, r) => s + r.amount, 0));
    const prevTotal = opts.compare ? round2(rows.reduce((s, r) => s + (r.prev || 0), 0)) : undefined;
    const monthTotals = opts.monthly ? months.map((_, i) => round2(rows.reduce((s, r) => s + (r.months![i] || 0), 0))) : undefined;
    return { key, label, rows, total, prevTotal, monthTotals };
  };
  const income = section('INCOME', 'Income', (a) => a.type === 'INCOME');
  const cos = section('COST_OF_SALES', 'Cost of services', (a) => a.type === 'EXPENSE' && a.subtype === 'COST_OF_SALES');
  const opex = section('EXPENSE', 'Operating expenses', (a) => a.type === 'EXPENSE' && a.subtype !== 'COST_OF_SALES');
  const combine = (f: (s: typeof income) => number | undefined) => round2((f(income) || 0) - (f(cos) || 0));
  const grossProfit = combine((s) => s.total);
  const netProfit = round2(grossProfit - opex.total);
  const res: any = {
    from: dayStr(from), to: dayStr(to), sections: [income, cos, opex],
    totalIncome: income.total, totalCostOfSales: cos.total, totalExpenses: opex.total, grossProfit, netProfit,
    netMarginPct: income.total ? round2((netProfit / income.total) * 100) : 0,
  };
  if (opts.compare) {
    const prevGross = combine((s) => s.prevTotal);
    Object.assign(res, {
      prevFrom: dayStr(prevFrom), prevTo: dayStr(prevTo), prevGrossProfit: prevGross,
      prevNetProfit: round2(prevGross - (opex.prevTotal || 0)), prevTotalIncome: income.prevTotal,
    });
  }
  if (opts.monthly) {
    res.months = months.map((m) => m.label);
    res.monthlyNet = months.map((_, i) => round2((income.monthTotals![i] || 0) - (cos.monthTotals![i] || 0) - (opex.monthTotals![i] || 0)));
  }
  return res;
}

/* ─── Balance sheet ────────────────────────────────────────── */
export async function balanceSheet(asOf: Date) {
  const settings = await getAccountingSettings();
  const toEx = nextDay(asOf);
  const fyStart = fiscalYearStart(asOf, settings.fiscalYearStartMonth);
  const [accounts, sums, ytd] = await Promise.all([allAccounts(true), sumsByAccount(null, toEx), sumsByAccount(fyStart, toEx)]);
  const group = (type: string) => {
    const rows = accounts.filter((a) => a.type === type).map((a) => ({
      id: a.id, code: a.code, name: a.name, subtype: a.subtype, parentId: a.parentId, amount: naturalBalance(a.type, sums.get(a.id)),
    })).filter((r) => Math.abs(r.amount) >= 0.005);
    return { rows, total: round2(rows.reduce((s, r) => s + r.amount, 0)) };
  };
  const profit = (m: Sums) => round2(accounts.reduce((s, a) => {
    if (a.type === 'INCOME') return s + naturalBalance(a.type, m.get(a.id));
    if (a.type === 'EXPENSE') return s - naturalBalance(a.type, m.get(a.id));
    return s;
  }, 0));
  const allTimeProfit = profit(sums);
  const currentYearEarnings = profit(ytd);
  const priorEarnings = round2(allTimeProfit - currentYearEarnings);
  const assets = group('ASSET');
  const liabilities = group('LIABILITY');
  const equity = group('EQUITY');
  if (Math.abs(priorEarnings) >= 0.005) {
    equity.rows.push({ id: 'prior-earnings', code: '', name: 'Retained earnings (prior years, not yet closed)', subtype: 'EQUITY', parentId: null, amount: priorEarnings });
  }
  equity.rows.push({ id: 'current-earnings', code: '', name: `Current year earnings (from ${dayStr(fyStart)})`, subtype: 'EQUITY', parentId: null, amount: currentYearEarnings });
  equity.total = round2(equity.rows.reduce((s, r) => s + r.amount, 0));
  const totalLiabilitiesAndEquity = round2(liabilities.total + equity.total);
  return {
    asOf: dayStr(asOf), fiscalYearStart: dayStr(fyStart), assets, liabilities, equity,
    totalAssets: assets.total, totalLiabilitiesAndEquity, balanced: Math.abs(assets.total - totalLiabilitiesAndEquity) < 0.01,
  };
}

/* ─── AR aging ─────────────────────────────────────────────── */
export const AGING_BUCKETS = ['current', 'd1_30', 'd31_60', 'd61_90', 'd90p'] as const;

export async function arAging(asOf: Date, clientId?: string) {
  const toEx = nextDay(asOf);
  const invoices = await prisma.invoice.findMany({
    where: { docType: 'INVOICE', status: { notIn: ['DRAFT', 'CANCELLED'] }, issueDate: { lt: toEx }, ...(clientId && { clientId }) },
    select: {
      id: true, invoiceNo: true, issueDate: true, dueDate: true, totalAmount: true, currency: true, status: true, clientId: true,
      client: { select: { id: true, companyName: true, email: true, phone: true } },
      payments: { where: { date: { lt: toEx } }, select: { amount: true } },
      creditNotes: { where: { status: 'ISSUED', date: { lt: toEx } }, select: { total: true } },
    },
    orderBy: { issueDate: 'asc' },
  });
  const unapplied = await prisma.creditNote.groupBy({
    by: ['clientId'], where: { invoiceId: null, status: 'ISSUED', date: { lt: toEx }, ...(clientId && { clientId }) }, _sum: { total: true },
  });
  const clients = new Map<string, any>();
  const blank = () => ({ current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90p: 0, total: 0 });
  const totals: any = { ...blank(), unapplied: 0 };
  for (const inv of invoices) {
    const paid = inv.payments.reduce((s, p) => s + p.amount, 0);
    const credited = inv.creditNotes.reduce((s, c) => s + c.total, 0);
    const balance = round2(inv.totalAmount - paid - credited);
    if (balance <= EPS) continue;
    const due = inv.dueDate || inv.issueDate;
    const days = Math.floor((asOf.getTime() - new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate())).getTime()) / 86_400_000);
    const bucket = days <= 0 ? 'current' : days <= 30 ? 'd1_30' : days <= 60 ? 'd31_60' : days <= 90 ? 'd61_90' : 'd90p';
    if (!clients.has(inv.clientId)) clients.set(inv.clientId, { clientId: inv.clientId, companyName: inv.client.companyName, email: inv.client.email, phone: inv.client.phone, ...blank(), unapplied: 0, invoices: [] });
    const c = clients.get(inv.clientId);
    c[bucket] = round2(c[bucket] + balance);
    c.total = round2(c.total + balance);
    totals[bucket] = round2(totals[bucket] + balance);
    totals.total = round2(totals.total + balance);
    c.invoices.push({
      id: inv.id, invoiceNo: inv.invoiceNo, issueDate: inv.issueDate, dueDate: inv.dueDate, status: inv.status, currency: inv.currency,
      total: inv.totalAmount, paid: round2(paid), credited: round2(credited), balance, daysOverdue: Math.max(0, days), bucket,
    });
  }
  for (const u of unapplied) {
    const amt = round2(u._sum.total || 0);
    if (!amt) continue;
    if (!clients.has(u.clientId)) {
      const cl = await prisma.client.findUnique({ where: { id: u.clientId }, select: { companyName: true, email: true, phone: true } });
      clients.set(u.clientId, { clientId: u.clientId, companyName: cl?.companyName || '—', email: cl?.email, phone: cl?.phone, ...blank(), unapplied: 0, invoices: [] });
    }
    const c = clients.get(u.clientId);
    c.unapplied = amt;
    c.total = round2(c.total - amt);
    totals.unapplied = round2(totals.unapplied + amt);
    totals.total = round2(totals.total - amt);
  }
  const rows = Array.from(clients.values()).sort((a, b) => b.total - a.total);
  return { asOf: dayStr(asOf), clients: rows, totals };
}

/* ─── Client statement ─────────────────────────────────────── */
const STATEMENT_TYPE: Record<string, string> = {
  INVOICE: 'Invoice', PAYMENT: 'Payment', CREDIT_NOTE: 'Credit note', MANUAL: 'Journal', REVERSAL: 'Journal', BANK: 'Bank', OPENING: 'Opening',
};

export async function clientStatement(clientId: string, from: Date, to: Date) {
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: { id: true, companyName: true, contactPerson: true, email: true, phone: true, address: true, city: true, country: true, trn: true, paymentTermsDays: true, creditLimit: true },
  });
  if (!client) throw new HttpError(404, 'Client not found');
  const toEx = nextDay(to);
  const { sysAccount } = await import('./chart');
  const ar = await sysAccount('AR');
  const [before, lines] = await Promise.all([
    sumsByAccount(null, from, { accountId: ar, clientId }),
    prisma.journalLine.findMany({
      where: { accountId: ar, clientId, entry: { status: 'POSTED', date: { gte: from, lt: toEx } } },
      include: { entry: { select: { id: true, entryNo: true, date: true, memo: true, reference: true, sourceType: true, sourceId: true, createdAt: true } } },
    }),
  ]);
  lines.sort((a, b) => a.entry.date.getTime() - b.entry.date.getTime() || a.entry.createdAt.getTime() - b.entry.createdAt.getTime());
  const s = before.get(ar);
  const openingBalance = s ? round2(s.debit - s.credit) : 0;

  const invIds = lines.filter((l) => l.entry.sourceType === 'INVOICE').map((l) => l.entry.sourceId!).filter(Boolean);
  const payIds = lines.filter((l) => l.entry.sourceType === 'PAYMENT').map((l) => l.entry.sourceId!).filter(Boolean);
  const cnIds = lines.filter((l) => l.entry.sourceType === 'CREDIT_NOTE').map((l) => l.entry.sourceId!).filter(Boolean);
  const [invs, pays, cns] = await Promise.all([
    invIds.length ? prisma.invoice.findMany({ where: { id: { in: invIds } }, select: { id: true, invoiceNo: true, dueDate: true, subject: true } }) : [],
    payIds.length ? prisma.invoicePayment.findMany({ where: { id: { in: payIds } }, select: { id: true, receiptNo: true, invoiceId: true, method: true, reference: true, invoice: { select: { invoiceNo: true } } } }) : [],
    cnIds.length ? prisma.creditNote.findMany({ where: { id: { in: cnIds } }, select: { id: true, creditNo: true, invoiceId: true, reason: true, invoice: { select: { invoiceNo: true } } } }) : [],
  ]);
  const invMap = new Map<string, any>((invs as any[]).map((i) => [i.id, i] as [string, any]));
  const payMap = new Map<string, any>((pays as any[]).map((p) => [p.id, p] as [string, any]));
  const cnMap = new Map<string, any>((cns as any[]).map((c) => [c.id, c] as [string, any]));

  let bal = openingBalance;
  const rows = lines.map((l) => {
    bal = round2(bal + l.debit - l.credit);
    const e = l.entry;
    let number = e.reference || e.entryNo;
    let description = e.memo || '';
    let invoiceId: string | null = null;
    let dueDate: Date | null = null;
    if (e.sourceType === 'INVOICE' && e.sourceId) {
      const i = invMap.get(e.sourceId);
      if (i) { number = i.invoiceNo; invoiceId = i.id; dueDate = i.dueDate; description = i.subject || 'Invoice'; }
    } else if (e.sourceType === 'PAYMENT' && e.sourceId) {
      const p = payMap.get(e.sourceId);
      if (p) { number = p.receiptNo; invoiceId = p.invoiceId; description = `Payment for ${p.invoice.invoiceNo} (${p.method.replace(/_/g, ' ').toLowerCase()}${p.reference ? ` ${p.reference}` : ''})`; }
    } else if (e.sourceType === 'CREDIT_NOTE' && e.sourceId) {
      const c = cnMap.get(e.sourceId);
      if (c) { number = c.creditNo; invoiceId = c.invoiceId; description = `Credit note${c.invoice ? ` against ${c.invoice.invoiceNo}` : ''}${c.reason ? ` — ${c.reason}` : ''}`; }
    }
    return {
      id: l.id, date: e.date, type: STATEMENT_TYPE[e.sourceType] || e.sourceType, sourceType: e.sourceType, number, invoiceId, dueDate,
      description, debit: round2(l.debit), credit: round2(l.credit), balance: bal,
    };
  });
  const aging = await arAging(to, clientId);
  const agingRow = aging.clients[0] || { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90p: 0, total: 0, unapplied: 0, invoices: [] };
  return {
    client, from: dayStr(from), to: dayStr(to), openingBalance, rows, closingBalance: bal,
    totalDebit: round2(rows.reduce((s, r) => s + r.debit, 0)), totalCredit: round2(rows.reduce((s, r) => s + r.credit, 0)),
    aging: agingRow,
  };
}

/* ─── VAT return (FTA VAT201 layout) ───────────────────────── */
export async function vatReturn(from: Date, to: Date) {
  const toEx = nextDay(to);
  const [invoices, credits, expenses] = await Promise.all([
    prisma.invoice.findMany({
      where: { docType: 'INVOICE', status: { notIn: ['DRAFT', 'CANCELLED'] }, issueDate: { gte: from, lt: toEx } },
      select: { id: true, invoiceNo: true, issueDate: true, totalAmount: true, tax: true, taxRate: true, currency: true, billingTaxNo: true, client: { select: { id: true, companyName: true, trn: true } } },
      orderBy: { issueDate: 'asc' },
    }),
    prisma.creditNote.findMany({
      where: { status: 'ISSUED', date: { gte: from, lt: toEx } },
      select: { id: true, creditNo: true, date: true, subtotal: true, tax: true, total: true, taxRate: true, invoiceId: true, invoice: { select: { invoiceNo: true } }, client: { select: { id: true, companyName: true } } },
      orderBy: { date: 'asc' },
    }),
    prisma.expense.findMany({
      where: { status: { in: ['APPROVED', 'PAID'] }, date: { gte: from, lt: toEx } },
      select: { id: true, expenseNo: true, date: true, vendor: true, description: true, category: true, amount: true, taxAmount: true, totalAmount: true },
      orderBy: { date: 'asc' },
    }),
  ]);
  const sales = [
    ...invoices.map((i) => ({
      kind: 'INVOICE', id: i.id, number: i.invoiceNo, date: i.issueDate, party: i.client.companyName, trn: i.billingTaxNo || i.client.trn || null,
      taxRate: i.taxRate, net: round2(i.totalAmount - i.tax), vat: round2(i.tax), gross: round2(i.totalAmount),
      rated: i.tax > EPS ? 'STANDARD' : 'ZERO',
    })),
    ...credits.map((c) => ({
      kind: 'CREDIT_NOTE', id: c.id, number: c.creditNo, date: c.date, party: c.client.companyName, trn: null, invoiceId: c.invoiceId,
      taxRate: c.taxRate, net: -round2(c.subtotal), vat: -round2(c.tax), gross: -round2(c.total), rated: c.tax > EPS ? 'STANDARD' : 'ZERO',
    })),
  ];
  const purchases = expenses.map((e) => ({
    kind: 'EXPENSE', id: e.id, number: e.expenseNo, date: e.date, party: e.vendor || '—', description: e.description, category: e.category,
    net: round2(e.amount), vat: round2(e.taxAmount), gross: round2(e.amount + e.taxAmount), recoverable: e.taxAmount > EPS,
  }));
  const sum = (arr: any[], f: (x: any) => number) => round2(arr.reduce((s, x) => s + f(x), 0));
  const std = sales.filter((s) => s.rated === 'STANDARD');
  const zero = sales.filter((s) => s.rated === 'ZERO');
  const recoverable = purchases.filter((p) => p.recoverable);
  const box1 = { amount: sum(std, (x) => x.net), vat: sum(std, (x) => x.vat) };
  const box4 = { amount: sum(zero, (x) => x.net), vat: 0 };
  const box5 = { amount: 0, vat: 0 };
  const box8 = { amount: round2(box1.amount + box4.amount + box5.amount), vat: box1.vat };
  const box9 = { amount: sum(recoverable, (x) => x.net), vat: sum(recoverable, (x) => x.vat) };
  const box10 = { amount: 0, vat: 0 };
  const box11 = { amount: round2(box9.amount + box10.amount), vat: round2(box9.vat + box10.vat) };
  const box12 = box8.vat;
  const box13 = box11.vat;
  const box14 = round2(box12 - box13);

  // Cross-check against the ledger VAT accounts (includes manual journals).
  const { sysAccount } = await import('./chart');
  const [outId, inId] = await Promise.all([sysAccount('VAT_OUTPUT'), sysAccount('VAT_INPUT')]);
  const sums = await sumsByAccount(from, toEx);
  const ledgerOutput = round2((sums.get(outId)?.credit || 0) - (sums.get(outId)?.debit || 0));
  const ledgerInput = round2((sums.get(inId)?.debit || 0) - (sums.get(inId)?.credit || 0));
  return {
    from: dayStr(from), to: dayStr(to),
    boxes: { box1, box4, box5, box8, box9, box10, box11, box12, box13, box14 },
    netVatPayable: box14, position: box14 >= 0 ? 'PAYABLE' : 'REFUNDABLE',
    ledger: { output: ledgerOutput, input: ledgerInput, net: round2(ledgerOutput - ledgerInput), outputDiff: round2(ledgerOutput - box12), inputDiff: round2(ledgerInput - box13) },
    sales, purchases,
  };
}

/* ─── Cash flow by bank account ────────────────────────────── */
const CASH_SOURCE_LABEL: Record<string, string> = {
  PAYMENT: 'Customer receipts', EXPENSE_PAYMENT: 'Expense payments', PAYROLL_PAYMENT: 'Salary payments',
  BANK: 'Manual deposits & withdrawals', TRANSFER: 'Transfers between accounts', OPENING: 'Opening balances',
  MANUAL: 'Journal entries', REVERSAL: 'Journal reversals', INVOICE: 'Invoices', CREDIT_NOTE: 'Credit notes',
  EXPENSE: 'Expenses', PAYROLL: 'Payroll',
};

export async function cashFlow(from: Date, to: Date) {
  const toEx = nextDay(to);
  const cashAccounts = await prisma.ledgerAccount.findMany({
    where: { OR: [{ bankAccountId: { not: null } }, { systemKey: 'UNDEPOSITED' }, { subtype: 'BANK', parentId: { not: null } }] },
    include: { bankAccount: { select: { id: true, name: true, type: true, currency: true } } },
    orderBy: { code: 'asc' },
  });
  const ids = cashAccounts.map((a) => a.id);
  const [before, lines] = await Promise.all([
    sumsByAccount(null, from, { accountId: { in: ids } }),
    prisma.journalLine.findMany({
      where: { accountId: { in: ids }, entry: { status: 'POSTED', date: { gte: from, lt: toEx } } },
      select: { accountId: true, debit: true, credit: true, entry: { select: { sourceType: true, reference: true, date: true } } },
    }),
  ]);
  const monthsMap = new Map<string, { month: string; in: number; out: number }>();
  const accounts = cashAccounts.map((a) => {
    const s = before.get(a.id);
    const opening = s ? round2(s.debit - s.credit) : 0;
    const inflow = new Map<string, number>();
    const outflow = new Map<string, number>();
    for (const l of lines) {
      if (l.accountId !== a.id) continue;
      const src = l.entry.sourceType === 'BANK' && (l.entry.reference || '').startsWith('TRF') ? 'TRANSFER' : l.entry.sourceType;
      if (l.debit) inflow.set(src, (inflow.get(src) || 0) + l.debit);
      if (l.credit) outflow.set(src, (outflow.get(src) || 0) + l.credit);
      const d = l.entry.date;
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      if (!monthsMap.has(key)) monthsMap.set(key, { month: `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`, in: 0, out: 0 });
      const m = monthsMap.get(key)!;
      if (src !== 'TRANSFER') { m.in = round2(m.in + l.debit); m.out = round2(m.out + l.credit); }
    }
    const toList = (m: Map<string, number>) => Array.from(m.entries()).map(([source, amount]) => ({ source, label: CASH_SOURCE_LABEL[source] || source, amount: round2(amount) })).sort((x, y) => y.amount - x.amount);
    const inflows = toList(inflow);
    const outflows = toList(outflow);
    const totalIn = round2(inflows.reduce((t, x) => t + x.amount, 0));
    const totalOut = round2(outflows.reduce((t, x) => t + x.amount, 0));
    return {
      ledgerAccountId: a.id, code: a.code, name: a.name, bankAccountId: a.bankAccountId, type: a.bankAccount?.type || (a.systemKey === 'UNDEPOSITED' ? 'UNDEPOSITED' : 'OTHER'),
      isActive: a.isActive, opening, inflows, outflows, totalIn, totalOut, net: round2(totalIn - totalOut), closing: round2(opening + totalIn - totalOut),
    };
  }).filter((a) => a.bankAccountId || a.opening || a.totalIn || a.totalOut);
  // Consolidated totals leave out transfers between our own accounts (they net to zero).
  const transfers = (list: { source: string; amount: number }[]) => list.filter((f) => f.source === 'TRANSFER').reduce((t, f) => t + f.amount, 0);
  const totals = {
    opening: round2(accounts.reduce((s, a) => s + a.opening, 0)),
    totalIn: round2(accounts.reduce((s, a) => s + a.totalIn - transfers(a.inflows), 0)),
    totalOut: round2(accounts.reduce((s, a) => s + a.totalOut - transfers(a.outflows), 0)),
    closing: round2(accounts.reduce((s, a) => s + a.closing, 0)),
  };
  // Consolidated by source (transfers cancel out across accounts).
  const bySource = new Map<string, { source: string; label: string; in: number; out: number }>();
  for (const a of accounts) {
    for (const f of a.inflows) { const x = bySource.get(f.source) || { source: f.source, label: f.label, in: 0, out: 0 }; x.in = round2(x.in + f.amount); bySource.set(f.source, x); }
    for (const f of a.outflows) { const x = bySource.get(f.source) || { source: f.source, label: f.label, in: 0, out: 0 }; x.out = round2(x.out + f.amount); bySource.set(f.source, x); }
  }
  const monthly = Array.from(monthsMap.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => ({ ...v, net: round2(v.in - v.out) }));
  return { from: dayStr(from), to: dayStr(to), accounts, totals, bySource: Array.from(bySource.values()).map((x) => ({ ...x, net: round2(x.in - x.out) })), monthly };
}
