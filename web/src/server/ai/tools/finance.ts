// Ported from api/src/ai/tools/finance.js
/**
 * Finance domain tools: Invoice, Expense, Payroll, BankAccount, AccountTransaction, Budget.
 */
import { prisma } from '@/lib/prisma';
import type { AiTool } from './_registry';
import { ToolError } from './_registry';
import { argDate, argDateEnd, dateRange, dubaiKey, dubaiYM, resolveClient, round, thisYear } from './_util';


const INVOICE_DOC_TYPES = ['INVOICE', 'PROFORMA_INVOICE', 'QUOTATION'];
const INVOICE_STATUSES = ['DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED', 'ACCEPTED', 'REJECTED'];
/** Statuses that can still carry a balance owed. */
const OPEN_INVOICE_STATUSES = ['SENT', 'PARTIALLY_PAID', 'OVERDUE']; // = invoices.controller OUTSTANDING_STATUSES
const balanceOf = (i: { totalAmount: number; amountPaid?: number | null; amountCredited?: number | null }) =>
  Math.max(0, (i.totalAmount || 0) - (i.amountPaid || 0) - (i.amountCredited || 0));
const money = (n: number) => `${Math.round(n || 0).toLocaleString()} AED`;
const EXPENSE_CATEGORIES = ['RENT', 'UTILITIES', 'OFFICE_SUPPLIES', 'MARKETING', 'TRAVEL', 'PROFESSIONAL_FEES', 'MAINTENANCE', 'INSURANCE', 'IT_SOFTWARE', 'BANK_CHARGES', 'TAXES', 'OTHER'];
const EXPENSE_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'PAID', 'REJECTED'];
const PAYROLL_STATUSES = ['DRAFT', 'PROCESSED', 'APPROVED', 'PAID'];
const BUDGET_PERIODS = ['MONTHLY', 'QUARTERLY', 'YEARLY'];

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const MAX_ROWS = 100;

/** Mirrors bankAccounts.js's computeBalance(): openingBalance + sum of signed AccountTransaction.amount. */
async function computeBalance(accountId: string, openingBalance: number) {
  const agg = await prisma.accountTransaction.aggregate({ where: { accountId }, _sum: { amount: true } });
  return openingBalance + (agg._sum.amount || 0);
}

/** Mirrors budgets.js's periodRange(): the [gte,lt) date window a Budget row covers. */
function periodRange(period: string, year: any, month: any, quarter: any) {
  const y = parseInt(year);
  if (period === 'MONTHLY') {
    const m = parseInt(month);
    return { gte: new Date(y, m - 1, 1), lt: new Date(y, m, 1) };
  }
  if (period === 'QUARTERLY') {
    const q = parseInt(quarter);
    return { gte: new Date(y, (q - 1) * 3, 1), lt: new Date(y, (q - 1) * 3 + 3, 1) };
  }
  return { gte: new Date(y, 0, 1), lt: new Date(y + 1, 0, 1) };
}

const tools: AiTool[] = [
  {
    name: 'searchInvoices',
    description: "Search invoices/proforma invoices/quotations by status, client, or issue/due date range, with balances due. Use overdueOnly for 'overdue/late/unpaid past due' questions — it is computed from the due date and unpaid balance (not only the stored OVERDUE status). Defaults to real invoices (docType INVOICE). Returns up to 100 rows plus totals.",
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: INVOICE_STATUSES, description: 'Filter by stored invoice status' },
        overdueOnly: { type: 'boolean', description: 'Only invoices past their due date with a balance still owed (any open status)' },
        unpaidOnly: { type: 'boolean', description: 'Only invoices with a balance still owed (sent, partially paid or overdue)' },
        clientName: { type: 'string', description: 'Only this client (company name)' },
        docType: { type: 'string', enum: INVOICE_DOC_TYPES, description: "Document type, defaults to 'INVOICE'" },
        dateField: { type: 'string', enum: ['issueDate', 'dueDate'], description: 'Which date fromDate/toDate filter (default issueDate)' },
        fromDate: { type: 'string', description: 'YYYY-MM-DD (inclusive)' },
        toDate: { type: 'string', description: 'YYYY-MM-DD (inclusive)' },
        limit: { type: 'integer', minimum: 1, maximum: MAX_ROWS },
      },
      additionalProperties: false,
    },
    permission: { module: 'invoices', action: 'view' }, group: 'ask',
    handler: async (args) => {
      const docType = args.docType || 'INVOICE';
      const where: any = { docType };
      if (args.status) where.status = args.status;
      const open = !!(args.overdueOnly || args.unpaidOnly);
      if (open && !args.status) where.status = { in: OPEN_INVOICE_STATUSES };
      const dateField = args.dateField === 'dueDate' ? 'dueDate' : 'issueDate';
      if (args.fromDate || args.toDate) {
        const from = argDate(args.fromDate, 'fromDate'); const to = argDateEnd(args.toDate, 'toDate');
        if (from && to && from > to) throw new ToolError('fromDate is after toDate');
        where[dateField] = { ...(from && { gte: from }), ...(to && { lte: to }) };
      }
      if (args.clientName) where.clientId = (await resolveClient(args.clientName)).id;
      const todayStart = argDate(dubaiKey(), 'today')!;
      // Overdue = past due (issue date when no due date, as the dashboard/aging do) with a balance owed.
      const isOverdue = (i: any) => (i.dueDate || i.issueDate) < todayStart;
      const take = Math.min(args.limit || MAX_ROWS, MAX_ROWS);
      const select = { invoiceNo: true, docType: true, totalAmount: true, amountPaid: true, amountCredited: true, currency: true, status: true, issueDate: true, dueDate: true, paidDate: true, client: { select: { companyName: true } } };
      // Balance filtering needs every candidate row (balance is derived), so fetch the
      // matching set with a narrow select when filtering on balance; it stays small.
      let rows: any[];
      let total: number;
      if (open) {
        const all = await prisma.invoice.findMany({ where, select, orderBy: args.overdueOnly ? { dueDate: 'asc' } : { issueDate: 'desc' }, take: 5000 });
        const owed = all.filter((i) => balanceOf(i) > 0.005 && (!args.overdueOnly || isOverdue(i)));
        total = owed.length;
        rows = owed;
      } else {
        [rows, total] = await Promise.all([
          prisma.invoice.findMany({ where, take, orderBy: { issueDate: 'desc' }, select }),
          prisma.invoice.count({ where }),
        ]);
      }
      const sumTotal = rows.reduce((s, i) => s + (i.totalAmount || 0), 0);
      const sumBalance = rows.reduce((s, i) => s + balanceOf(i), 0);
      const shown = rows.slice(0, take);
      const now = Date.now();
      const table = {
        columns: [
          { key: 'invoiceNo', label: 'Invoice No' }, { key: 'client', label: 'Client' },
          { key: 'totalAmount', label: 'Total' }, { key: 'balance', label: 'Balance due' }, { key: 'status', label: 'Status' },
          { key: 'issueDate', label: 'Issued' }, { key: 'dueDate', label: 'Due' },
          ...(args.overdueOnly ? [{ key: 'daysOverdue', label: 'Days overdue' }] : [{ key: 'paidDate', label: 'Paid' }]),
        ],
        rows: shown.map((i) => ({
          invoiceNo: i.invoiceNo, client: i.client?.companyName || '—', totalAmount: round(i.totalAmount), balance: round(balanceOf(i)), status: i.status,
          issueDate: dubaiKey(i.issueDate), dueDate: i.dueDate ? dubaiKey(i.dueDate) : '—',
          ...(args.overdueOnly
            ? { daysOverdue: Math.max(0, Math.floor((now - (i.dueDate || i.issueDate).getTime()) / 86_400_000)) }
            : { paidDate: i.paidDate ? dubaiKey(i.paidDate) : '—' }),
        })),
      };
      const cappedNote = total > shown.length ? ` (showing ${shown.length} of ${total} — refine the question to narrow it down)` : '';
      const kind = args.overdueOnly ? 'overdue ' : args.unpaidOnly ? 'unpaid ' : '';
      const noun = docType.toLowerCase().replace('_', ' ');
      const period = args.fromDate || args.toDate ? ` with ${dateField === 'dueDate' ? 'due' : 'issue'} date ${args.fromDate || 'any'} to ${args.toDate || 'any'}` : '';
      const totals = open || args.status
        ? ` Total ${money(sumTotal)}, balance still owed ${money(sumBalance)}${open ? '' : ' (on the listed rows)'}.`
        : '';
      return { summary: `Found ${total} ${kind}${noun}${total === 1 ? '' : 's'}${period} (as of ${dubaiKey()}).${totals}${cappedNote}`, table };
    },
  },
  {
    name: 'getRevenueSummary',
    description: 'Monthly revenue for a date range (default: this calendar year, Gulf time): invoiced (invoices issued, excl. draft/cancelled) and collected (payments actually received, including partial payments), by month.',
    parameters: {
      type: 'object',
      properties: {
        fromDate: { type: 'string', description: 'YYYY-MM-DD, defaults to Jan 1 of the current year' },
        toDate: { type: 'string', description: 'YYYY-MM-DD, defaults to Dec 31 of the current year' },
      },
      additionalProperties: false,
    },
    permission: [{ module: 'invoices', action: 'view' }, { module: 'finance', action: 'view' }], group: 'report',
    handler: async (args) => {
      const { from, to, label } = dateRange(args, thisYear());
      const [invoices, payments] = await Promise.all([
        prisma.invoice.findMany({
          where: { docType: 'INVOICE', status: { notIn: ['DRAFT', 'CANCELLED'] }, issueDate: { gte: from, lte: to } },
          select: { totalAmount: true, issueDate: true },
        }),
        prisma.invoicePayment.findMany({ where: { date: { gte: from, lte: to } }, select: { amount: true, date: true } }),
      ]);
      const ym = (d: Date) => dubaiKey(d).slice(0, 7);
      const inv: Record<string, number> = {}; const col: Record<string, number> = {};
      for (const i of invoices) inv[ym(i.issueDate)] = (inv[ym(i.issueDate)] || 0) + i.totalAmount;
      for (const p of payments) col[ym(p.date)] = (col[ym(p.date)] || 0) + p.amount;
      const rows: any[] = [];
      const startYM = dubaiYM(from); const end = ym(to);
      for (let y = startYM.year, m = startYM.month; `${y}-${String(m).padStart(2, '0')}` <= end && rows.length < 120; m === 12 ? (y++, m = 1) : m++) {
        const k = `${y}-${String(m).padStart(2, '0')}`;
        rows.push({ month: `${MONTH_LABELS[m - 1]} ${y}`, invoiced: round(inv[k] || 0), collected: round(col[k] || 0) });
      }
      const totalInv = invoices.reduce((s, i) => s + i.totalAmount, 0);
      const totalCol = payments.reduce((s, p) => s + p.amount, 0);
      const table = { columns: [{ key: 'month', label: 'Month' }, { key: 'invoiced', label: 'Invoiced (AED)' }, { key: 'collected', label: 'Collected (AED)' }], rows };
      return {
        summary: `${label}: invoiced ${money(totalInv)} across ${invoices.length} invoice${invoices.length === 1 ? '' : 's'}; collected ${money(totalCol)} across ${payments.length} payment${payments.length === 1 ? '' : 's'}.`,
        table,
        chart: { type: 'bar', xKey: 'month', series: [{ key: 'invoiced', label: 'Invoiced' }, { key: 'collected', label: 'Collected' }] },
      };
    },
  },
  {
    name: 'searchExpenses',
    description: 'Search expenses by category, status, or date range. Returns up to 100 rows.',
    parameters: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: EXPENSE_CATEGORIES, description: 'Filter by expense category' },
        status: { type: 'string', enum: EXPENSE_STATUSES, description: 'Filter by expense status' },
        fromDate: { type: 'string', description: 'ISO date, filters by expense date' },
        toDate: { type: 'string', description: 'ISO date, filters by expense date' },
        limit: { type: 'integer', minimum: 1, maximum: MAX_ROWS },
      },
      additionalProperties: false,
    },
    permission: { module: 'finance', action: 'view' }, group: 'ask',
    handler: async (args) => {
      const where: any = {};
      if (args.category) where.category = args.category;
      if (args.status) where.status = args.status;
      if (args.fromDate || args.toDate) {
        const from = argDate(args.fromDate, 'fromDate'); const to = argDateEnd(args.toDate, 'toDate');
        if (from && to && from > to) throw new ToolError('fromDate is after toDate');
        where.date = { ...(from && { gte: from }), ...(to && { lte: to }) };
      }
      const take = Math.min(args.limit || MAX_ROWS, MAX_ROWS);
      const [rows, total, agg] = await Promise.all([
        prisma.expense.findMany({ where, take, orderBy: { date: 'desc' }, select: { expenseNo: true, category: true, vendor: true, amount: true, totalAmount: true, status: true, date: true } }),
        prisma.expense.count({ where }),
        prisma.expense.aggregate({ where, _sum: { totalAmount: true } }),
      ]);
      const table = {
        columns: [
          { key: 'expenseNo', label: 'Expense No' }, { key: 'category', label: 'Category' }, { key: 'vendor', label: 'Vendor' },
          { key: 'amount', label: 'Amount' }, { key: 'totalAmount', label: 'Total Amount' }, { key: 'status', label: 'Status' }, { key: 'date', label: 'Date' },
        ],
        rows: rows.map((e) => ({
          expenseNo: e.expenseNo, category: e.category, vendor: e.vendor || '—', amount: e.amount,
          totalAmount: e.totalAmount, status: e.status, date: e.date.toISOString().slice(0, 10),
        })),
      };
      const cappedNote = total > take ? ` (showing ${take} of ${total})` : '';
      const period = args.fromDate || args.toDate ? ` dated ${args.fromDate || 'any time'} to ${args.toDate || 'today'}` : ' (all dates)';
      return { summary: `Found ${total} expense${total === 1 ? '' : 's'}${period}, totalling ${Math.round(agg._sum.totalAmount || 0).toLocaleString()} AED incl. VAT${cappedNote}.`, table };
    },
  },
  {
    name: 'getExpenseBreakdownByCategory',
    description: 'Get total expenses grouped by category (excluding draft and rejected expenses) for a date range, defaulting to the current year.',
    parameters: {
      type: 'object',
      properties: {
        fromDate: { type: 'string', description: 'ISO date, defaults to Jan 1 of the current year' },
        toDate: { type: 'string', description: 'ISO date, defaults to Dec 31 of the current year' },
      },
      additionalProperties: false,
    },
    permission: { module: 'finance', action: 'view' }, group: 'report',
    handler: async (args) => {
      const { from, to, label } = dateRange(args, thisYear());
      const where: any = { date: { gte: from, lte: to }, status: { notIn: ['DRAFT', 'REJECTED'] } };
      const groups = await prisma.expense.groupBy({ by: ['category'], where, _sum: { totalAmount: true }, _count: { _all: true } });
      const total = groups.reduce((s, g) => s + (g._sum.totalAmount || 0), 0);
      const table = {
        columns: [{ key: 'category', label: 'Category' }, { key: 'amount', label: 'Amount' }, { key: 'count', label: 'Count' }],
        rows: EXPENSE_CATEGORIES.map((c) => {
          const g = groups.find((x) => x.category === c);
          return { category: c, amount: g?._sum.totalAmount || 0, count: g?._count._all || 0 };
        }),
      };
      return { summary: `Total expenses (excl. draft/rejected, incl. VAT) of ${Math.round(total).toLocaleString()} AED for ${label} across ${groups.length} categories.`, table: { ...table, rows: table.rows.filter((r) => r.count > 0) } };
    },
  },
  {
    name: 'searchPayrollRecords',
    description: 'Search payroll records by month, year, or status. Returns up to 100 rows.',
    parameters: {
      type: 'object',
      properties: {
        month: { type: 'integer', minimum: 1, maximum: 12 },
        year: { type: 'integer' },
        status: { type: 'string', enum: PAYROLL_STATUSES },
        limit: { type: 'integer', minimum: 1, maximum: MAX_ROWS },
      },
      additionalProperties: false,
    },
    permission: { module: 'payroll', action: 'view' }, group: 'ask',
    handler: async (args) => {
      const where: any = {};
      if (args.month) where.month = args.month;
      if (args.year) where.year = args.year;
      if (args.status) where.status = args.status;
      const take = Math.min(args.limit || MAX_ROWS, MAX_ROWS);
      const [rows, total] = await Promise.all([
        prisma.payroll.findMany({
          where, take, orderBy: [{ year: 'desc' }, { month: 'desc' }],
          include: { employee: { select: { firstName: true, lastName: true } } },
        }),
        prisma.payroll.count({ where }),
      ]);
      const table = {
        columns: [
          { key: 'employee', label: 'Employee' }, { key: 'month', label: 'Month' }, { key: 'year', label: 'Year' },
          { key: 'grossSalary', label: 'Gross Salary' }, { key: 'netSalary', label: 'Net Salary' },
          { key: 'deductions', label: 'Deductions' }, { key: 'status', label: 'Status' },
        ],
        rows: rows.map((p) => ({
          employee: `${p.employee.firstName} ${p.employee.lastName}`, month: p.month, year: p.year,
          grossSalary: p.grossSalary, netSalary: p.netSalary, deductions: p.deductions, status: p.status,
        })),
      };
      const cappedNote = total > take ? ` (showing ${take} of ${total})` : '';
      return { summary: `Found ${total} payroll record${total === 1 ? '' : 's'}${cappedNote}.`, table };
    },
  },
  {
    name: 'getPayrollSummary',
    description: 'Get aggregate gross salary, net salary, and deductions across all payroll records for a given month/year, defaulting to the current month.',
    parameters: {
      type: 'object',
      properties: {
        month: { type: 'integer', minimum: 1, maximum: 12, description: 'Defaults to the current month' },
        year: { type: 'integer', description: 'Defaults to the current year' },
      },
      additionalProperties: false,
    },
    permission: { module: 'payroll', action: 'view' }, group: 'report',
    handler: async (args) => {
      const now = new Date();
      const month = args.month || now.getMonth() + 1;
      const year = args.year || now.getFullYear();
      const agg = await prisma.payroll.aggregate({
        where: { month, year },
        _sum: { grossSalary: true, netSalary: true, deductions: true },
        _count: { _all: true },
      });
      const table = {
        columns: [{ key: 'metric', label: 'Metric' }, { key: 'amount', label: 'Amount' }],
        rows: [
          { metric: 'Gross Salary', amount: agg._sum.grossSalary || 0 },
          { metric: 'Net Salary', amount: agg._sum.netSalary || 0 },
          { metric: 'Deductions', amount: agg._sum.deductions || 0 },
        ],
      };
      return {
        summary: `Payroll for ${MONTH_LABELS[month - 1]} ${year}: ${agg._count._all} record${agg._count._all === 1 ? '' : 's'}, gross ${(agg._sum.grossSalary || 0).toLocaleString()} AED, net ${(agg._sum.netSalary || 0).toLocaleString()} AED, deductions ${(agg._sum.deductions || 0).toLocaleString()} AED.`,
        table,
      };
    },
  },
  {
    name: 'getBankAccountBalances',
    description: 'List all active bank/cash accounts with their computed current balance (opening balance plus all transactions).',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    permission: { module: 'finance', action: 'view' }, group: 'ask',
    handler: async () => {
      const accounts = await prisma.bankAccount.findMany({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
      const withBalances = await Promise.all(
        accounts.map(async (a) => ({ ...a, currentBalance: await computeBalance(a.id, a.openingBalance) }))
      );
      const table = {
        columns: [{ key: 'name', label: 'Account' }, { key: 'type', label: 'Type' }, { key: 'currentBalance', label: 'Current Balance' }],
        rows: withBalances.map((a) => ({ name: a.name, type: a.type, currentBalance: a.currentBalance })),
      };
      const totalBalance = withBalances.reduce((s, a) => s + a.currentBalance, 0);
      return { summary: `${withBalances.length} active account${withBalances.length === 1 ? '' : 's'} totaling ${totalBalance.toLocaleString()} AED.`, table };
    },
  },
  {
    name: 'getBudgetVsActualReport',
    description: 'Compare budgeted amounts against actual spend per category for a given period, defaulting to the current month.',
    parameters: {
      type: 'object',
      properties: {
        year: { type: 'integer', description: 'Defaults to the current year' },
        period: { type: 'string', enum: BUDGET_PERIODS, description: "Defaults to 'MONTHLY'" },
        month: { type: 'integer', minimum: 1, maximum: 12, description: 'Required when period is MONTHLY, defaults to the current month' },
        quarter: { type: 'integer', minimum: 1, maximum: 4, description: 'Required when period is QUARTERLY' },
      },
      additionalProperties: false,
    },
    permission: { module: 'finance', action: 'view' }, group: 'report',
    handler: async (args) => {
      const now = new Date();
      const year = args.year || now.getFullYear();
      const period = args.period || 'MONTHLY';
      const month = args.month || (period === 'MONTHLY' ? now.getMonth() + 1 : undefined);
      const quarter = args.quarter;

      const where: any = { year, period };
      if (period === 'MONTHLY' && month) where.month = month;
      if (period === 'QUARTERLY' && quarter) where.quarter = quarter;

      const budgets = await prisma.budget.findMany({ where, orderBy: { category: 'asc' } });
      const results = await Promise.all(
        budgets.map(async (b) => {
          const range = periodRange(b.period, b.year, b.month, b.quarter);
          const agg = await prisma.expense.aggregate({
            where: { category: b.category, status: { notIn: ['DRAFT', 'REJECTED'] }, date: { gte: range.gte, lt: range.lt } },
            _sum: { totalAmount: true },
          });
          const actual = agg._sum.totalAmount || 0;
          return {
            category: b.category, budgeted: b.amount, actual, variance: b.amount - actual,
            pctUsed: b.amount ? Math.round((actual / b.amount) * 1000) / 10 : 0,
          };
        })
      );
      const table = {
        columns: [
          { key: 'category', label: 'Category' }, { key: 'budgeted', label: 'Budgeted' }, { key: 'actual', label: 'Actual' },
          { key: 'variance', label: 'Variance' }, { key: 'pctUsed', label: '% Used' },
        ],
        rows: results,
      };
      const totalBudgeted = results.reduce((s, r) => s + r.budgeted, 0);
      const totalActual = results.reduce((s, r) => s + r.actual, 0);
      return {
        summary: `${results.length} budget line${results.length === 1 ? '' : 's'} for ${period} ${year}${month ? `/${month}` : ''}${quarter ? ` Q${quarter}` : ''}: budgeted ${totalBudgeted.toLocaleString()} AED vs actual ${totalActual.toLocaleString()} AED.`,
        table,
      };
    },
  },
];

export default tools;
