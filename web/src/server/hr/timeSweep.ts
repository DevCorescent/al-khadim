/**
 * HR time sweep (every ~5 minutes, from src/server/scheduler/sweeps.ts):
 *
 *  1. ATTENDANCE_MISSING — for active employees with an assigned shift whose start +
 *     `hoursAfterStart` (rule condition, default 2) has passed on a work day of that shift
 *     (today, or yesterday for night shifts still within 12 h), with no attendance row and
 *     not on approved leave / a public holiday. Fired through the automation engine's
 *     `fireRule` exactly like src/server/automation/sweep.ts, deduped per employee per day.
 *  2. Leave balances — once a day, create/refresh current-year LeaveBalance rows
 *     (entitlement per policy, monthly accrual, min service, gender, carry-forward).
 *  3. Approved leave → ON_LEAVE attendance rows for today (idempotent).
 */
import { prisma } from '@/lib/prisma';
import { fireRule, conditionsOf, type RuleWithTemplate } from '../automation/engine';
import { publicBase } from '../automation/links';
import { isWorkDay, shiftWindow } from './shifts';
import { holidaySet } from './holidays';
import { ensureBalances } from './leave';
import { markLeaveAttendance } from './attendance';
import { addDays, dayDate, fmtDay, fullName, todayKey } from './timeUtil';

const STATE_KEY = 'hr.timeSweep';
const MAX_FIRES = 500;

async function getState(): Promise<Record<string, any>> {
  const row = await prisma.siteConfig.findUnique({ where: { key: STATE_KEY } });
  return row?.value && typeof row.value === 'object' ? (row.value as any) : {};
}
async function setState(patch: Record<string, any>) {
  const value = { ...(await getState()), ...patch };
  await prisma.siteConfig.upsert({ where: { key: STATE_KEY }, update: { value }, create: { key: STATE_KEY, value } });
}

async function attendanceMissing(rule: RuleWithTemplate, now: Date) {
  const c = conditionsOf(rule);
  const hours = Number.isFinite(Number(c.hoursAfterStart)) ? Math.min(12, Math.max(0, Number(c.hoursAfterStart))) : 2;
  const today = todayKey();
  const candidates = [addDays(today, -1), today];
  const holidays = await holidaySet(candidates[0], today);
  const employees = await prisma.employee.findMany({
    where: { status: 'ACTIVE', shiftId: { not: null }, shift: { isActive: true } },
    include: { shift: true },
    take: 5000,
  });
  if (!employees.length) return;
  const ids = employees.map((e) => e.id);
  const [attendance, leaves] = await Promise.all([
    prisma.attendance.findMany({ where: { employeeId: { in: ids }, date: { in: candidates.map(dayDate) } }, select: { employeeId: true, date: true } }),
    prisma.leave.findMany({
      where: { employeeId: { in: ids }, status: 'APPROVED', startDate: { lte: dayDate(today) }, endDate: { gte: dayDate(candidates[0]) } },
      select: { employeeId: true, startDate: true, endDate: true },
    }),
  ]);
  const marked = new Set(attendance.map((a) => `${a.employeeId}|${a.date.toISOString().slice(0, 10)}`));
  let fired = 0;
  for (const emp of employees) {
    const shift = emp.shift!;
    for (const key of candidates) {
      if (fired >= MAX_FIRES) return;
      if (!isWorkDay(shift, key) || holidays.has(key)) continue;
      const { start } = shiftWindow(shift, key);
      const due = start.getTime() + hours * 3_600_000;
      if (now.getTime() < due || now.getTime() > start.getTime() + 12 * 3_600_000) continue;
      if (emp.joiningDate > new Date(dayDate(key).getTime() + 86_400_000)) continue;
      if (marked.has(`${emp.id}|${key}`)) continue;
      const d = dayDate(key);
      if (leaves.some((l) => l.employeeId === emp.id && l.startDate <= d && l.endDate >= d)) continue;
      const name = fullName(emp);
      const res = await fireRule(rule, { type: 'EMPLOYEE', id: emp.id, email: emp.email, name }, {
        firstName: emp.firstName, employeeName: name, employeeId: emp.employeeId, designation: emp.designation,
        shiftName: shift.name, shiftStart: shift.startTime, shiftEnd: shift.endTime, date: fmtDay(key),
      }, {
        dedupeKey: `missing:${key}`, alwaysDedupe: true,
        enriched: { vars: { adminUrl: `${publicBase()}/admin/attendance?date=${key}` } },
      });
      if (res.queued) fired++;
    }
  }
}

async function leaveToAttendance() {
  const today = dayDate(todayKey());
  const leaves = await prisma.leave.findMany({
    where: { status: 'APPROVED', halfDay: false, startDate: { lte: today }, endDate: { gte: today } },
    take: 2000,
  });
  for (const l of leaves) await markLeaveAttendance({ ...l, startDate: today, endDate: today });
}

export async function hrTimeSweep(): Promise<void> {
  const now = new Date();
  const today = todayKey();

  const rules = await prisma.emailAutomation.findMany({ where: { trigger: 'ATTENDANCE_MISSING', isActive: true }, include: { template: true } });
  for (const rule of rules) {
    try { await attendanceMissing(rule, now); }
    catch (e: any) { console.error(`[hr-time] ATTENDANCE_MISSING ${rule.id}`, e?.message || e); }
  }

  const state = await getState();
  if (state.balancesOn !== today) {
    try {
      if (await prisma.leavePolicy.count({ where: { isActive: true } })) await ensureBalances({ year: Number(today.slice(0, 4)) });
      await setState({ balancesOn: today });
    } catch (e: any) { console.error('[hr-time] leave balances', e?.message || e); }
  }
  if (state.leaveAttendanceOn !== today) {
    try {
      await leaveToAttendance();
      await setState({ leaveAttendanceOn: today });
    } catch (e: any) { console.error('[hr-time] leave attendance', e?.message || e); }
  }
}
