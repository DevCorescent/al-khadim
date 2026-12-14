/**
 * HR records housekeeping, run every ~5 minutes from the scheduler sweeps.
 * Cheap, idempotent passes only:
 *  1. Renewal chains: when a renewal is VALID, the document it replaces becomes SUPERSEDED.
 *  2. Ended contracts: log once per employee+contractEnd ("Contract ended on …") — status is left alone.
 *  3. Ended probation: log once per employee+probationEnd.
 *  4. Assignments past their end date are deactivated (and logged).
 */
import { prisma } from '@/lib/prisma';
import { logEmployee } from './employeeLog';
import { fmtDay } from './employees';

const SYSTEM = { type: 'SYSTEM' as const, name: 'System' };
let running = false;

async function supersedeRenewed() {
  const renewals = await prisma.document.findMany({
    where: { replacesId: { not: null }, status: 'VALID' },
    select: { id: true, replacesId: true },
    take: 2000,
  });
  if (!renewals.length) return;
  const stale = await prisma.document.findMany({
    where: { id: { in: renewals.map((r) => r.replacesId!) }, status: { not: 'SUPERSEDED' } },
    select: { id: true, employeeId: true, title: true, type: true },
  });
  for (const d of stale) {
    await prisma.document.update({ where: { id: d.id }, data: { status: 'SUPERSEDED' } });
    if (d.employeeId) {
      await logEmployee({
        employeeId: d.employeeId, category: 'DOCUMENT', action: 'superseded',
        title: `${d.title || d.type} superseded by a verified renewal`, ref: { type: 'Document', id: d.id }, actor: SYSTEM,
      });
    }
  }
}

/** Logs a milestone once: de-duplicated on (employee, action, refId). */
async function logOnce(employeeId: string, action: string, refId: string, title: string, category: 'CONTRACT' | 'ASSIGNMENT' = 'CONTRACT') {
  const seen = await prisma.employeeLog.findFirst({ where: { employeeId, action, refId }, select: { id: true } });
  if (seen) return;
  await logEmployee({ employeeId, category, action, title, ref: { type: 'Milestone', id: refId }, actor: SYSTEM });
}

async function endedContracts(now: Date) {
  const since = new Date(now.getTime() - 60 * 86_400_000); // only recent ends, to stay cheap
  const emps = await prisma.employee.findMany({
    where: { status: { in: ['ACTIVE', 'ON_LEAVE', 'INACTIVE'] }, contractEnd: { lt: now, gte: since } },
    select: { id: true, contractEnd: true },
    take: 2000,
  });
  for (const e of emps) {
    const key = `contract_end:${e.contractEnd!.toISOString().slice(0, 10)}`;
    await logOnce(e.id, 'contract_ended', key, `Contract ended on ${fmtDay(e.contractEnd)} — renew or offboard`);
  }
  const prob = await prisma.employee.findMany({
    where: { status: { in: ['ACTIVE', 'ON_LEAVE'] }, probationEnd: { lt: now, gte: since } },
    select: { id: true, probationEnd: true },
    take: 2000,
  });
  for (const e of prob) {
    const key = `probation_end:${e.probationEnd!.toISOString().slice(0, 10)}`;
    await logOnce(e.id, 'probation_completed', key, `Probation period completed on ${fmtDay(e.probationEnd)}`);
  }
}

async function expiredAssignments(now: Date) {
  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const rows = await prisma.outsourcing.findMany({
    where: { isActive: true, endDate: { lt: startOfToday } },
    select: { id: true, employeeId: true, clientName: true, endDate: true },
    take: 1000,
  });
  for (const a of rows) {
    await prisma.outsourcing.update({ where: { id: a.id }, data: { isActive: false } });
    await logEmployee({
      employeeId: a.employeeId, category: 'ASSIGNMENT', action: 'ended',
      title: `Assignment at ${a.clientName} ended on ${fmtDay(a.endDate)}`, ref: { type: 'Outsourcing', id: a.id }, actor: SYSTEM,
    });
  }
}

export async function hrRecordsSweep(): Promise<void> {
  if (running) return;
  running = true;
  const now = new Date();
  try {
    for (const [name, fn] of [['supersede', supersedeRenewed], ['contracts', () => endedContracts(now)], ['assignments', () => expiredAssignments(now)]] as const) {
      try {
        await fn();
      } catch (e: any) {
        console.error(`[hr-records] ${name}`, e?.message || e);
      }
    }
  } finally {
    running = false;
  }
}
