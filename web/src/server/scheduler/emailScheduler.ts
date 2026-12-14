// Ported from api/src/scheduler/emailScheduler.js
/**
 * Background email scheduler.
 *
 * Polls the scheduled_emails table for messages whose sendAt time has passed
 * and delivers them via the module-aware mailer. Failed sends are retried up
 * to 3 times before being marked FAILED. Runs in-process via setInterval so
 * no extra infrastructure is required.
 *
 * Throughput: each tick claims batches of EMAIL_BATCH (default 100) rows and
 * sends them EMAIL_CONCURRENCY (default 5) at a time, looping until nothing is
 * due or the EMAIL_TICK_BUDGET_MS (default 45s) budget is spent.
 *
 * Suppression is re-checked right before sending (someone may unsubscribe after
 * a campaign was queued): marketing rows skip any suppressed address, automation
 * rows skip addresses suppressed with scope "all".
 */
import { prisma } from '@/lib/prisma';
import { sendMail } from '../utils/mailer';
import { runSweeps } from './sweeps';
import { runAsSystem } from '../audit/logger';
import { suppressedSet } from '../automation/suppression';
import { normEmail, unsubscribeOneClickUrl } from '../automation/links';

const POLL_MS = Number(process.env.EMAIL_POLL_MS) || 60_000;
const MAX_ATTEMPTS = 3;
const BATCH = Math.max(1, Number(process.env.EMAIL_BATCH) || 100);
const CONCURRENCY = Math.max(1, Number(process.env.EMAIL_CONCURRENCY) || 5);
const TICK_BUDGET_MS = Number(process.env.EMAIL_TICK_BUDGET_MS) || 45_000;

// The timer lives on globalThis (not module scope) because Next dev re-evaluates
// modules on hot reload; a module-level `let timer` would reset and a second
// interval would start polling alongside the first.
const globalForScheduler = globalThis as unknown as {
  __emailSchedulerTimer?: ReturnType<typeof setInterval> | null;
  __emailSchedulerBusy?: boolean;
};

type Row = Awaited<ReturnType<typeof prisma.scheduledEmail.findMany>>[number];

async function deliver(email: Row, blocked: Set<string>): Promise<boolean> {
  // Claim the row before sending: the interval poller and a manual
  // /emails/run-scheduler call can overlap, and only the one whose
  // conditional update wins may deliver it (no double sends).
  const claim = await prisma.scheduledEmail.updateMany({
    where: { id: email.id, status: 'PENDING', attempts: email.attempts },
    data: { attempts: { increment: 1 } },
  });
  if (claim.count === 0) return false;
  const attempts = email.attempts + 1;

  if (blocked.has(normEmail(email.to))) {
    await prisma.scheduledEmail.update({
      where: { id: email.id },
      data: { status: 'CANCELLED', error: 'Recipient is on the suppression list (unsubscribed)' },
    });
    return true;
  }

  const marketing = email.kind === 'marketing';
  try {
    await sendMail({
      module: email.module,
      to: email.to,
      cc: email.cc || undefined,
      bcc: email.bcc || undefined,
      subject: email.subject,
      html: email.html || undefined,
      text: email.text || undefined,
      // This row already tracks its own history — sendMail() must not
      // create a second log entry for it.
      scheduledEmailId: email.id,
      campaignId: email.campaignId || undefined,
      kind: marketing ? 'marketing' : 'transactional',
      listUnsubscribeUrl: marketing ? unsubscribeOneClickUrl(email.to, email.trackingToken) : undefined,
    });
    await prisma.scheduledEmail.update({
      where: { id: email.id },
      data: { status: 'SENT', sentAt: new Date(), error: null },
    });
  } catch (err: any) {
    await prisma.scheduledEmail.update({
      where: { id: email.id },
      data: {
        status: attempts >= MAX_ATTEMPTS ? 'FAILED' : 'PENDING',
        error: String(err?.message || err).slice(0, 500),
        // Back off before the retry so the loop below doesn't hammer a failing
        // SMTP server within the same tick.
        ...(attempts < MAX_ATTEMPTS ? { sendAt: new Date(Date.now() + attempts * 2 * 60_000) } : {}),
      },
    });
  }
  return true;
}

/** Addresses in this batch that must be skipped, given each row's kind. */
async function blockedFor(rows: Row[]): Promise<Set<string>> {
  const marketing = rows.filter((r) => r.kind === 'marketing' || r.campaignId).map((r) => r.to);
  const automated = rows.filter((r) => r.kind !== 'marketing' && !r.campaignId && r.automationId).map((r) => r.to);
  const out = new Set<string>();
  if (marketing.length) (await suppressedSet(marketing, 'marketing')).forEach((e) => out.add(e));
  if (automated.length) (await suppressedSet(automated, 'transactional')).forEach((e) => out.add(e));
  return out;
}

async function processBatch(): Promise<{ fetched: number; processed: number }> {
  const due = await prisma.scheduledEmail.findMany({
    where: { status: 'PENDING', sendAt: { lte: new Date() } },
    orderBy: { sendAt: 'asc' },
    take: BATCH,
  });
  if (due.length === 0) return { fetched: 0, processed: 0 };
  let blocked = new Set<string>();
  try { blocked = await blockedFor(due); } catch (e: any) { console.error('[emailScheduler] suppression check failed:', e.message); }

  let processed = 0;
  let cursor = 0;
  const worker = async () => {
    while (cursor < due.length) {
      const email = due[cursor++];
      try {
        if (await deliver(email, blocked)) processed++;
      } catch (e: any) {
        console.error('[emailScheduler] deliver failed', email.id, e.message);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, due.length) }, worker));
  return { fetched: due.length, processed };
}

export async function processDue(): Promise<number> {
  if (globalForScheduler.__emailSchedulerBusy) return 0;
  globalForScheduler.__emailSchedulerBusy = true;
  const started = Date.now();
  let total = 0;
  try {
    while (Date.now() - started < TICK_BUDGET_MS) {
      const { fetched, processed } = await processBatch();
      total += processed;
      // Nothing due, or everything left in the batch was claimed elsewhere / is
      // waiting for a retry with no progress — stop until the next tick.
      if (fetched < BATCH || processed === 0) break;
    }
  } finally {
    globalForScheduler.__emailSchedulerBusy = false;
  }
  return total;
}

export function startEmailScheduler(): void {
  if (globalForScheduler.__emailSchedulerTimer) return;
  const timer = setInterval(() => {
    // Heartbeat for the /admin/system health check.
    (globalThis as any).__emailSchedulerLastTick = Date.now();
    // Both run as a system actor: their changes and a summary land in the audit log.
    runAsSystem('email-scheduler', processDue, {
      module: 'emails',
      describe: (n) => (n > 0 ? `Email scheduler processed ${n} queued email${n === 1 ? '' : 's'}` : null),
    }).catch((e) => console.error('[emailScheduler]', e.message));
    // Business sweeps (overdue invoices, recurring billing, reminders, timed automations).
    runAsSystem('sweeps', () => runSweeps(), {
      describe: (r) => {
        const failed = Object.entries(r || {}).filter(([, v]) => String(v).startsWith('error'));
        return failed.length ? `Scheduled sweeps finished with errors: ${failed.map(([k, v]) => `${k} (${v})`).join('; ').slice(0, 250)}` : null;
      },
    })
      .catch((e) => console.error('[sweeps]', e.message));
  }, POLL_MS);
  if (timer.unref) timer.unref();
  globalForScheduler.__emailSchedulerTimer = timer;
  console.log(`[emailScheduler] started — polling every ${POLL_MS}ms (batch ${BATCH}, concurrency ${CONCURRENCY})`);
  // Kick once shortly after boot to flush anything already due.
  setTimeout(() => processDue().catch(() => {}), 5000);
}
