/**
 * Periodic accounting sweep (every ~5 minutes, see src/server/scheduler/sweeps.ts):
 *  - issued tax invoices past their due date with a balance → OVERDUE
 *  - generate due recurring invoices
 */
import { prisma } from '@/lib/prisma';
import { startOfDay } from './db';
import { runDueRecurring } from './recurring';

export async function markOverdueInvoices(now = new Date()) {
  const today = startOfDay(now);
  // Status only (the ledger entry doesn't depend on it). Balance > 0 is checked in SQL.
  const n = await prisma.$executeRaw`
    UPDATE invoices SET status = 'OVERDUE', "updatedAt" = NOW()
    WHERE "docType" = 'INVOICE' AND status = 'SENT' AND "dueDate" IS NOT NULL AND "dueDate" < ${today}
      AND ("totalAmount" - amount_paid - amount_credited) > 0.005`;
  return n;
}

export async function accountingSweep(): Promise<void> {
  await markOverdueInvoices();
  await runDueRecurring();
}
