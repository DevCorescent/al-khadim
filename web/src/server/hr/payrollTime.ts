/**
 * Time → payroll: overtime pay and unpaid-leave deductions for a month.
 *
 *   payrollTimeFor(employee, month, year, db?) → {
 *     overtimeHours, overtimePay, unpaidDays, unpaidDeduction, timesheetIds, breakdown[], note
 *   }
 *
 * Overtime source, per day of the month: the entry of an APPROVED / CLIENT_APPROVED /
 * INVOICED timesheet when one covers that day, otherwise the attendance record's overtime.
 * Hourly base = employee.hourlyRate ?? basicSalary / 30 / 8.
 * Rate (UAE Labour Law Art. 19): 1.25 × base for normal overtime; 1.5 × base when the
 * hours fall on a rest day / public holiday, or on a night shift (shift crossing midnight,
 * as a proxy for 10pm–4am work).
 * Unpaid leave: approved leave of policies with paid=false (UNPAID, HAJJ) → basicSalary / 30 per day.
 */
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { getDefaultShift, isOvernight, isWorkDay } from './shifts';
import { holidaySet } from './holidays';
import { unpaidLeaveDays } from './leave';
import { keyOfStored, monthRange, round2, dayDate } from './timeUtil';

type Db = typeof prisma | Prisma.TransactionClient;

export const OT_RATE_NORMAL = 1.25;
export const OT_RATE_PREMIUM = 1.5;
const COUNTED_TS = ['APPROVED', 'CLIENT_APPROVED', 'INVOICED'];

/** Marker line written into Payroll.notes so re-processing can replace (not add to) the auto deduction. */
export const AUTO_NOTE_RE = /\[time:unpaid=([\d.]+)\][^\n]*\n?/;

export async function payrollTimeFor(
  emp: { id: string; basicSalary: number; hourlyRate: number | null; shiftId: string | null },
  month: number, year: number, db: Db = prisma,
) {
  const { from, to } = monthRange(year, month);
  const fromD = dayDate(from);
  const toD = dayDate(to);
  const shift = emp.shiftId ? await db.shift.findUnique({ where: { id: emp.shiftId } }) : await getDefaultShift();
  const holidays = await holidaySet(from, to);
  const base = emp.hourlyRate ?? (emp.basicSalary || 0) / 30 / 8;
  const night = shift ? isOvernight(shift) : false;

  const [sheets, attendance] = await Promise.all([
    db.timesheet.findMany({
      where: { employeeId: emp.id, status: { in: COUNTED_TS }, periodStart: { lte: toD }, periodEnd: { gte: fromD } },
      include: { entries: { where: { date: { gte: fromD, lte: toD } } } },
    }),
    db.attendance.findMany({ where: { employeeId: emp.id, date: { gte: fromD, lte: toD } }, select: { date: true, overtime: true } }),
  ]);
  const covered = new Set<string>();
  const otByDay = new Map<string, number>();
  for (const t of sheets) {
    const s = keyOfStored(t.periodStart) < from ? from : keyOfStored(t.periodStart);
    const e = keyOfStored(t.periodEnd) > to ? to : keyOfStored(t.periodEnd);
    for (let d = new Date(dayDate(s)); d <= dayDate(e); d = new Date(d.getTime() + 86_400_000)) covered.add(keyOfStored(d));
    for (const en of t.entries) otByDay.set(keyOfStored(en.date), (otByDay.get(keyOfStored(en.date)) || 0) + (en.overtimeHours || 0));
  }
  for (const a of attendance) {
    const k = keyOfStored(a.date);
    if (!covered.has(k) && a.overtime) otByDay.set(k, (otByDay.get(k) || 0) + a.overtime);
  }
  let normalH = 0;
  let premiumH = 0;
  for (const [k, h] of otByDay) {
    if (h <= 0) continue;
    if (night || !isWorkDay(shift, k) || holidays.has(k)) premiumH += h;
    else normalH += h;
  }
  const overtimePay = round2(normalH * base * OT_RATE_NORMAL + premiumH * base * OT_RATE_PREMIUM);
  const unpaid = await unpaidLeaveDays(emp.id, from, to, db);
  const unpaidDeduction = round2((emp.basicSalary || 0) / 30 * unpaid.days);
  const breakdown = [
    ...(normalH ? [{ label: `Overtime ${round2(normalH)}h × ${round2(base)} × ${OT_RATE_NORMAL}`, amount: round2(normalH * base * OT_RATE_NORMAL) }] : []),
    ...(premiumH ? [{ label: `Overtime (rest day / holiday / night) ${round2(premiumH)}h × ${round2(base)} × ${OT_RATE_PREMIUM}`, amount: round2(premiumH * base * OT_RATE_PREMIUM) }] : []),
    ...(unpaid.days ? [{ label: `Unpaid leave ${unpaid.days} day(s) × basic/30`, amount: -unpaidDeduction }] : []),
  ];
  const note = `[time:unpaid=${unpaidDeduction}] OT ${round2(normalH + premiumH)}h = ${overtimePay}; unpaid leave ${unpaid.days}d = ${unpaidDeduction}`;
  return {
    overtimeHours: round2(normalH + premiumH), normalHours: round2(normalH), premiumHours: round2(premiumH), hourlyBase: round2(base),
    overtimePay, unpaidDays: unpaid.days, unpaidDeduction,
    timesheetIds: sheets.filter((t) => !t.payrollId).map((t) => t.id), breakdown, note,
  };
}
