/**
 * Chart of accounts: the default chart for a UAE service company, system accounts
 * (looked up by `systemKey`), and one ledger account per BankAccount.
 */
import { prisma } from '@/lib/prisma';
import type { ExpenseCategory, LedgerAccountType } from '@/generated/prisma/client';
import { HttpError } from '../http';
import type { Db } from './db';

interface ChartRow {
  code: string;
  name: string;
  type: LedgerAccountType;
  subtype?: string;
  systemKey?: string;
  expenseCategory?: ExpenseCategory;
  parent?: string; // parent code
  description?: string;
}

export const DEFAULT_CHART: ChartRow[] = [
  // Assets
  { code: '1000', name: 'Cash & bank', type: 'ASSET', subtype: 'BANK', systemKey: 'CASH_PARENT', description: 'One sub-account per bank / cash account' },
  { code: '1100', name: 'Accounts receivable', type: 'ASSET', subtype: 'RECEIVABLE', systemKey: 'AR' },
  { code: '1150', name: 'VAT recoverable (input)', type: 'ASSET', subtype: 'TAX', systemKey: 'VAT_INPUT' },
  { code: '1190', name: 'Undeposited funds', type: 'ASSET', subtype: 'CURRENT_ASSET', systemKey: 'UNDEPOSITED', description: 'Receipts/payments recorded without a bank account' },
  { code: '1200', name: 'Prepayments', type: 'ASSET', subtype: 'CURRENT_ASSET', systemKey: 'PREPAYMENTS' },
  { code: '1300', name: 'Employee advances', type: 'ASSET', subtype: 'CURRENT_ASSET' },
  { code: '1500', name: 'Fixed assets', type: 'ASSET', subtype: 'FIXED_ASSET', systemKey: 'FIXED_ASSETS' },
  { code: '1510', name: 'Office equipment & furniture', type: 'ASSET', subtype: 'FIXED_ASSET', parent: '1500' },
  { code: '1520', name: 'Computers & IT equipment', type: 'ASSET', subtype: 'FIXED_ASSET', parent: '1500' },
  { code: '1590', name: 'Accumulated depreciation', type: 'ASSET', subtype: 'FIXED_ASSET', parent: '1500' },
  // Liabilities
  { code: '2000', name: 'Accounts payable', type: 'LIABILITY', subtype: 'PAYABLE', systemKey: 'AP' },
  { code: '2100', name: 'VAT payable (output)', type: 'LIABILITY', subtype: 'TAX', systemKey: 'VAT_OUTPUT' },
  { code: '2200', name: 'Salaries payable', type: 'LIABILITY', subtype: 'PAYROLL', systemKey: 'PAYROLL_PAYABLE' },
  { code: '2210', name: 'Payroll deductions payable', type: 'LIABILITY', subtype: 'PAYROLL', systemKey: 'PAYROLL_DEDUCTIONS' },
  { code: '2300', name: 'Accrued liabilities', type: 'LIABILITY', subtype: 'OTHER', systemKey: 'ACCRUED' },
  { code: '2400', name: 'Customer advances & deposits', type: 'LIABILITY', subtype: 'OTHER', systemKey: 'CUSTOMER_ADVANCES' },
  { code: '2500', name: 'End-of-service gratuity provision', type: 'LIABILITY', subtype: 'PAYROLL' },
  // Equity
  { code: '3000', name: "Owner's capital", type: 'EQUITY', subtype: 'EQUITY', systemKey: 'OWNER_CAPITAL' },
  { code: '3100', name: 'Opening balance equity', type: 'EQUITY', subtype: 'EQUITY', systemKey: 'OPENING_EQUITY' },
  { code: '3200', name: 'Retained earnings', type: 'EQUITY', subtype: 'EQUITY', systemKey: 'RETAINED_EARNINGS' },
  { code: '3300', name: "Owner's drawings", type: 'EQUITY', subtype: 'EQUITY' },
  // Income
  { code: '4000', name: 'Service revenue', type: 'INCOME', subtype: 'REVENUE', systemKey: 'SALES' },
  { code: '4010', name: 'Recruitment & placement fees', type: 'INCOME', subtype: 'REVENUE', parent: '4000' },
  { code: '4020', name: 'Manpower outsourcing', type: 'INCOME', subtype: 'REVENUE', parent: '4000' },
  { code: '4030', name: 'Consultancy & PRO services', type: 'INCOME', subtype: 'REVENUE', parent: '4000' },
  { code: '4900', name: 'Other income', type: 'INCOME', subtype: 'OTHER', systemKey: 'OTHER_INCOME' },
  // Cost of services
  { code: '5000', name: 'Cost of services', type: 'EXPENSE', subtype: 'COST_OF_SALES', systemKey: 'COST_OF_SERVICES' },
  { code: '5010', name: 'Outsourced staff salaries', type: 'EXPENSE', subtype: 'COST_OF_SALES', parent: '5000' },
  { code: '5020', name: 'Visa & immigration costs', type: 'EXPENSE', subtype: 'COST_OF_SALES', parent: '5000' },
  { code: '5030', name: 'Sub-contracted services', type: 'EXPENSE', subtype: 'COST_OF_SALES', parent: '5000' },
  // Operating expenses
  { code: '6000', name: 'Operating expenses', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE', systemKey: 'OPEX' },
  { code: '6010', name: 'Rent', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE', expenseCategory: 'RENT', parent: '6000' },
  { code: '6020', name: 'Utilities', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE', expenseCategory: 'UTILITIES', parent: '6000' },
  { code: '6030', name: 'Office supplies', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE', expenseCategory: 'OFFICE_SUPPLIES', parent: '6000' },
  { code: '6040', name: 'Marketing & advertising', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE', expenseCategory: 'MARKETING', parent: '6000' },
  { code: '6050', name: 'Travel', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE', expenseCategory: 'TRAVEL', parent: '6000' },
  { code: '6060', name: 'Professional fees', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE', expenseCategory: 'PROFESSIONAL_FEES', parent: '6000' },
  { code: '6070', name: 'Repairs & maintenance', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE', expenseCategory: 'MAINTENANCE', parent: '6000' },
  { code: '6080', name: 'Insurance', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE', expenseCategory: 'INSURANCE', parent: '6000' },
  { code: '6090', name: 'IT & software', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE', expenseCategory: 'IT_SOFTWARE', parent: '6000' },
  { code: '6100', name: 'Salaries & wages', type: 'EXPENSE', subtype: 'PAYROLL', systemKey: 'SALARIES', parent: '6000' },
  { code: '6200', name: 'Bank charges', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE', expenseCategory: 'BANK_CHARGES', parent: '6000' },
  { code: '6210', name: 'Taxes, licences & government fees', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE', expenseCategory: 'TAXES', parent: '6000' },
  { code: '6290', name: 'Other expenses', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE', expenseCategory: 'OTHER', parent: '6000' },
  { code: '6800', name: 'Depreciation', type: 'EXPENSE', subtype: 'OPERATING_EXPENSE', parent: '6000' },
  { code: '6900', name: 'Uncategorised', type: 'EXPENSE', subtype: 'OTHER', systemKey: 'SUSPENSE', parent: '6000', description: 'Bank movements not yet categorised' },
];

export type SystemKey =
  | 'CASH_PARENT' | 'AR' | 'VAT_INPUT' | 'UNDEPOSITED' | 'PREPAYMENTS' | 'FIXED_ASSETS'
  | 'AP' | 'VAT_OUTPUT' | 'PAYROLL_PAYABLE' | 'PAYROLL_DEDUCTIONS' | 'ACCRUED' | 'CUSTOMER_ADVANCES'
  | 'OWNER_CAPITAL' | 'OPENING_EQUITY' | 'RETAINED_EARNINGS'
  | 'SALES' | 'OTHER_INCOME' | 'COST_OF_SERVICES' | 'OPEX' | 'SALARIES' | 'SUSPENSE';

const g = globalThis as unknown as {
  __chartEnsured?: Promise<void> | null;
  __sysAccounts?: { at: number; map: Map<string, string>; cat: Map<string, string> };
};

/** Idempotently creates the default chart and a ledger account for every bank account. */
export async function ensureChartOfAccounts(force = false): Promise<void> {
  if (!force && g.__chartEnsured) return g.__chartEnsured;
  const run = (async () => {
    const existing = await prisma.ledgerAccount.findMany();
    const byCode = new Map(existing.map((a) => [a.code, a]));
    const byKey = new Map(existing.filter((a) => a.systemKey).map((a) => [a.systemKey!, a]));
    const byCat = new Map(existing.filter((a) => a.expenseCategory).map((a) => [a.expenseCategory!, a]));

    for (const row of DEFAULT_CHART) {
      const found = (row.systemKey && byKey.get(row.systemKey))
        || (row.expenseCategory && byCat.get(row.expenseCategory))
        || byCode.get(row.code);
      const parentId = row.parent ? byCode.get(row.parent)?.id ?? null : null;
      if (found) {
        // Link an existing same-code account to its system role, never overwrite user edits.
        const patch: any = {};
        if (row.systemKey && !found.systemKey && !byKey.has(row.systemKey)) patch.systemKey = row.systemKey;
        if (row.expenseCategory && !found.expenseCategory && !byCat.has(row.expenseCategory)) patch.expenseCategory = row.expenseCategory;
        if (Object.keys(patch).length) {
          const upd = await prisma.ledgerAccount.update({ where: { id: found.id }, data: patch });
          byCode.set(upd.code, upd);
          if (upd.systemKey) byKey.set(upd.systemKey, upd);
          if (upd.expenseCategory) byCat.set(upd.expenseCategory, upd);
        }
        continue;
      }
      const created = await prisma.ledgerAccount.create({
        data: {
          code: row.code, name: row.name, type: row.type, subtype: row.subtype ?? null,
          systemKey: row.systemKey ?? null, expenseCategory: row.expenseCategory ?? null,
          description: row.description ?? null, parentId,
        },
      });
      byCode.set(created.code, created);
      if (created.systemKey) byKey.set(created.systemKey, created);
      if (created.expenseCategory) byCat.set(created.expenseCategory, created);
    }

    const banks = await prisma.bankAccount.findMany({ where: { ledgerAccount: null } });
    for (const b of banks) await ensureBankLedger(b.id, prisma);
    g.__sysAccounts = undefined;
  })();
  g.__chartEnsured = run;
  try {
    await run;
  } catch (e) {
    g.__chartEnsured = null;
    throw e;
  }
}

async function loadSystemMaps() {
  if (g.__sysAccounts && Date.now() - g.__sysAccounts.at < 60_000) return g.__sysAccounts;
  await ensureChartOfAccounts();
  const rows = await prisma.ledgerAccount.findMany({
    where: { OR: [{ systemKey: { not: null } }, { expenseCategory: { not: null } }] },
    select: { id: true, systemKey: true, expenseCategory: true },
  });
  const map = new Map<string, string>();
  const cat = new Map<string, string>();
  for (const r of rows) {
    if (r.systemKey) map.set(r.systemKey, r.id);
    if (r.expenseCategory) cat.set(r.expenseCategory, r.id);
  }
  g.__sysAccounts = { at: Date.now(), map, cat };
  return g.__sysAccounts;
}

export function invalidateChartCache() {
  g.__sysAccounts = undefined;
}

/** Ledger account id for a system role (AR, VAT_OUTPUT, …). */
export async function sysAccount(key: SystemKey): Promise<string> {
  const { map } = await loadSystemMaps();
  const id = map.get(key);
  if (!id) {
    // Someone may have removed it: re-seed once.
    await ensureChartOfAccounts(true);
    const again = (await loadSystemMaps()).map.get(key);
    if (!again) throw new HttpError(500, `Ledger account for ${key} is missing`);
    return again;
  }
  return id;
}

/** Expense ledger account for an ExpenseCategory (falls back to SUSPENSE). */
export async function expenseAccount(category: string): Promise<string> {
  const { cat } = await loadSystemMaps();
  return cat.get(category) || sysAccount('SUSPENSE');
}

/** Ledger account of a BankAccount, created (1010, 1020 …) on first use. */
export async function ensureBankLedger(bankAccountId: string, db: Db = prisma): Promise<string> {
  const existing = await db.ledgerAccount.findUnique({ where: { bankAccountId } });
  const bank = await db.bankAccount.findUnique({ where: { id: bankAccountId } });
  if (!bank) throw new HttpError(400, 'Bank account not found');
  const name = bank.bankName && bank.type === 'BANK' && !bank.name.includes(bank.bankName)
    ? `${bank.name} (${bank.bankName})` : bank.name;
  if (existing) {
    if (existing.name !== name || existing.isActive !== bank.isActive) {
      await db.ledgerAccount.update({ where: { id: existing.id }, data: { name, isActive: bank.isActive } });
    }
    return existing.id;
  }
  const parent = await db.ledgerAccount.findUnique({ where: { systemKey: 'CASH_PARENT' } });
  const codes = await db.ledgerAccount.findMany({ where: { code: { gte: '1001', lt: '1100' } }, select: { code: true } });
  const used = new Set(codes.map((c) => c.code));
  let code = '';
  for (let n = 1010; n < 1100; n += 10) if (!used.has(String(n))) { code = String(n); break; }
  if (!code) for (let n = 1001; n < 1100; n++) if (!used.has(String(n))) { code = String(n); break; }
  if (!code) code = `1000-${bank.id.slice(-4)}`;
  const created = await db.ledgerAccount.create({
    data: {
      code, name, type: 'ASSET', subtype: 'BANK', bankAccountId, parentId: parent?.id ?? null,
      isActive: bank.isActive, description: `${bank.type.replace('_', ' ').toLowerCase()} account`,
    },
  });
  return created.id;
}
