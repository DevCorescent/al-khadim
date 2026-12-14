/**
 * UAE end-of-service gratuity (Federal Decree-Law No. 33 of 2021, Art. 51) and
 * final-settlement helpers.
 *
 *  - Based on the last BASIC wage. Daily wage = basic ÷ 30.
 *  - No gratuity below 1 year of continuous service.
 *  - 21 days' basic wage per year for the first 5 years, 30 days per year after.
 *  - Fractions of a year are paid pro rata.
 *  - Unpaid leave days are excluded from the service period.
 *  - Total may not exceed 2 years' wage (24 × monthly basic).
 *  - Under the 2021 law resignation no longer reduces the entitlement.
 */
import { prisma } from '@/lib/prisma';

const DAY = 86_400_000;
const round2 = (n: number) => Math.round(n * 100) / 100;

export interface GratuityInput {
  basicSalary: number;
  joiningDate: Date;
  lastWorkingDay: Date;
  unpaidLeaveDays?: number;
}

export interface GratuityResult {
  eligible: boolean;
  reason?: string;
  serviceDays: number;
  unpaidLeaveDays: number;
  serviceYears: number;          // decimal
  serviceText: string;           // "6 years, 3 months, 12 days"
  dailyWage: number;
  firstFiveYears: number;        // years counted at 21 days
  beyondFiveYears: number;       // years counted at 30 days
  daysFirst: number;
  daysBeyond: number;
  totalDays: number;
  amountFirst: number;
  amountBeyond: number;
  uncapped: number;
  cap: number;
  capped: boolean;
  amount: number;
}

function ymd(from: Date, to: Date) {
  let y = to.getUTCFullYear() - from.getUTCFullYear();
  let m = to.getUTCMonth() - from.getUTCMonth();
  let d = to.getUTCDate() - from.getUTCDate() + 1; // inclusive of the last working day
  if (d < 0) { m -= 1; d += new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 0)).getUTCDate(); }
  if (m < 0) { y -= 1; m += 12; }
  return { y, m, d };
}

export function calculateGratuity(input: GratuityInput): GratuityResult {
  const basic = Math.max(0, Number(input.basicSalary) || 0);
  const unpaid = Math.max(0, Math.round(input.unpaidLeaveDays || 0));
  const start = new Date(input.joiningDate);
  const end = new Date(input.lastWorkingDay);
  const rawDays = Math.max(0, Math.floor((end.getTime() - start.getTime()) / DAY) + 1);
  const serviceDays = Math.max(0, rawDays - unpaid);
  const serviceYears = serviceDays / 365;
  const { y, m, d } = ymd(start, new Date(end.getTime() - unpaid * DAY));
  const parts = [y && `${y} year${y === 1 ? '' : 's'}`, m && `${m} month${m === 1 ? '' : 's'}`, d && `${d} day${d === 1 ? '' : 's'}`].filter(Boolean);
  const dailyWage = basic / 30;
  const cap = basic * 24;
  const base = {
    serviceDays, unpaidLeaveDays: unpaid, serviceYears: round2(serviceYears),
    serviceText: parts.join(', ') || '0 days', dailyWage: round2(dailyWage), cap: round2(cap),
  };
  if (end < start) {
    return { ...base, eligible: false, reason: 'Last working day is before the joining date', firstFiveYears: 0, beyondFiveYears: 0, daysFirst: 0, daysBeyond: 0, totalDays: 0, amountFirst: 0, amountBeyond: 0, uncapped: 0, capped: false, amount: 0 };
  }
  if (serviceYears < 1) {
    return { ...base, eligible: false, reason: 'Less than 1 year of continuous service — no gratuity is due', firstFiveYears: round2(serviceYears), beyondFiveYears: 0, daysFirst: 0, daysBeyond: 0, totalDays: 0, amountFirst: 0, amountBeyond: 0, uncapped: 0, capped: false, amount: 0 };
  }
  const firstFive = Math.min(5, serviceYears);
  const beyond = Math.max(0, serviceYears - 5);
  const daysFirst = firstFive * 21;
  const daysBeyond = beyond * 30;
  const amountFirst = daysFirst * dailyWage;
  const amountBeyond = daysBeyond * dailyWage;
  const uncapped = amountFirst + amountBeyond;
  const capped = uncapped > cap;
  return {
    ...base, eligible: true,
    firstFiveYears: round2(firstFive), beyondFiveYears: round2(beyond),
    daysFirst: round2(daysFirst), daysBeyond: round2(daysBeyond), totalDays: round2(daysFirst + daysBeyond),
    amountFirst: round2(amountFirst), amountBeyond: round2(amountBeyond), uncapped: round2(uncapped),
    capped, amount: round2(capped ? cap : uncapped),
  };
}

/** Approved unpaid leave days between two dates (excluded from service). */
export async function unpaidLeaveDays(employeeId: string, from: Date, to: Date): Promise<number> {
  const leaves = await prisma.leave.findMany({
    where: { employeeId, status: 'APPROVED', leaveType: { in: ['UNPAID', 'Unpaid', 'unpaid', 'UNPAID_LEAVE'] }, startDate: { lte: to }, endDate: { gte: from } },
    select: { days: true, halfDay: true },
  }).catch(() => [] as { days: number; halfDay: boolean }[]);
  return leaves.reduce((s, l) => s + (l.halfDay ? 0.5 : l.days || 0), 0);
}

/** Remaining ANNUAL leave balance for the year (entitled + carried + adjusted − taken), or null when none is recorded. */
export async function annualLeaveBalance(employeeId: string, year: number): Promise<number | null> {
  const row = await prisma.leaveBalance.findFirst({ where: { employeeId, year, policyCode: 'ANNUAL' } }).catch(() => null);
  if (!row) return null;
  return round2((row.entitled || 0) + (row.carried || 0) + (row.adjusted || 0) - (row.taken || 0));
}

export interface SettlementPreview {
  gratuity: GratuityResult;
  basicSalary: number;
  grossMonthly: number;
  currency: string;
  leaveBalanceDays: number | null;
  leaveEncashment: number;
  salaryDays: number;              // days worked in the final month
  pendingSalary: number;           // pro-rata gross for those days
  notice: { required: number; served: number | null; shortfall: number; inLieu: number };
  assets: { id: string; name: string; type: string; serialNo: string | null; value: number | null; assignedAt: Date }[];
  unreturnedValue: number;
}

/** Everything the offboarding screen needs, computed for a proposed last working day. */
export async function settlementPreview(
  emp: any,
  opts: { lastWorkingDay: Date; noticeGivenOn?: Date | null; leaveDays?: number | null },
): Promise<SettlementPreview> {
  const lwd = opts.lastWorkingDay;
  const unpaid = await unpaidLeaveDays(emp.id, emp.joiningDate, lwd);
  const gratuity = calculateGratuity({ basicSalary: emp.basicSalary, joiningDate: emp.joiningDate, lastWorkingDay: lwd, unpaidLeaveDays: unpaid });
  const basic = emp.basicSalary || 0;
  const gross = basic + (emp.housingAllowance || 0) + (emp.transportAllowance || 0) + (emp.otherAllowance || 0);
  const recorded = await annualLeaveBalance(emp.id, lwd.getUTCFullYear());
  const leaveDays = opts.leaveDays !== undefined && opts.leaveDays !== null ? Math.max(0, Number(opts.leaveDays) || 0) : Math.max(0, recorded ?? 0);
  // Final month: days from the 1st of the month (or joining date) up to the LWD.
  const monthStart = new Date(Date.UTC(lwd.getUTCFullYear(), lwd.getUTCMonth(), 1));
  const from = emp.joiningDate > monthStart ? new Date(emp.joiningDate) : monthStart;
  const salaryDays = Math.max(0, Math.floor((lwd.getTime() - from.getTime()) / DAY) + 1);
  const required = emp.noticeDays ?? 30;
  const served = opts.noticeGivenOn ? Math.max(0, Math.floor((lwd.getTime() - opts.noticeGivenOn.getTime()) / DAY)) : null;
  const shortfall = served === null ? 0 : Math.max(0, required - served);
  const assets = await prisma.employeeAsset.findMany({
    where: { employeeId: emp.id, returnedAt: null },
    select: { id: true, name: true, type: true, serialNo: true, value: true, assignedAt: true },
    orderBy: { assignedAt: 'asc' },
  });
  return {
    gratuity,
    basicSalary: basic,
    grossMonthly: round2(gross),
    currency: emp.currency || 'AED',
    leaveBalanceDays: recorded,
    leaveEncashment: round2(leaveDays * (basic / 30)),
    salaryDays,
    pendingSalary: round2(Math.min(30, salaryDays) * (gross / 30)),
    notice: { required, served, shortfall, inLieu: round2(shortfall * (gross / 30)) },
    assets,
    unreturnedValue: round2(assets.reduce((s, a) => s + (a.value || 0), 0)),
  };
}
