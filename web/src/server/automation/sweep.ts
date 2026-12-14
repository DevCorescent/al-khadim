/**
 * Timed automation triggers, run every ~5 minutes from the scheduler sweeps.
 *
 *  - INVOICE_DUE_SOON    unpaid invoices due within `daysBefore` (default 3) days
 *  - INVOICE_OVERDUE     unpaid invoices past due; repeats every `repeatEveryDays`
 *                        up to `maxReminders`
 *  - INTERVIEW_REMINDER  SCHEDULED interviews starting within `hoursBefore` (24) hours
 *  - DOCUMENT_EXPIRING   employee passport / visa / Emirates ID / labour card /
 *                        insurance / medical / driving licence and uploaded
 *                        documents expiring at each threshold of `daysBefore`
 *  - CONTRACT_EXPIRING   contractEnd at each threshold of `daysBefore` (60/30/14)
 *  - PROBATION_ENDING    probationEnd at each threshold of `daysBefore` (14/7)
 *
 * Every fire carries a dedupe key (due date, reminder number, threshold …) and
 * is always de-duplicated through EmailAutomationRun, so repeated sweeps never
 * send the same reminder twice — but a changed due date / interview time / new
 * expiry date produces a fresh reminder.
 */
import { prisma } from '@/lib/prisma';
import { fireRule, conditionsOf, type RuleWithTemplate } from './engine';
import { enrichSubject, fmtDate, interviewVars, invoiceVars } from './enrich';
import { publicBase } from './links';

const DAY = 86_400_000;
const UNPAID_DUE = ['SENT', 'PARTIALLY_PAID'];
const UNPAID_OVERDUE = ['SENT', 'PARTIALLY_PAID', 'OVERDUE'];
const MAX_PER_RULE = 500;

const num = (v: any, d: number, lo = 0, hi = 3650) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const balanceOf = (inv: { totalAmount: number; amountPaid: number; amountCredited: number }) =>
  (inv.totalAmount || 0) - (inv.amountPaid || 0) - (inv.amountCredited || 0);

async function rulesFor(trigger: string): Promise<RuleWithTemplate[]> {
  return prisma.emailAutomation.findMany({ where: { trigger, isActive: true }, include: { template: true } });
}

async function invoiceDueSoon(rule: RuleWithTemplate, now: Date) {
  const days = num(conditionsOf(rule).daysBefore, 3, 0, 90);
  const invoices = await prisma.invoice.findMany({
    where: {
      docType: 'INVOICE', status: { in: UNPAID_DUE },
      dueDate: { gt: now, lte: new Date(now.getTime() + days * DAY + DAY / 2) },
    },
    include: { client: true },
    take: MAX_PER_RULE,
  });
  for (const inv of invoices) {
    if (balanceOf(inv) <= 0.009 || !inv.dueDate) continue;
    const subject = { type: 'INVOICE' as const, id: inv.id };
    await fireRule(rule, subject, {
      ...invoiceVars(inv),
      daysUntilDue: Math.max(0, Math.ceil((inv.dueDate.getTime() - now.getTime()) / DAY)),
    }, { dedupeKey: `due:${isoDay(inv.dueDate)}`, alwaysDedupe: true, enriched: await enrichSubject(subject) });
  }
}

async function invoiceOverdue(rule: RuleWithTemplate, now: Date) {
  const c = conditionsOf(rule);
  const every = num(c.repeatEveryDays, 7, 0, 365);
  const max = num(c.maxReminders, 3, 1, 50);
  const invoices = await prisma.invoice.findMany({
    where: { docType: 'INVOICE', status: { in: UNPAID_OVERDUE }, dueDate: { lt: now } },
    include: { client: true },
    take: 2000,
  });
  let fired = 0;
  for (const inv of invoices) {
    if (fired >= MAX_PER_RULE) break;
    if (balanceOf(inv) <= 0.009 || !inv.dueDate) continue;
    const daysOverdue = Math.floor((now.getTime() - inv.dueDate.getTime()) / DAY);
    const reminder = every > 0 ? Math.floor(daysOverdue / every) + 1 : 1;
    if (reminder > max) continue;
    const subject = { type: 'INVOICE' as const, id: inv.id };
    const res = await fireRule(rule, subject, {
      ...invoiceVars(inv),
      daysOverdue: Math.max(1, daysOverdue),
      reminderNumber: reminder,
    }, { dedupeKey: `overdue:${isoDay(inv.dueDate)}:${reminder}`, alwaysDedupe: true, enriched: await enrichSubject(subject) });
    if (res.queued) fired++;
  }
}

async function interviewReminder(rule: RuleWithTemplate, now: Date) {
  const hours = num(conditionsOf(rule).hoursBefore, 24, 1, 336);
  const interviews = await prisma.interview.findMany({
    where: { status: 'SCHEDULED', scheduledAt: { gt: now, lte: new Date(now.getTime() + hours * 3_600_000) } },
    include: { candidate: true, job: { include: { client: true } } },
    take: MAX_PER_RULE,
  });
  for (const iv of interviews) {
    if (!iv.candidate?.email) continue;
    await fireRule(rule, {
      type: 'INTERVIEW', id: iv.id,
      email: iv.candidate.email, name: `${iv.candidate.firstName} ${iv.candidate.lastName}`.trim(),
    }, { firstName: iv.candidate.firstName, ...interviewVars(iv) }, {
      dedupeKey: `remind:${iv.scheduledAt.toISOString()}`, alwaysDedupe: true,
      enriched: { vars: { adminUrl: `${publicBase()}/admin/interviews` } },
    });
  }
}

interface Expiring { key: string; label: string; expiry: Date }

type EmployeeExpiryCol = 'passportExpiry' | 'visaExpiry' | 'emiratesExpiry' | 'labourCardExpiry' | 'insuranceExpiry' | 'medicalExpiry' | 'drivingLicenseExpiry';
/** Everything DOCUMENT_EXPIRING can watch (used when a rule doesn't pick a list). */
const ALL_EXPIRY_WATCH = ['passport', 'visa', 'emiratesId', 'labourCard', 'insurance', 'medical', 'drivingLicense', 'documents'];

async function documentExpiring(rule: RuleWithTemplate, now: Date) {
  const c = conditionsOf(rule);
  const thresholds: number[] = (Array.isArray(c.daysBefore) && c.daysBefore.length ? c.daysBefore : [30, 14, 7])
    .map((d: any) => num(d, 0, 0, 365)).filter((d: number) => d > 0).sort((a: number, b: number) => a - b);
  if (!thresholds.length) return;
  const watch: string[] = Array.isArray(c.documents) && c.documents.length ? c.documents : ALL_EXPIRY_WATCH;
  const horizon = new Date(now.getTime() + thresholds[thresholds.length - 1] * DAY);
  const window = { gt: now, lte: horizon };

  const byEmployee = new Map<string, { emp: any; items: Expiring[] }>();
  const add = (emp: any, item: Expiring) => {
    const entry = byEmployee.get(emp.id) || { emp, items: [] };
    entry.items.push(item);
    byEmployee.set(emp.id, entry);
  };

  const fields: { key: string; col: EmployeeExpiryCol; label: string }[] = [
    { key: 'passport', col: 'passportExpiry', label: 'Passport' },
    { key: 'visa', col: 'visaExpiry', label: 'Visa' },
    { key: 'emiratesId', col: 'emiratesExpiry', label: 'Emirates ID' },
    { key: 'labourCard', col: 'labourCardExpiry', label: 'Labour card' },
    { key: 'insurance', col: 'insuranceExpiry', label: 'Health insurance' },
    { key: 'medical', col: 'medicalExpiry', label: 'Medical fitness' },
    { key: 'drivingLicense', col: 'drivingLicenseExpiry', label: 'Driving licence' },
  ];
  const wanted = fields.filter((f) => watch.includes(f.key));
  if (wanted.length) {
    const employees = await prisma.employee.findMany({
      where: { status: { in: ['ACTIVE', 'ON_LEAVE'] }, OR: wanted.map((f) => ({ [f.col]: window })) },
      take: 2000,
    });
    for (const emp of employees) {
      for (const f of wanted) {
        const exp = (emp as any)[f.col] as Date | null;
        if (exp && exp > now && exp <= horizon) add(emp, { key: f.key, label: f.label, expiry: exp });
      }
    }
  }
  if (watch.includes('documents')) {
    const docs = await prisma.document.findMany({
      where: {
        employeeId: { not: null }, expiryDate: window, status: { notIn: ['SUPERSEDED', 'REJECTED'] },
        employee: { is: { status: { in: ['ACTIVE', 'ON_LEAVE'] } } },
      },
      include: { employee: true },
      take: 2000,
    });
    for (const d of docs) if (d.employee && d.expiryDate) add(d.employee, { key: `doc:${d.id}`, label: d.title || d.type, expiry: d.expiryDate });
  }

  let fired = 0;
  for (const { emp, items } of byEmployee.values()) {
    for (const item of items) {
      if (fired >= MAX_PER_RULE) return;
      const daysLeft = Math.ceil((item.expiry.getTime() - now.getTime()) / DAY);
      const threshold = thresholds.find((t) => daysLeft <= t);
      if (threshold === undefined) continue;
      const name = `${emp.firstName} ${emp.lastName}`.trim();
      const res = await fireRule(rule, { type: 'EMPLOYEE', id: emp.id, email: emp.email, name }, {
        firstName: emp.firstName,
        employeeName: name,
        employeeId: emp.employeeId,
        employeeCode: emp.employeeId,
        designation: emp.designation,
        documentName: item.label,
        documentType: item.label,
        expiryDate: fmtDate(item.expiry),
        daysLeft,
      }, {
        dedupeKey: `${item.key}:${isoDay(item.expiry)}:${threshold}`, alwaysDedupe: true,
        enriched: { vars: { adminUrl: `${publicBase()}/admin/employees/${emp.id}` } },
      });
      if (res.queued) fired++;
    }
  }
}

/**
 * CONTRACT_EXPIRING / PROBATION_ENDING: an employee date column reaching each
 * threshold of `daysBefore`. Dedupe key = date + threshold, so a changed date
 * (contract renewed, probation extended) produces fresh reminders.
 */
async function employeeDateMilestone(
  rule: RuleWithTemplate, now: Date,
  col: 'contractEnd' | 'probationEnd', defaults: number[], prefix: string,
) {
  const c = conditionsOf(rule);
  const thresholds: number[] = (Array.isArray(c.daysBefore) && c.daysBefore.length ? c.daysBefore : defaults)
    .map((d: any) => num(d, 0, 0, 365)).filter((d: number) => d > 0).sort((a: number, b: number) => a - b);
  if (!thresholds.length) return;
  const horizon = new Date(now.getTime() + thresholds[thresholds.length - 1] * DAY);
  const employees = await prisma.employee.findMany({
    where: { status: { in: ['ACTIVE', 'ON_LEAVE'] }, [col]: { gt: now, lte: horizon } },
    include: { outsourcings: { where: { isActive: true }, orderBy: { startDate: 'desc' }, take: 1, include: { client: { select: { companyName: true } } } } },
    take: 2000,
  });
  let fired = 0;
  for (const emp of employees) {
    if (fired >= MAX_PER_RULE) return;
    const date = (emp as any)[col] as Date | null;
    if (!date) continue;
    const daysLeft = Math.ceil((date.getTime() - now.getTime()) / DAY);
    const threshold = thresholds.find((t) => daysLeft <= t);
    if (threshold === undefined) continue;
    const name = `${emp.firstName} ${emp.lastName}`.trim();
    const a = emp.outsourcings[0];
    const res = await fireRule(rule, { type: 'EMPLOYEE', id: emp.id, email: emp.email, name }, {
      firstName: emp.firstName,
      employeeName: name,
      employeeId: emp.employeeId,
      employeeCode: emp.employeeId,
      designation: emp.designation,
      department: emp.department || '',
      clientName: a ? (a.client?.companyName || a.clientName) : '',
      contractType: emp.contractType || '',
      contractEnd: fmtDate(emp.contractEnd),
      probationEnd: fmtDate(emp.probationEnd),
      joiningDate: fmtDate(emp.joiningDate),
      daysLeft,
    }, {
      dedupeKey: `${prefix}:${isoDay(date)}:${threshold}`, alwaysDedupe: true,
      enriched: { vars: { adminUrl: `${publicBase()}/admin/employees/${emp.id}` } },
    });
    if (res.queued) fired++;
  }
}

const contractExpiring = (rule: RuleWithTemplate, now: Date) => employeeDateMilestone(rule, now, 'contractEnd', [60, 30, 14], 'contract');
const probationEnding = (rule: RuleWithTemplate, now: Date) => employeeDateMilestone(rule, now, 'probationEnd', [14, 7], 'probation');

const TIMED: Record<string, (rule: RuleWithTemplate, now: Date) => Promise<void>> = {
  INVOICE_DUE_SOON: invoiceDueSoon,
  INVOICE_OVERDUE: invoiceOverdue,
  INTERVIEW_REMINDER: interviewReminder,
  DOCUMENT_EXPIRING: documentExpiring,
  CONTRACT_EXPIRING: contractExpiring,
  PROBATION_ENDING: probationEnding,
};

export async function automationSweep(): Promise<void> {
  const now = new Date();
  for (const [trigger, run] of Object.entries(TIMED)) {
    const rules = await rulesFor(trigger);
    for (const rule of rules) {
      try {
        await run(rule, now);
      } catch (e: any) {
        console.error(`[automation:sweep] ${trigger} ${rule.id}`, e?.message || e);
      }
    }
  }
}
