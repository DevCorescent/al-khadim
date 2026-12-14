/**
 * Accounting settings, stored in SiteConfig under the key `accounting`.
 */
import { prisma } from '@/lib/prisma';
import type { Db } from './db';

export const ACCOUNTING_SETTINGS_KEY = 'accounting';

export interface AccountingSettings {
  /** Entries dated on or before this day ("YYYY-MM-DD") can't be posted, changed or voided. */
  lockDate?: string | null;
  /** 1–12; the month the financial year starts. */
  fiscalYearStartMonth: number;
  baseCurrency: string;
  /** Ledger account invoices are credited to (defaults to the SALES system account). */
  defaultRevenueAccountId?: string | null;
}

export const DEFAULT_SETTINGS: AccountingSettings = {
  lockDate: null,
  fiscalYearStartMonth: 1,
  baseCurrency: 'AED',
  defaultRevenueAccountId: null,
};

export async function getAccountingSettings(db: Db = prisma): Promise<AccountingSettings> {
  const row = await db.siteConfig.findUnique({ where: { key: ACCOUNTING_SETTINGS_KEY } });
  const v = (row?.value as any) || {};
  return {
    ...DEFAULT_SETTINGS,
    ...v,
    fiscalYearStartMonth: Math.min(12, Math.max(1, Number(v.fiscalYearStartMonth) || 1)),
  };
}

export async function saveAccountingSettings(patch: Partial<AccountingSettings>, userId?: string) {
  const current = await getAccountingSettings();
  const value = { ...current, ...patch };
  await prisma.siteConfig.upsert({
    where: { key: ACCOUNTING_SETTINGS_KEY },
    create: { key: ACCOUNTING_SETTINGS_KEY, value: value as any, updatedBy: userId },
    update: { value: value as any, updatedBy: userId },
  });
  return value;
}

/** Start (UTC midnight) of the financial year containing `d`. */
export function fiscalYearStart(d: Date, startMonth: number): Date {
  const m = startMonth - 1;
  const y = d.getUTCMonth() >= m ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return new Date(Date.UTC(y, m, 1));
}
