// HR dashboard: headcount, movement, today's presence, compliance, contracts, cases, assets, payroll cost.
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { handler, json } from '../http';
import { complianceSnapshot } from './hrCompliance.controller';
import { currentAssignment, fullName } from '../hr/employees';

const DAY = 86_400_000;
const DUBAI_OFFSET = 4 * 3_600_000;

/** Start of "today" in Dubai, as a UTC instant, minus nothing — plus the UTC-midnight form used by date-only columns. */
function dubaiToday(now = new Date()) {
  const local = new Date(now.getTime() + DUBAI_OFFSET);
  const utcMidnight = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
  return { utcMidnight, start: new Date(utcMidnight.getTime() - DUBAI_OFFSET), end: new Date(utcMidnight.getTime() + DAY) };
}

const countBy = <T,>(list: T[], key: (t: T) => string | null | undefined) => {
  const m = new Map<string, number>();
  for (const t of list) {
    const k = (key(t) || '').trim() || 'Unspecified';
    m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
};

export const dashboard = handler(async (req) => {
  await requirePermission(req, 'employees', 'view');
  const now = new Date();
  const { utcMidnight, start: todayStart, end: todayEnd } = dubaiToday(now);
  const monthStart = new Date(Date.UTC(utcMidnight.getUTCFullYear(), utcMidnight.getUTCMonth(), 1));
  const nextMonth = new Date(Date.UTC(utcMidnight.getUTCFullYear(), utcMidnight.getUTCMonth() + 1, 1));
  const in30 = new Date(now.getTime() + 30 * DAY);
  const sixMonthsAgo = new Date(Date.UTC(utcMidnight.getUTCFullYear(), utcMidnight.getUTCMonth() - 5, 1));

  const [employees, leavesToday, attendanceToday, tsPending, openCases, assetsOut, payrolls, snapshot] = await Promise.all([
    prisma.employee.findMany({
      select: {
        id: true, employeeId: true, firstName: true, lastName: true, designation: true, department: true, nationality: true, status: true,
        employmentType: true, joiningDate: true, terminationDate: true, lastWorkingDay: true, contractEnd: true, probationEnd: true, photo: true,
        basicSalary: true, housingAllowance: true, transportAllowance: true, otherAllowance: true,
        outsourcings: { select: { clientId: true, clientName: true, startDate: true, endDate: true, isActive: true, siteLocation: true, client: { select: { companyName: true } } } },
      },
      take: 10000,
    }),
    prisma.leave.findMany({
      where: { status: 'APPROVED', startDate: { lt: todayEnd }, endDate: { gte: todayStart } },
      include: { employee: { select: { id: true, firstName: true, lastName: true, employeeId: true } } },
      take: 200,
    }),
    prisma.attendance.findMany({ where: { date: { gte: todayStart, lt: todayEnd } }, select: { employeeId: true, status: true, checkIn: true, lateMinutes: true } }),
    prisma.timesheet.count({ where: { status: { in: ['SUBMITTED', 'CLIENT_APPROVED'] } } }),
    prisma.employeeCase.findMany({
      where: { status: 'OPEN' }, orderBy: { date: 'desc' }, take: 50,
      include: { employee: { select: { id: true, firstName: true, lastName: true, employeeId: true } } },
    }),
    prisma.employeeAsset.findMany({ where: { returnedAt: null }, select: { value: true, employee: { select: { status: true } } } }),
    prisma.payroll.findMany({
      where: { OR: [{ year: { gt: sixMonthsAgo.getUTCFullYear() } }, { year: sixMonthsAgo.getUTCFullYear(), month: { gte: sixMonthsAgo.getUTCMonth() + 1 } }] },
      select: { month: true, year: true, grossSalary: true, netSalary: true, status: true },
    }),
    complianceSnapshot({}),
  ]);

  const active = employees.filter((e) => e.status === 'ACTIVE' || e.status === 'ON_LEAVE');
  const exited = (e: (typeof employees)[number]) => e.status === 'TERMINATED' || e.status === 'RESIGNED';
  const exitDate = (e: (typeof employees)[number]) => e.lastWorkingDay || e.terminationDate;

  const joiners = employees.filter((e) => e.joiningDate >= monthStart && e.joiningDate < nextMonth);
  const leavers = employees.filter((e) => exited(e) && exitDate(e) && exitDate(e)! >= monthStart && exitDate(e)! < nextMonth);

  // Movement trend (last 6 months).
  const months: { key: string; label: string; joiners: number; leavers: number; payroll: number; headcount: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const ms = new Date(Date.UTC(utcMidnight.getUTCFullYear(), utcMidnight.getUTCMonth() - i, 1));
    const me = new Date(Date.UTC(ms.getUTCFullYear(), ms.getUTCMonth() + 1, 1));
    months.push({
      key: `${ms.getUTCFullYear()}-${ms.getUTCMonth() + 1}`,
      label: ms.toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
      joiners: employees.filter((e) => e.joiningDate >= ms && e.joiningDate < me).length,
      leavers: employees.filter((e) => exited(e) && exitDate(e) && exitDate(e)! >= ms && exitDate(e)! < me).length,
      headcount: employees.filter((e) => e.joiningDate < me && !(exited(e) && exitDate(e) && exitDate(e)! < me)).length,
      payroll: payrolls.filter((p) => p.year === ms.getUTCFullYear() && p.month === ms.getUTCMonth() + 1).reduce((s, p) => s + (p.grossSalary || 0), 0),
    });
  }
  const thisMonthPayroll = payrolls.filter((p) => p.year === monthStart.getUTCFullYear() && p.month === monthStart.getUTCMonth() + 1);
  const monthlyPackage = active.reduce((s, e) => s + (e.basicSalary || 0) + (e.housingAllowance || 0) + (e.transportAllowance || 0) + (e.otherAllowance || 0), 0);

  const byClient = countBy(active, (e) => {
    const a = currentAssignment(e.outsourcings, now);
    return a ? (a.client?.companyName || a.clientName) : e.employmentType === 'INTERNAL' ? 'Internal (Al Khadim)' : 'Unassigned';
  });

  const attendanceByEmp = new Map(attendanceToday.map((a) => [a.employeeId, a]));
  const onLeaveIds = new Set(leavesToday.map((l) => l.employeeId));
  const absent = attendanceToday.filter((a) => String(a.status).toUpperCase() === 'ABSENT').length;
  const present = attendanceToday.filter((a) => ['PRESENT', 'LATE', 'HALF_DAY'].includes(String(a.status).toUpperCase()) || !!a.checkIn).length;
  const late = attendanceToday.filter((a) => (a.lateMinutes || 0) > 0 || String(a.status).toUpperCase() === 'LATE').length;
  const notMarked = active.filter((e) => !attendanceByEmp.has(e.id) && !onLeaveIds.has(e.id)).length;

  const ending = (field: 'contractEnd' | 'probationEnd') => active
    .filter((e) => e[field] && e[field]! >= todayStart && e[field]! <= in30)
    .map((e) => ({ id: e.id, employeeId: e.employeeId, name: fullName(e), designation: e.designation, date: e[field], daysLeft: Math.ceil((e[field]!.getTime() - now.getTime()) / DAY) }))
    .sort((a, b) => a.daysLeft - b.daysLeft);

  const assetsValue = assetsOut.reduce((s, a) => s + (a.value || 0), 0);
  const overdueAssets = assetsOut.filter((a) => a.employee.status === 'TERMINATED' || a.employee.status === 'RESIGNED').length;

  return json({
    headcount: {
      active: active.length,
      total: employees.length,
      inactive: employees.filter((e) => e.status === 'INACTIVE').length,
      onLeaveStatus: employees.filter((e) => e.status === 'ON_LEAVE').length,
      exited: employees.filter(exited).length,
      outsourced: active.filter((e) => e.employmentType !== 'INTERNAL').length,
      internal: active.filter((e) => e.employmentType === 'INTERNAL').length,
      byClient: byClient.slice(0, 12),
      byDepartment: countBy(active, (e) => e.department).slice(0, 12),
      byNationality: countBy(active, (e) => e.nationality).slice(0, 10),
    },
    movement: {
      joiners: joiners.map((e) => ({ id: e.id, name: fullName(e), employeeId: e.employeeId, designation: e.designation, date: e.joiningDate })),
      leavers: leavers.map((e) => ({ id: e.id, name: fullName(e), employeeId: e.employeeId, designation: e.designation, date: exitDate(e) })),
      months,
    },
    today: {
      onLeave: leavesToday.map((l) => ({ id: l.employee.id, name: fullName(l.employee), employeeId: l.employee.employeeId, leaveType: l.leaveType, until: l.endDate })),
      absent, present, late, notMarked,
    },
    timesheetsPending: tsPending,
    compliance: { kpis: snapshot.kpis, top: snapshot.queue.slice(0, 10) },
    contractsEnding: ending('contractEnd'),
    probationEnding: ending('probationEnd'),
    cases: {
      open: openCases.length,
      warnings: openCases.filter((c) => c.type === 'WARNING').length,
      recent: openCases.slice(0, 6).map((c) => ({ id: c.id, type: c.type, severity: c.severity, title: c.title, date: c.date, employeeId: c.employee.id, name: fullName(c.employee) })),
    },
    assets: { issued: assetsOut.length, value: assetsValue, overdue: overdueAssets },
    payroll: {
      thisMonthGross: thisMonthPayroll.reduce((s, p) => s + (p.grossSalary || 0), 0),
      thisMonthNet: thisMonthPayroll.reduce((s, p) => s + (p.netSalary || 0), 0),
      thisMonthCount: thisMonthPayroll.length,
      monthlyPackage,
    },
  });
});
