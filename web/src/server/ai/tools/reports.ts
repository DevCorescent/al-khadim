// Ported from api/src/ai/tools/reports.js
/**
 * Cross-module aggregate tools: company-wide and financial KPI summaries.
 */
import { prisma } from '@/lib/prisma';
import type { AiTool } from './_registry';


/** Mirrors bankAccounts.js's computeBalance(): openingBalance + sum of signed AccountTransaction.amount. */
async function computeBalance(accountId: string, openingBalance: number) {
  const agg = await prisma.accountTransaction.aggregate({ where: { accountId }, _sum: { amount: true } });
  return openingBalance + (agg._sum.amount || 0);
}

const tools: AiTool[] = [
  {
    name: 'getCompanyKPISummary',
    description: 'Get operational headline counts across the company: open jobs, active candidates in the pipeline, active employees, and active clients. No financial figures — safe for all roles.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    permission: { module: 'dashboard', action: 'view' }, group: 'report',
    handler: async (_args, ctx) => {
      // Each count only for modules this user may view (dashboard.view alone reveals nothing else).
      const n = (ok: boolean, q: () => Promise<number>) => (ok ? q() : Promise.resolve(null));
      const [openJobs, activeCandidates, activeEmployees, activeClients] = await Promise.all([
        n(ctx.can('jobs'), () => prisma.job.count({ where: { status: 'OPEN' } })),
        n(ctx.can('candidates'), () => prisma.candidate.count({ where: { status: { notIn: ['REJECTED'] } } })),
        n(ctx.can('employees'), () => prisma.employee.count({ where: { status: 'ACTIVE' } })),
        n(ctx.can('clients'), () => prisma.client.count({ where: { status: 'APPROVED', isActive: true } })),
      ]);
      const all = [
        { key: 'openJobs', label: 'Open Jobs', value: openJobs },
        { key: 'activeCandidates', label: 'Active Candidates', value: activeCandidates },
        { key: 'activeEmployees', label: 'Active Employees', value: activeEmployees },
        { key: 'activeClients', label: 'Active Clients', value: activeClients },
      ].filter((m) => m.value !== null);
      if (!all.length) return { summary: 'No headline counts are available for your permissions.' };
      const table = {
        columns: all.map((m) => ({ key: m.key, label: m.label })),
        rows: [Object.fromEntries(all.map((m) => [m.key, m.value]))],
      };
      return {
        summary: all.map((m) => `${m.label}: ${m.value}`).join(', ') + '.',
        table,
      };
    },
  },
  {
    name: 'getFinancialKPISummary',
    description: 'Get headline financial KPIs: total revenue and expenses for the current year, and current total cash position across all bank/cash accounts.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    permission: { module: 'finance', action: 'view' }, group: 'report',
    handler: async () => {
      const now = new Date();
      const yearStart = new Date(now.getFullYear(), 0, 1);
      const yearEnd = new Date(now.getFullYear(), 11, 31, 23, 59, 59);

      const [revenueAgg, expenseAgg, accounts] = await Promise.all([
        prisma.invoice.aggregate({
          where: { docType: 'INVOICE', status: 'PAID', paidDate: { gte: yearStart, lte: yearEnd } },
          _sum: { totalAmount: true },
        }),
        prisma.expense.aggregate({
          where: { date: { gte: yearStart, lte: yearEnd }, status: { notIn: ['DRAFT', 'REJECTED'] } },
          _sum: { totalAmount: true },
        }),
        prisma.bankAccount.findMany({ where: { isActive: true } }),
      ]);

      const balances = await Promise.all(accounts.map((a) => computeBalance(a.id, a.openingBalance)));
      const cashPosition = balances.reduce((s, b) => s + b, 0);
      const revenue = revenueAgg._sum.totalAmount || 0;
      const expenses = expenseAgg._sum.totalAmount || 0;

      const table = {
        columns: [
          { key: 'revenue', label: `Revenue (${now.getFullYear()})` }, { key: 'expenses', label: `Expenses (${now.getFullYear()})` },
          { key: 'cashPosition', label: 'Cash Position' },
        ],
        rows: [{ revenue, expenses, cashPosition }],
      };
      return {
        summary: `Revenue for ${now.getFullYear()}: ${revenue.toLocaleString()} AED. Expenses: ${expenses.toLocaleString()} AED. Current cash position across ${accounts.length} account${accounts.length === 1 ? '' : 's'}: ${cashPosition.toLocaleString()} AED.`,
        table,
      };
    },
  },
];

export default tools;
