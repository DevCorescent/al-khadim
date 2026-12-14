/**
 * Periodic business sweeps, run from the email scheduler's interval but at most
 * once every SWEEP_MS (default 5 minutes). Each module owns its own sweep file;
 * a failure in one never stops the others.
 *
 *  - accounting: overdue invoice status, recurring invoices
 *  - crm:        task reminders, lead/deal scoring refresh
 *  - hr-records: document status, contract/probation housekeeping
 *  - hr-time:    leave accrual, auto-absent marking, timesheet drafts
 *  - automation: time-based triggers (invoice due soon / overdue, interview reminder,
 *                expiring documents)
 *  - analytics:  daily roll-ups + raw page-view retention (self-throttled to every 6 h)
 */
import { accountingSweep } from '../accounting/sweep';
import { crmSweep } from '../crm/sweep';
import { automationSweep } from '../automation/sweep';
import { hrRecordsSweep } from '../hr/recordsSweep';
import { hrTimeSweep } from '../hr/timeSweep';
import { analyticsSweep } from '../analytics/sweep';

const SWEEP_MS = Number(process.env.SWEEP_MS) || 5 * 60_000;

const g = globalThis as unknown as { __lastSweepAt?: number; __sweepRunning?: boolean };

export async function runSweeps(force = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (g.__sweepRunning) return { skipped: 'already running' };
  if (!force && g.__lastSweepAt && now - g.__lastSweepAt < SWEEP_MS) return { skipped: 'not due' };
  g.__sweepRunning = true;
  g.__lastSweepAt = now;
  const result: Record<string, string> = {};
  try {
    for (const [name, fn] of [['accounting', accountingSweep], ['crm', crmSweep], ['hr-records', hrRecordsSweep], ['hr-time', hrTimeSweep], ['automation', automationSweep], ['analytics', () => analyticsSweep(force)]] as const) {
      try { await fn(); result[name] = 'ok'; }
      catch (e: any) { result[name] = 'error: ' + (e?.message || e); console.error(`[sweep:${name}]`, e?.message || e); }
    }
  } finally {
    g.__sweepRunning = false;
  }
  return result;
}
