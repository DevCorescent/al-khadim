/**
 * Timesheets & daily work logs, client approval and billing.
 *
 * Flow: DRAFT → (submit) SUBMITTED → (client approves on the portal) CLIENT_APPROVED → (staff approve) APPROVED → INVOICED
 *       Staff may approve directly from DRAFT / SUBMITTED. SUBMITTED / CLIENT_APPROVED / APPROVED (not invoiced,
 *       not in payroll) can be rejected with a reason → REJECTED, which is editable and can be resubmitted.
 *       APPROVED and INVOICED timesheets are locked (staff can reopen APPROVED ones that are not invoiced/paid).
 *
 * Entry semantics: TimesheetEntry.hours = regular hours, overtimeHours = overtime; one entry per day.
 * daysWorked counts a day as 1 when total ≥ half of the assignment's hoursPerDay, else 0.5.
 *
 * Service API (admin + Employee Self-Service portal + client portal):
 *   generateTimesheets({ employeeIds?, clientId?, all?, periodStart, periodEnd, refresh? }, actor)
 *   listTimesheets(filters) / getTimesheet(id, { employeeId?, clientId? })
 *   updateTimesheet(id, { entries?, notes? }, actor, { employeeId? })
 *   upsertWorkLog(employeeId, date, { hours, overtimeHours?, task?, description?, location? }, actor?)
 *   submitTimesheet(employeeId | null, timesheetId, actor)
 *   approveTimesheet(id, actor) / rejectTimesheet(id, reason, actor) / reopenTimesheet(id, actor) / deleteTimesheet(id, actor)
 *   clientDecision(id, clientUser, 'APPROVE' | 'REJECT', comment?)
 *   listForClient(clientId, filters)
 *   timesheetCsv(ts) / timesheetHtml(ts)
 *   createInvoiceFromTimesheets({ timesheetIds, status?, issueDate?, taxRate? }, user)
 */
import { prisma } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma/client';
import { HttpError } from '../http';
import { escapeHtml } from '../validate';
import { logEmployee, staffActor, type LogActor } from './employeeLog';
import { emitAutomation } from '../automation/events';
import { nextNumber, withUniqueRetry } from '../accounting/invoiceNumber';
import { postInvoice } from '../accounting/posting';
import { emitInvoiceIssued } from '../accounting/receivables';
import { ensureChartOfAccounts } from '../accounting/chart';
import { getDefaultShift, isWorkDay } from './shifts';
import { holidaySet } from './holidays';
import {
  addDays, dayDate, daysBetween, fmtDay, fullName, keyOfStored, localHM, monthRange, parseDayKey, round2, toCsv, todayKey, weekdayOf,
} from './timeUtil';

type Db = typeof prisma | Prisma.TransactionClient;
const TX = { maxWait: 10_000, timeout: 120_000 };

export const TIMESHEET_STATUSES = ['DRAFT', 'SUBMITTED', 'CLIENT_APPROVED', 'APPROVED', 'REJECTED', 'INVOICED'] as const;
const EDITABLE = ['DRAFT', 'REJECTED'];
const STAFF_EDITABLE = ['DRAFT', 'REJECTED', 'SUBMITTED'];
export const BILLABLE = ['APPROVED', 'CLIENT_APPROVED'];
const CLIENT_VISIBLE = ['SUBMITTED', 'CLIENT_APPROVED', 'APPROVED', 'INVOICED', 'REJECTED'];

const listInclude = {
  employee: { select: { id: true, employeeId: true, firstName: true, lastName: true, designation: true, department: true, email: true, hourlyRate: true } },
  client: { select: { id: true, companyName: true } },
  assignment: { select: { id: true, clientName: true, designation: true, billingRate: true, billingType: true, overtimeRate: true, siteLocation: true, hoursPerDay: true, currency: true, supervisorName: true } },
} satisfies Prisma.TimesheetInclude;

export const periodLabel = (s: Date | string, e: Date | string) => `${fmtDay(typeof s === 'string' ? s : keyOfStored(s))} – ${fmtDay(typeof e === 'string' ? e : keyOfStored(e))}`;

/* ─── Totals ─────────────────────────────────────────────────── */

function dayFraction(total: number, hoursPerDay: number) {
  if (total <= 0) return 0;
  return total >= (hoursPerDay || 8) / 2 ? 1 : 0.5;
}

export async function recalcTimesheet(id: string, db: Db = prisma) {
  const ts = await db.timesheet.findUnique({ where: { id }, include: { entries: true, assignment: { select: { hoursPerDay: true } } } });
  if (!ts) throw new HttpError(404, 'Timesheet not found');
  const hpd = ts.assignment?.hoursPerDay || 8;
  const regularHours = round2(ts.entries.reduce((s, e) => s + (e.hours || 0), 0));
  const overtimeHours = round2(ts.entries.reduce((s, e) => s + (e.overtimeHours || 0), 0));
  const daysWorked = ts.entries.reduce((s, e) => s + dayFraction((e.hours || 0) + (e.overtimeHours || 0), hpd), 0);
  return db.timesheet.update({ where: { id }, data: { regularHours, overtimeHours, totalHours: round2(regularHours + overtimeHours), daysWorked } });
}

/* ─── Generate ───────────────────────────────────────────────── */

function assignmentFor(
  list: { id: string; clientId: string | null; clientName: string; siteLocation: string | null; startDate: Date; endDate: Date | null; isActive: boolean }[],
  fromKey: string, toKey: string, clientId?: string,
) {
  return list.find((o) => (!clientId || o.clientId === clientId)
    && keyOfStored(o.startDate) <= toKey && (!o.endDate || keyOfStored(o.endDate) >= fromKey)
    && (o.isActive || !!o.endDate)) || null;
}

/** Entries from attendance for the days of the period inside the assignment window. */
async function entriesFromAttendance(employeeId: string, fromKey: string, toKey: string, location: string | null, db: Db) {
  const rows = await db.attendance.findMany({ where: { employeeId, date: { gte: dayDate(fromKey), lte: dayDate(toKey) } }, orderBy: { date: 'asc' } });
  return rows
    .filter((a) => (a.hoursWorked || 0) > 0 && !['ABSENT', 'ON_LEAVE', 'HOLIDAY', 'WEEKEND'].includes(a.status))
    .map((a) => ({
      date: a.date,
      hours: round2(Math.max(0, (a.hoursWorked || 0) - (a.overtime || 0))),
      overtimeHours: round2(a.overtime || 0),
      location,
    }));
}

export interface GenerateInput { employeeIds?: string[]; clientId?: string; all?: boolean; periodStart: unknown; periodEnd: unknown; refresh?: boolean }

export async function generateTimesheets(input: GenerateInput, actor?: LogActor | null) {
  const fromKey = parseDayKey(input.periodStart, 'periodStart');
  const toKey = parseDayKey(input.periodEnd, 'periodEnd');
  if (toKey < fromKey) throw new HttpError(400, 'periodEnd must not be before periodStart');
  if (daysBetween(fromKey, toKey, 100).length > 62) throw new HttpError(400, 'A timesheet period can be at most 62 days');
  const from = dayDate(fromKey);
  const to = dayDate(toKey);

  const where: Prisma.EmployeeWhereInput = {};
  if (input.employeeIds?.length) where.id = { in: input.employeeIds };
  else if (input.clientId) {
    where.OR = [
      { outsourcings: { some: { clientId: input.clientId, startDate: { lte: to }, OR: [{ endDate: null }, { endDate: { gte: from } }] } } },
      { clientId: input.clientId, status: { in: ['ACTIVE', 'ON_LEAVE'] } },
    ];
  } else if (input.all) where.status = { in: ['ACTIVE', 'ON_LEAVE'] };
  else throw new HttpError(400, 'Choose employees or a client');

  const employees = await prisma.employee.findMany({
    where, include: { outsourcings: { orderBy: { startDate: 'desc' } } }, orderBy: { firstName: 'asc' },
  });
  const created: string[] = [];
  const refreshed: string[] = [];
  const skipped: { employeeId: string; name: string; reason: string }[] = [];

  for (const emp of employees) {
    const asg = assignmentFor(emp.outsourcings, fromKey, toKey, input.clientId);
    const clientId = asg?.clientId ?? (input.clientId || emp.clientId || null);
    // Only days inside the assignment window.
    const aFrom = asg && keyOfStored(asg.startDate) > fromKey ? keyOfStored(asg.startDate) : fromKey;
    const aTo = asg?.endDate && keyOfStored(asg.endDate) < toKey ? keyOfStored(asg.endDate) : toKey;
    const existing = await prisma.timesheet.findFirst({
      where: { employeeId: emp.id, periodStart: { lte: to }, periodEnd: { gte: from } },
    });
    if (existing) {
      const same = keyOfStored(existing.periodStart) === fromKey && keyOfStored(existing.periodEnd) === toKey;
      if (!same) { skipped.push({ employeeId: emp.id, name: fullName(emp), reason: `Overlaps timesheet ${periodLabel(existing.periodStart, existing.periodEnd)}` }); continue; }
      if (!input.refresh || !EDITABLE.includes(existing.status)) {
        skipped.push({ employeeId: emp.id, name: fullName(emp), reason: input.refresh ? `Already ${existing.status.toLowerCase()}` : 'Already exists' });
        continue;
      }
      const fresh = await entriesFromAttendance(emp.id, aFrom, aTo, asg?.siteLocation ?? null, prisma);
      await prisma.$transaction(async (tx) => {
        const current = await tx.timesheetEntry.findMany({ where: { timesheetId: existing.id } });
        const byDay = new Map(current.map((e) => [keyOfStored(e.date), e]));
        for (const f of fresh) {
          const cur = byDay.get(keyOfStored(f.date));
          if (cur) await tx.timesheetEntry.update({ where: { id: cur.id }, data: { hours: f.hours, overtimeHours: f.overtimeHours } });
          else await tx.timesheetEntry.create({ data: { timesheetId: existing.id, ...f } });
        }
        await recalcTimesheet(existing.id, tx);
      }, TX);
      refreshed.push(existing.id);
      await logEmployee({ employeeId: emp.id, category: 'TIMESHEET', action: 'refreshed', title: `Timesheet ${periodLabel(fromKey, toKey)} refreshed from attendance`, ref: { type: 'TIMESHEET', id: existing.id }, actor });
      continue;
    }
    if (input.clientId && !asg && emp.clientId !== input.clientId) { skipped.push({ employeeId: emp.id, name: fullName(emp), reason: 'No assignment with this client in the period' }); continue; }
    const entries = aFrom <= aTo ? await entriesFromAttendance(emp.id, aFrom, aTo, asg?.siteLocation ?? null, prisma) : [];
    try {
      const ts = await prisma.$transaction(async (tx) => {
        const t = await tx.timesheet.create({
          data: {
            employeeId: emp.id, assignmentId: asg?.id ?? null, clientId,
            periodStart: from, periodEnd: to, status: 'DRAFT',
            entries: { create: entries },
          },
        });
        return recalcTimesheet(t.id, tx);
      }, TX);
      created.push(ts.id);
      await logEmployee({
        employeeId: emp.id, category: 'TIMESHEET', action: 'created',
        title: `Timesheet created for ${periodLabel(fromKey, toKey)} (${ts.totalHours}h from attendance)`,
        ref: { type: 'TIMESHEET', id: ts.id }, actor,
      });
    } catch (e: any) {
      if (e?.code === 'P2002') skipped.push({ employeeId: emp.id, name: fullName(emp), reason: 'Already exists' });
      else throw e;
    }
  }
  return { created: created.length, refreshed: refreshed.length, skipped, ids: [...created, ...refreshed] };
}

/* ─── Read ───────────────────────────────────────────────────── */

export interface TimesheetFilters { status?: string; clientId?: string; employeeId?: string; from?: string; to?: string; search?: string; period?: string }

function filterWhere(f: TimesheetFilters): Prisma.TimesheetWhereInput {
  const where: Prisma.TimesheetWhereInput = {};
  if (f.status) {
    const list = String(f.status).split(',').filter(Boolean);
    if (list.some((s) => !(TIMESHEET_STATUSES as readonly string[]).includes(s))) throw new HttpError(400, 'Invalid status');
    where.status = list.length === 1 ? list[0] : { in: list };
  }
  if (f.clientId) where.clientId = f.clientId;
  if (f.employeeId) where.employeeId = f.employeeId;
  if (f.from) where.periodEnd = { gte: dayDate(parseDayKey(f.from, 'from')) };
  if (f.to) where.periodStart = { lte: dayDate(parseDayKey(f.to, 'to')) };
  if (f.search) where.employee = {
    OR: [
      { firstName: { contains: f.search, mode: 'insensitive' } },
      { lastName: { contains: f.search, mode: 'insensitive' } },
      { employeeId: { contains: f.search, mode: 'insensitive' } },
    ],
  };
  return where;
}

const shape = <T extends { periodStart: Date; periodEnd: Date; employee?: any; client?: any; assignment?: any }>(t: T) => ({
  ...t,
  periodStartDay: keyOfStored(t.periodStart),
  periodEndDay: keyOfStored(t.periodEnd),
  period: periodLabel(t.periodStart, t.periodEnd),
  employeeName: t.employee ? fullName(t.employee) : null,
  clientName: t.client?.companyName || t.assignment?.clientName || null,
});

export async function listTimesheets(f: TimesheetFilters = {}) {
  const where = filterWhere(f);
  const rows = await prisma.timesheet.findMany({ where, include: listInclude, orderBy: [{ periodStart: 'desc' }, { createdAt: 'desc' }], take: 2000 });
  const counts = await prisma.timesheet.groupBy({ by: ['status'], where: { ...where, status: undefined }, _count: true, _sum: { totalHours: true } });
  return {
    data: rows.map(shape),
    counts: Object.fromEntries(counts.map((c) => [c.status, { count: c._count, hours: round2(c._sum.totalHours || 0) }])),
  };
}

export async function getTimesheet(id: string, scope: { employeeId?: string; clientId?: string } = {}) {
  const ts = await prisma.timesheet.findUnique({ where: { id }, include: { ...listInclude, entries: { orderBy: { date: 'asc' } } } });
  if (!ts) throw new HttpError(404, 'Timesheet not found');
  if (scope.employeeId && ts.employeeId !== scope.employeeId) throw new HttpError(404, 'Timesheet not found');
  if (scope.clientId && (ts.clientId !== scope.clientId || !CLIENT_VISIBLE.includes(ts.status) || (ts.status === 'REJECTED' && !ts.submittedAt))) throw new HttpError(404, 'Timesheet not found');
  const fromKey = keyOfStored(ts.periodStart);
  const toKey = keyOfStored(ts.periodEnd);
  const [attendance, emp, holidays, defShift] = await Promise.all([
    prisma.attendance.findMany({ where: { employeeId: ts.employeeId, date: { gte: ts.periodStart, lte: ts.periodEnd } } }),
    prisma.employee.findUnique({ where: { id: ts.employeeId }, include: { shift: true } }),
    holidaySet(fromKey, toKey),
    getDefaultShift(),
  ]);
  const shift = emp?.shift ?? defShift;
  const att = new Map(attendance.map((a) => [keyOfStored(a.date), a]));
  const entries = new Map(ts.entries.map((e) => [keyOfStored(e.date), e]));
  const days = daysBetween(fromKey, toKey).map((k) => {
    const a = att.get(k);
    const e = entries.get(k);
    return {
      date: k, weekday: weekdayOf(k), workDay: isWorkDay(shift, k) && !holidays.has(k), holiday: holidays.get(k) ?? null,
      attendance: a ? { status: a.status, inTime: localHM(a.checkIn), outTime: localHM(a.checkOut), hoursWorked: a.hoursWorked, overtime: a.overtime } : null,
      entry: e ? { id: e.id, hours: e.hours, overtimeHours: e.overtimeHours, task: e.task, description: e.description, location: e.location } : null,
    };
  });
  const [approver, clientApprover] = await Promise.all([
    ts.approvedById ? prisma.user.findUnique({ where: { id: ts.approvedById }, select: { name: true } }) : null,
    ts.clientApprovedBy ? prisma.clientUser.findUnique({ where: { id: ts.clientApprovedBy }, select: { name: true } }) : null,
  ]);
  const invoice = ts.invoiceId ? await prisma.invoice.findUnique({ where: { id: ts.invoiceId }, select: { id: true, invoiceNo: true, status: true } }) : null;
  return {
    ...shape(ts), days, shift: shift ? { name: shift.name, startTime: shift.startTime, endTime: shift.endTime } : null,
    approvedByName: approver?.name ?? null, clientApprovedByName: clientApprover?.name ?? null, invoice,
    editable: EDITABLE.includes(ts.status), staffEditable: STAFF_EDITABLE.includes(ts.status),
  };
}

/* ─── Edit / work logs ───────────────────────────────────────── */

export interface EntryInput { date: unknown; hours?: unknown; overtimeHours?: unknown; task?: unknown; description?: unknown; location?: unknown }

const hoursVal = (v: unknown, field: string) => {
  if (v === undefined || v === null || v === '') return 0;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 24) throw new HttpError(400, `${field} must be between 0 and 24`);
  return round2(n);
};
const text = (v: unknown, max: number) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));

async function applyEntries(ts: { id: string; periodStart: Date; periodEnd: Date }, entries: EntryInput[], tx: Prisma.TransactionClient) {
  const fromKey = keyOfStored(ts.periodStart);
  const toKey = keyOfStored(ts.periodEnd);
  const current = await tx.timesheetEntry.findMany({ where: { timesheetId: ts.id } });
  const byDay = new Map(current.map((e) => [keyOfStored(e.date), e]));
  for (const [i, raw] of entries.entries()) {
    const key = parseDayKey(raw.date, `entries[${i}].date`);
    if (key < fromKey || key > toKey) throw new HttpError(400, `${fmtDay(key)} is outside the timesheet period`);
    const data = {
      hours: hoursVal(raw.hours, `entries[${i}].hours`),
      overtimeHours: hoursVal(raw.overtimeHours, `entries[${i}].overtimeHours`),
      task: text(raw.task, 200), description: text(raw.description, 2000), location: text(raw.location, 200),
    };
    if (data.hours + data.overtimeHours > 24) throw new HttpError(400, `${fmtDay(key)}: more than 24 hours`);
    const cur = byDay.get(key);
    const empty = !data.hours && !data.overtimeHours && !data.task && !data.description;
    if (cur && empty) await tx.timesheetEntry.delete({ where: { id: cur.id } });
    else if (cur) await tx.timesheetEntry.update({ where: { id: cur.id }, data });
    else if (!empty) await tx.timesheetEntry.create({ data: { timesheetId: ts.id, date: dayDate(key), ...data } });
  }
}

export async function updateTimesheet(id: string, input: { entries?: EntryInput[]; notes?: string | null }, actor?: LogActor | null, scope: { employeeId?: string } = {}) {
  const ts = await prisma.timesheet.findUnique({ where: { id } });
  if (!ts || (scope.employeeId && ts.employeeId !== scope.employeeId)) throw new HttpError(404, 'Timesheet not found');
  const allowed = scope.employeeId ? EDITABLE : STAFF_EDITABLE;
  if (!allowed.includes(ts.status)) throw new HttpError(400, `A ${ts.status.toLowerCase().replace('_', ' ')} timesheet is locked`);
  if (input.entries !== undefined && (!Array.isArray(input.entries) || input.entries.length > 62)) throw new HttpError(400, 'entries must be a list of at most 62 days');
  const saved = await prisma.$transaction(async (tx) => {
    if (input.entries) await applyEntries(ts, input.entries, tx);
    if (input.notes !== undefined) await tx.timesheet.update({ where: { id }, data: { notes: text(input.notes, 2000) } });
    return recalcTimesheet(id, tx);
  }, TX);
  await logEmployee({
    employeeId: ts.employeeId, category: 'TIMESHEET', action: 'updated',
    title: `Timesheet ${periodLabel(ts.periodStart, ts.periodEnd)} updated (${saved.totalHours}h)`,
    changes: ts.totalHours !== saved.totalHours ? [{ field: 'totalHours', label: 'Total hours', from: ts.totalHours, to: saved.totalHours }] : null,
    ref: { type: 'TIMESHEET', id }, actor,
  });
  return saved;
}

/**
 * Daily work log for the portal: writes the day's entry on the employee's
 * timesheet covering that date, creating a monthly DRAFT timesheet if none.
 */
export async function upsertWorkLog(
  employeeId: string, date: unknown,
  input: { hours?: unknown; overtimeHours?: unknown; task?: unknown; description?: unknown; location?: unknown },
  actor?: LogActor | null,
) {
  const key = parseDayKey(date);
  if (key > todayKey()) throw new HttpError(400, 'Cannot log work for a future date');
  let ts = await prisma.timesheet.findFirst({ where: { employeeId, periodStart: { lte: dayDate(key) }, periodEnd: { gte: dayDate(key) } } });
  if (!ts) {
    // A monthly timesheet, shrunk to the gap between any other timesheets of that month.
    let { from, to } = monthRange(Number(key.slice(0, 4)), Number(key.slice(5, 7)));
    const others = await prisma.timesheet.findMany({ where: { employeeId, periodStart: { lte: dayDate(to) }, periodEnd: { gte: dayDate(from) } } });
    for (const o of others) {
      const s = keyOfStored(o.periodStart);
      const e = keyOfStored(o.periodEnd);
      if (e < key && e >= from) from = addDays(e, 1);
      if (s > key && s <= to) to = addDays(s, -1);
    }
    const emp = await prisma.employee.findUnique({ where: { id: employeeId }, include: { outsourcings: { orderBy: { startDate: 'desc' } } } });
    if (!emp) throw new HttpError(404, 'Employee not found');
    const asg = assignmentFor(emp.outsourcings, from, to);
    try {
      ts = await prisma.timesheet.create({ data: { employeeId, assignmentId: asg?.id ?? null, clientId: asg?.clientId ?? emp.clientId ?? null, periodStart: dayDate(from), periodEnd: dayDate(to) } });
    } catch (e: any) {
      if (e?.code !== 'P2002') throw e;
      ts = await prisma.timesheet.findFirst({ where: { employeeId, periodStart: { lte: dayDate(key) }, periodEnd: { gte: dayDate(key) } } });
    }
  }
  if (!ts) throw new HttpError(500, 'Could not open a timesheet');
  if (!EDITABLE.includes(ts.status)) throw new HttpError(400, `The timesheet for ${fmtDay(key)} is ${ts.status.toLowerCase().replace('_', ' ')} and locked`);
  const t = ts;
  await prisma.$transaction(async (tx) => {
    await applyEntries(t, [{ date: key, ...input }], tx);
    await recalcTimesheet(t.id, tx);
  }, TX);
  await logEmployee({
    employeeId, category: 'TIMESHEET', action: 'work_logged',
    title: `Work logged for ${fmtDay(key)}: ${hoursVal(input.hours, 'hours')}h${input.task ? ` — ${String(input.task).slice(0, 80)}` : ''}`,
    ref: { type: 'TIMESHEET', id: t.id }, actor: actor ?? { type: 'EMPLOYEE', id: employeeId },
  });
  return getTimesheet(t.id);
}

/* ─── Status transitions ─────────────────────────────────────── */

async function emitTs(trigger: 'TIMESHEET_SUBMITTED' | 'TIMESHEET_APPROVED', id: string) {
  const ts = await prisma.timesheet.findUnique({ where: { id }, include: listInclude });
  if (!ts) return;
  void emitAutomation(trigger, { type: 'EMPLOYEE', id: ts.employeeId, email: ts.employee.email, name: fullName(ts.employee) }, {
    period: periodLabel(ts.periodStart, ts.periodEnd), totalHours: ts.totalHours, overtimeHours: ts.overtimeHours,
    status: ts.status.toLowerCase().replace('_', ' '), clientName: ts.client?.companyName || ts.assignment?.clientName || '',
    firstName: ts.employee.firstName, employeeName: fullName(ts.employee), reason: ts.rejectReason || '',
  }, { dedupeKey: `${trigger}:${id}:${ts.status}:${(ts.updatedAt || new Date()).getTime()}` });
}

async function transition(id: string, from: string[], data: Prisma.TimesheetUpdateInput, msg: string) {
  const { count } = await prisma.timesheet.updateMany({ where: { id, status: { in: from } }, data: data as any });
  if (!count) {
    const cur = await prisma.timesheet.findUnique({ where: { id }, select: { status: true } });
    if (!cur) throw new HttpError(404, 'Timesheet not found');
    throw new HttpError(400, `${msg} (it is ${cur.status.toLowerCase().replace('_', ' ')})`);
  }
  return prisma.timesheet.findUniqueOrThrow({ where: { id }, include: listInclude });
}

export async function submitTimesheet(employeeId: string | null, timesheetId: string, actor?: LogActor | null) {
  const ts = await prisma.timesheet.findUnique({ where: { id: timesheetId } });
  if (!ts || (employeeId && ts.employeeId !== employeeId)) throw new HttpError(404, 'Timesheet not found');
  if (ts.totalHours <= 0) throw new HttpError(400, 'Add hours before submitting');
  const saved = await transition(timesheetId, EDITABLE, {
    status: 'SUBMITTED', submittedAt: new Date(), submittedBy: actor?.name || actor?.id || null, rejectReason: null,
  }, 'Only draft or rejected timesheets can be submitted');
  await logEmployee({ employeeId: ts.employeeId, category: 'TIMESHEET', action: 'submitted', title: `Timesheet ${periodLabel(ts.periodStart, ts.periodEnd)} submitted (${ts.totalHours}h)`, ref: { type: 'TIMESHEET', id: ts.id }, actor });
  void emitTs('TIMESHEET_SUBMITTED', ts.id);
  return saved;
}

export async function approveTimesheet(id: string, actor?: LogActor | null) {
  const ts = await prisma.timesheet.findUnique({ where: { id } });
  if (!ts) throw new HttpError(404, 'Timesheet not found');
  if (ts.status === 'DRAFT' && ts.totalHours <= 0) throw new HttpError(400, 'This timesheet has no hours');
  const saved = await transition(id, ['DRAFT', 'SUBMITTED', 'CLIENT_APPROVED'], {
    status: 'APPROVED', approvedAt: new Date(), approvedById: actor?.type === 'STAFF' ? actor.id ?? null : null,
    rejectReason: null, ...(!ts.submittedAt && { submittedAt: new Date(), submittedBy: actor?.name || null }),
  }, 'This timesheet cannot be approved');
  await logEmployee({ employeeId: ts.employeeId, category: 'TIMESHEET', action: 'approved', title: `Timesheet ${periodLabel(ts.periodStart, ts.periodEnd)} approved (${ts.totalHours}h)`, ref: { type: 'TIMESHEET', id }, actor });
  void emitTs('TIMESHEET_APPROVED', id);
  return saved;
}

export async function rejectTimesheet(id: string, reason: string, actor?: LogActor | null) {
  if (!reason || !String(reason).trim()) throw new HttpError(400, 'A reason is required');
  const ts = await prisma.timesheet.findUnique({ where: { id } });
  if (!ts) throw new HttpError(404, 'Timesheet not found');
  if (ts.invoiceId || ts.payrollId) throw new HttpError(400, 'This timesheet is already invoiced or in payroll');
  const saved = await transition(id, ['SUBMITTED', 'CLIENT_APPROVED', 'APPROVED'], {
    status: 'REJECTED', rejectReason: String(reason).slice(0, 1000), approvedAt: null, approvedById: null, clientApprovedAt: null, clientApprovedBy: null,
  }, 'This timesheet cannot be rejected');
  await logEmployee({ employeeId: ts.employeeId, category: 'TIMESHEET', action: 'rejected', title: `Timesheet ${periodLabel(ts.periodStart, ts.periodEnd)} rejected`, details: reason, ref: { type: 'TIMESHEET', id }, actor });
  void emitTs('TIMESHEET_APPROVED', id);
  return saved;
}

export async function reopenTimesheet(id: string, actor?: LogActor | null) {
  const ts = await prisma.timesheet.findUnique({ where: { id } });
  if (!ts) throw new HttpError(404, 'Timesheet not found');
  if (ts.invoiceId || ts.payrollId) throw new HttpError(400, 'Invoiced or payroll-linked timesheets cannot be reopened');
  const saved = await transition(id, ['SUBMITTED', 'CLIENT_APPROVED', 'APPROVED'], {
    status: 'DRAFT', approvedAt: null, approvedById: null, clientApprovedAt: null, clientApprovedBy: null,
  }, 'This timesheet cannot be reopened');
  await logEmployee({ employeeId: ts.employeeId, category: 'TIMESHEET', action: 'reopened', title: `Timesheet ${periodLabel(ts.periodStart, ts.periodEnd)} reopened for editing`, ref: { type: 'TIMESHEET', id }, actor });
  return saved;
}

export async function deleteTimesheet(id: string, actor?: LogActor | null) {
  const ts = await prisma.timesheet.findUnique({ where: { id } });
  if (!ts) throw new HttpError(404, 'Timesheet not found');
  if (!EDITABLE.includes(ts.status)) throw new HttpError(400, 'Only draft or rejected timesheets can be deleted');
  await prisma.timesheet.delete({ where: { id } });
  await logEmployee({ employeeId: ts.employeeId, category: 'TIMESHEET', action: 'deleted', title: `Timesheet ${periodLabel(ts.periodStart, ts.periodEnd)} deleted`, actor });
  return { deleted: true };
}

/* ─── Client portal ──────────────────────────────────────────── */

export async function listForClient(clientId: string, f: TimesheetFilters = {}) {
  const where = filterWhere({ ...f, clientId });
  const statusFilter = where.status;
  where.AND = [
    { status: { in: CLIENT_VISIBLE } },
    { OR: [{ status: { not: 'REJECTED' } }, { submittedAt: { not: null } }] },
    ...(statusFilter ? [{ status: statusFilter }] : []),
  ];
  delete where.status;
  const rows = await prisma.timesheet.findMany({ where, include: listInclude, orderBy: [{ periodStart: 'desc' }, { createdAt: 'desc' }], take: 1000 });
  return rows.map((t) => {
    const s = shape(t);
    // Clients don't see internal rates or pay data.
    return {
      id: s.id, status: s.status, period: s.period, periodStartDay: s.periodStartDay, periodEndDay: s.periodEndDay,
      employeeName: s.employeeName, employeeCode: t.employee.employeeId, designation: t.assignment?.designation || t.employee.designation,
      site: t.assignment?.siteLocation || null, regularHours: s.regularHours, overtimeHours: s.overtimeHours, totalHours: s.totalHours,
      daysWorked: s.daysWorked, submittedAt: s.submittedAt, clientApprovedAt: s.clientApprovedAt, approvedAt: s.approvedAt, rejectReason: s.rejectReason,
    };
  });
}

export async function clientDecision(id: string, clientUser: { id: string; name: string; clientId: string }, decision: 'APPROVE' | 'REJECT', comment?: string | null) {
  const ts = await prisma.timesheet.findUnique({ where: { id } });
  if (!ts || ts.clientId !== clientUser.clientId || !CLIENT_VISIBLE.includes(ts.status)) throw new HttpError(404, 'Timesheet not found');
  const actor: LogActor = { type: 'CLIENT', id: clientUser.id, name: clientUser.name };
  const note = comment ? String(comment).trim().slice(0, 1000) : '';
  if (decision === 'REJECT' && !note) throw new HttpError(400, 'Please add a comment explaining the rejection');
  const saved = decision === 'APPROVE'
    ? await transition(id, ['SUBMITTED'], {
      status: 'CLIENT_APPROVED', clientApprovedAt: new Date(), clientApprovedBy: clientUser.id,
      ...(note && { notes: `${ts.notes ? ts.notes + '\n' : ''}Client: ${note}` }),
    }, 'Only submitted timesheets can be approved')
    : await transition(id, ['SUBMITTED'], { status: 'REJECTED', rejectReason: `Client: ${note}` }, 'Only submitted timesheets can be rejected');
  await logEmployee({
    employeeId: ts.employeeId, category: 'TIMESHEET', action: decision === 'APPROVE' ? 'client_approved' : 'client_rejected',
    title: `Timesheet ${periodLabel(ts.periodStart, ts.periodEnd)} ${decision === 'APPROVE' ? 'approved' : 'rejected'} by the client (${clientUser.name})`,
    details: note || null, ref: { type: 'TIMESHEET', id }, actor,
  });
  void emitTs('TIMESHEET_APPROVED', id);
  return saved;
}

/* ─── Exports ────────────────────────────────────────────────── */

type FullTimesheet = Awaited<ReturnType<typeof getTimesheet>>;
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function timesheetCsv(ts: FullTimesheet): string {
  const head = [
    ['Employee', ts.employeeName, ts.employee.employeeId],
    ['Client', ts.clientName || ''], ['Period', ts.period], ['Status', ts.status], [],
    ['Date', 'Day', 'Check-in', 'Check-out', 'Regular hours', 'Overtime hours', 'Task', 'Description', 'Location'],
  ];
  const rows = ts.days.map((d) => [d.date, WD[d.weekday], d.attendance?.inTime || '', d.attendance?.outTime || '', d.entry?.hours ?? '', d.entry?.overtimeHours ?? '', d.entry?.task || '', d.entry?.description || '', d.entry?.location || '']);
  return toCsv([...head, ...rows, [], ['Totals', '', '', '', ts.regularHours, ts.overtimeHours, `Total ${ts.totalHours}h`, `Days ${ts.daysWorked}`]]);
}

/** Printable timesheet (open and "Save as PDF"). */
export function timesheetHtml(ts: FullTimesheet, company = 'Al Khadim'): string {
  const e = escapeHtml;
  const rows = ts.days.map((d) => `<tr class="${d.workDay ? '' : 'off'}"><td>${e(fmtDay(d.date))}</td><td>${WD[d.weekday]}</td><td>${e(d.attendance?.inTime || '')}</td><td>${e(d.attendance?.outTime || '')}</td><td class="n">${d.entry?.hours ?? ''}</td><td class="n">${d.entry?.overtimeHours || ''}</td><td>${e(d.entry?.task || '')}${d.entry?.description ? `<div class="desc">${e(d.entry.description)}</div>` : ''}</td></tr>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Timesheet ${e(ts.employeeName)} ${e(ts.period)}</title>
<style>body{font-family:Helvetica,Arial,sans-serif;color:#102638;margin:32px;font-size:12px}h1{font-size:20px;margin:0}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border-bottom:1px solid #e5e7eb;padding:6px 8px;text-align:left;vertical-align:top}th{background:#102638;color:#fff;font-size:11px}td.n{text-align:right}tr.off td{color:#9ca3af;background:#fafaf7}.meta{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:16px}.meta div{background:#f7f5f0;border-radius:8px;padding:8px}.meta b{display:block;font-size:15px}.desc{color:#6b7280;font-size:11px}.sig{display:flex;gap:48px;margin-top:48px}.sig div{flex:1;border-top:1px solid #102638;padding-top:6px}@media print{body{margin:12mm}}</style></head>
<body><div style="display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #C3A16A;padding-bottom:10px"><div><h1>Timesheet</h1><div>${e(company)}</div></div><div style="text-align:right"><b>${e(ts.employeeName)}</b> (${e(ts.employee.employeeId)})<br>${e(ts.assignment?.designation || ts.employee.designation || '')}<br>${e(ts.clientName || '')}${ts.assignment?.siteLocation ? ` · ${e(ts.assignment.siteLocation)}` : ''}</div></div>
<div class="meta"><div>Period<b>${e(ts.period)}</b></div><div>Regular hours<b>${ts.regularHours}</b></div><div>Overtime hours<b>${ts.overtimeHours}</b></div><div>Days worked<b>${ts.daysWorked}</b></div></div>
<table><thead><tr><th>Date</th><th>Day</th><th>In</th><th>Out</th><th>Hours</th><th>OT</th><th>Work done</th></tr></thead><tbody>${rows}</tbody></table>
<p>Status: <b>${e(ts.status.replace('_', ' '))}</b>${ts.clientApprovedAt ? ` · Client approved ${e(fmtDay(keyOfStored(ts.clientApprovedAt)))}${ts.clientApprovedByName ? ` by ${e(ts.clientApprovedByName)}` : ''}` : ''}${ts.approvedAt ? ` · Approved ${e(fmtDay(keyOfStored(ts.approvedAt)))}` : ''}</p>
<div class="sig"><div>Employee</div><div>Client supervisor${ts.assignment?.supervisorName ? ` — ${e(ts.assignment.supervisorName)}` : ''}</div><div>${e(company)}</div></div>
<script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`;
}

/* ─── Billing ────────────────────────────────────────────────── */

/** Scheduled work days of the employee's shift in the month of `key` (for MONTHLY pro-rating). */
async function workDaysInMonth(employeeId: string, key: string, shiftCache: Map<string, any>) {
  const { from, to } = monthRange(Number(key.slice(0, 4)), Number(key.slice(5, 7)));
  let shift = shiftCache.get(employeeId);
  if (shift === undefined) {
    const emp = await prisma.employee.findUnique({ where: { id: employeeId }, include: { shift: true } });
    shift = emp?.shift ?? (await getDefaultShift());
    shiftCache.set(employeeId, shift);
  }
  const holidays = await holidaySet(from, to);
  return daysBetween(from, to).filter((k) => isWorkDay(shift, k) && !holidays.has(k)).length || 22;
}

const TEMPLATE_TEXT = [
  'currency', 'fromName', 'fromAddress', 'fromEmail', 'fromPhone', 'fromTaxNo', 'fromRegNo', 'fromWebsite', 'fromEmailAlt',
  'taxLabel', 'paymentMethod', 'bankName', 'bankAccount', 'bankIBAN', 'bankSwift', 'bankRoutingNo', 'bankSortCode', 'bankAccountName', 'bankBranch',
  'terms', 'notes', 'template', 'primaryColor', 'accentColor', 'fontFamily', 'logoText', 'logoUrl', 'logoShape', 'tableStyle', 'watermark', 'footerText',
];

export interface InvoiceFromTimesheetsInput { timesheetIds: string[]; status?: 'DRAFT' | 'SENT'; issueDate?: unknown; taxRate?: unknown; subject?: string }

/**
 * One invoice for APPROVED (or client-approved) timesheets of a single client:
 * a line per timesheet (HOURLY: regular hours × rate; DAILY: days × rate; MONTHLY: rate ×
 * days worked ÷ scheduled work days of the month) plus an overtime line at the
 * assignment's overtimeRate (HOURLY without an OT rate falls back to 1.25 × rate).
 * Uses the default invoice template for sender/bank/design, the client's billing
 * details and payment terms, the accounting number generator and posting.
 */
export async function createInvoiceFromTimesheets(input: InvoiceFromTimesheetsInput, user: { id: string; name?: string | null }) {
  const ids = Array.from(new Set(input.timesheetIds || []));
  if (!ids.length) throw new HttpError(400, 'Select at least one timesheet');
  if (ids.length > 500) throw new HttpError(400, 'Too many timesheets');
  const status = input.status === 'SENT' ? 'SENT' : 'DRAFT';
  const sheets = await prisma.timesheet.findMany({ where: { id: { in: ids } }, include: listInclude, orderBy: [{ periodStart: 'asc' }] });
  if (sheets.length !== ids.length) throw new HttpError(404, 'Some timesheets were not found');
  const bad = sheets.filter((t) => !BILLABLE.includes(t.status) || t.invoiceId);
  if (bad.length) throw new HttpError(400, `Only approved, uninvoiced timesheets can be billed (${bad.map((t) => fullName(t.employee)).join(', ')})`);
  const clientIds = Array.from(new Set(sheets.map((t) => t.clientId)));
  if (clientIds.length !== 1 || !clientIds[0]) throw new HttpError(400, 'All timesheets must belong to one client');
  const client = await prisma.client.findUnique({ where: { id: clientIds[0] } });
  if (!client) throw new HttpError(400, 'Client not found');
  const missing = sheets.filter((t) => !t.assignment?.billingRate);
  if (missing.length) throw new HttpError(400, `Set a billing rate on the assignment of: ${Array.from(new Set(missing.map((t) => fullName(t.employee)))).join(', ')}`);

  const shiftCache = new Map<string, any>();
  const warnings: string[] = [];
  const lines: { description: string; qty: number; unit: string; unitPrice: number; total: number; fromDate: Date; toDate: Date; sortOrder: number }[] = [];
  for (const t of sheets) {
    const a = t.assignment!;
    const rate = a.billingRate!;
    const who = `${fullName(t.employee)} — ${a.designation || t.employee.designation}`;
    const per = periodLabel(t.periodStart, t.periodEnd);
    let qty: number;
    let unit: string;
    let desc: string;
    if (a.billingType === 'HOURLY') { qty = t.regularHours; unit = 'hrs'; desc = `${who} (${per})`; }
    else if (a.billingType === 'DAILY') { qty = t.daysWorked; unit = 'days'; desc = `${who} (${per})`; }
    else {
      const sched = await workDaysInMonth(t.employeeId, keyOfStored(t.periodStart), shiftCache);
      qty = Math.round(Math.min(t.daysWorked, sched) / sched * 10000) / 10000;
      unit = 'month';
      desc = `${who} (${per}, ${t.daysWorked}/${sched} days)`;
    }
    lines.push({ description: desc, qty, unit, unitPrice: rate, total: round2(qty * rate), fromDate: t.periodStart, toDate: t.periodEnd, sortOrder: lines.length });
    if (t.overtimeHours > 0) {
      const otRate = a.overtimeRate ?? (a.billingType === 'HOURLY' ? round2(rate * 1.25) : null);
      if (otRate) lines.push({ description: `Overtime — ${fullName(t.employee)} (${per})`, qty: t.overtimeHours, unit: 'hrs', unitPrice: otRate, total: round2(t.overtimeHours * otRate), fromDate: t.periodStart, toDate: t.periodEnd, sortOrder: lines.length });
      else warnings.push(`${fullName(t.employee)}: ${t.overtimeHours} OT hours not billed (no overtime rate on the assignment)`);
    }
  }

  const tpl = await prisma.invoiceTemplate.findFirst({ where: { isDefault: true } });
  const tplData: any = tpl?.data && typeof tpl.data === 'object' ? tpl.data : {};
  const header: any = {};
  for (const k of TEMPLATE_TEXT) if (typeof tplData[k] === 'string' && tplData[k]) header[k] = tplData[k];
  const taxRate = input.taxRate !== undefined && input.taxRate !== '' ? Number(input.taxRate) : typeof tplData.taxRate === 'number' ? tplData.taxRate : 5;
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) throw new HttpError(400, 'taxRate must be between 0 and 100');
  const currency = sheets[0].assignment?.currency || header.currency || 'AED';
  const issueKey = input.issueDate ? parseDayKey(input.issueDate, 'issueDate') : todayKey();
  const issueDate = dayDate(issueKey);
  const dueDate = new Date(issueDate.getTime() + Math.max(0, client.paymentTermsDays || 0) * 86_400_000);
  const subtotal = round2(lines.reduce((s, l) => s + l.total, 0));
  const tax = round2(subtotal * taxRate / 100);
  const first = sheets[0];
  const last = sheets[sheets.length - 1];
  const periodText = periodLabel(first.periodStart, sheets.reduce((m, t) => (t.periodEnd > m ? t.periodEnd : m), last.periodEnd));

  await ensureChartOfAccounts();
  const invoice = await withUniqueRetry((attempt) => prisma.$transaction(async (tx) => {
    const created = await tx.invoice.create({
      data: {
        ...header,
        designOptions: tplData.designOptions ?? Prisma.DbNull,
        invoiceNo: await nextNumber('INVOICE', attempt, tplData.designOptions),
        docType: 'INVOICE', clientId: client.id, status, currency,
        issueDate, dueDate,
        billingName: client.companyName,
        billingAddress: [client.address, client.city, client.country].filter(Boolean).join(', ') || null,
        billingEmail: client.email, billingPhone: client.phone,
        billingTaxNo: client.trn || null, billingHsnSac: client.hsnSac || null,
        paymentTerms: client.paymentTermsDays ? `Net ${client.paymentTermsDays}` : 'Immediately',
        subject: input.subject?.trim() || `Manpower services — ${periodText}`,
        description: `Billed from ${sheets.length} approved timesheet${sheets.length === 1 ? '' : 's'}.`,
        discount: 0, discountType: 'FIXED', taxRate,
        subtotal, amount: subtotal, tax, totalAmount: round2(subtotal + tax),
        items: { create: lines },
      } as any,
    });
    await postInvoice(created.id, { db: tx, userId: user.id });
    const { count } = await tx.timesheet.updateMany({ where: { id: { in: ids }, invoiceId: null, status: { in: BILLABLE } }, data: { status: 'INVOICED', invoiceId: created.id } });
    if (count !== ids.length) throw new HttpError(409, 'Some timesheets were invoiced by someone else meanwhile');
    return created;
  }, TX));

  const actor = staffActor(user);
  for (const t of sheets) {
    await logEmployee({ employeeId: t.employeeId, category: 'TIMESHEET', action: 'invoiced', title: `Timesheet ${periodLabel(t.periodStart, t.periodEnd)} billed on invoice ${invoice.invoiceNo}`, ref: { type: 'INVOICE', id: invoice.id }, actor });
  }
  if (status === 'SENT') emitInvoiceIssued(invoice as any);
  return { invoice: { id: invoice.id, invoiceNo: invoice.invoiceNo, totalAmount: invoice.totalAmount, status: invoice.status, currency }, lines: lines.length, warnings, url: `/admin/crm/invoices/${invoice.id}` };
}

/** Preview of the invoice lines (no writes) — for the "Create invoice" dialog. */
export async function billablePreview(clientId: string, f: { from?: string; to?: string } = {}) {
  const rows = await prisma.timesheet.findMany({
    where: { ...filterWhere({ clientId, from: f.from, to: f.to }), status: { in: BILLABLE }, invoiceId: null },
    include: listInclude, orderBy: [{ periodStart: 'asc' }],
  });
  return rows.map((t) => ({ ...shape(t), billingType: t.assignment?.billingType || null, billingRate: t.assignment?.billingRate ?? null, overtimeRate: t.assignment?.overtimeRate ?? null }));
}
