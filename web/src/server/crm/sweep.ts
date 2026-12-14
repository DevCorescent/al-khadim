/**
 * CRM periodic sweep (every ~5 minutes, see src/server/scheduler/sweeps.ts):
 *  1. task reminders — email the assignee of each open task whose remindAt has passed
 *  2. primary contacts — create one for clients that have none (e.g. portal self-signups)
 *  3. scores — refresh deal scores and client lead scores in rolling batches
 */
import { prisma } from '@/lib/prisma';
import { sendMail } from '../utils/mailer';
import { OPEN_TASK_STATUSES } from './constants';
import { ensurePrimaryContact } from './contacts';
import { refreshClientScoreBatch, refreshDealScoreBatch } from './scoring';
import { reminderEmail, TASK_INCLUDE } from './tasks';

async function sendTaskReminders() {
  const due = await prisma.followUp.findMany({
    where: { remindAt: { lte: new Date() }, reminderSentAt: null, status: { in: OPEN_TASK_STATUSES } },
    include: TASK_INCLUDE,
    orderBy: { remindAt: 'asc' },
    take: 50,
  });
  for (const task of due) {
    // Claim first so two overlapping sweeps can't both send.
    const claimed = await prisma.followUp.updateMany({ where: { id: task.id, reminderSentAt: null }, data: { reminderSentAt: new Date() } });
    if (!claimed.count) continue;
    if (!task.user?.email) continue;
    try {
      const { subject, html } = reminderEmail(task);
      await sendMail({ module: 'system', to: task.user.email, subject, html, recipientName: task.user.name });
    } catch (e: any) {
      console.error('[crm] task reminder failed', task.id, e?.message || e);
      // Leave it claimed: a broken mailbox shouldn't be retried every 5 minutes forever.
    }
  }
  return due.length;
}

async function backfillPrimaryContacts() {
  const clients = await prisma.client.findMany({
    where: { contacts: { none: {} } },
    select: { id: true, contactPerson: true, email: true, phone: true, altPhone: true },
    take: 50,
  });
  for (const c of clients) await ensurePrimaryContact(c);
  return clients.length;
}

export async function crmSweep(): Promise<void> {
  const steps: [string, () => Promise<unknown>][] = [
    ['reminders', sendTaskReminders],
    ['contacts', backfillPrimaryContacts],
    ['deal-scores', () => refreshDealScoreBatch()],
    ['client-scores', () => refreshClientScoreBatch()],
  ];
  for (const [name, fn] of steps) {
    try { await fn(); } catch (e: any) { console.error(`[crm sweep:${name}]`, e?.message || e); }
  }
}
