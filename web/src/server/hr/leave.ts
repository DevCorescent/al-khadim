/**
 * Leave management — policies, entitlements & balances, requests and approvals.
 *
 * Service API (admin controllers + Employee Self-Service portal):
 *   listPolicies({ includeInactive }) / createPolicy / updatePolicy / deletePolicy / seedLeavePolicies()
 *   countLeaveDays(employeeId, startKey, endKey, { halfDay, policyCode })  → { days, dayKeys, calendarDays }
 *   checkLeave(employeeId, input)            → { days, balance, remaining, overlaps, teamOff, warnings, eligible }
 *   requestLeave(employeeId, input, actor, { source, override, autoApprove })  → Leave
 *   decideLeave(id, 'APPROVED'|'REJECTED', { reason, override }, actor)       → Leave (transactional balances)
 *   cancelLeave(id, actor, { reason })       → Leave
 *   getBalances(employeeId, year)            → BalanceRow[] (entitled/carried/adjusted/taken/pending/remaining)
 *   adjustBalance(employeeId, year, policyCode, delta, reason, actor)
 *   ensureBalances({ employeeIds?, year })   → creates/refreshes LeaveBalance rows (entitlement)
 *   balancesTable(year, filters)             → employees × policies
 *   leaveCalendar(year, month, filters)      → leaves overlapping the month + holidays
 *
 * Rules (UAE Federal Decree-Law 33/2021, simplified — documented in the policies page):
 *  - ANNUAL: nothing before 6 months of service; 2 days per month of service between 6 and 12
 *    months; 30 days/yr (2.5 per month) after the first year. Accrues monthly (balance = earned to date).
 *  - Other MONTHLY policies accrue daysPerYear/12 per completed month; YEARLY grant daysPerYear
 *    pro-rated for joiners; NONE grants daysPerYear as a fixed allowance (HAJJ: once per employment).
 *  - Unpaid policies with daysPerYear 0 (UNPAID) are unlimited.
 *  - Days count working days per the employee's shift, excluding public holidays
 *    (MATERNITY counts calendar days). A half day counts 0.5 (Leave.days stores 1 + halfDay).
 *  - taken = sum of APPROVED leave days in that year (recomputed inside the approval transaction).
 *  - carried = previous year's remaining, capped at carryForwardMax (set when the year's row is created).
 */
import { prisma } from '@/lib/prisma';
import type { LeavePolicy, Prisma } from '@/generated/prisma/client';
import { HttpError } from '../http';
import { logEmployee, type LogActor } from './employeeLog';
import { emitAutomation } from '../automation/events';
import { getDefaultShift, isWorkDay } from './shifts';
import { holidaySet } from './holidays';
import { clearLeaveAttendance, markLeaveAttendance, clientOn } from './attendance';
import { dayDate, daysBetween, fmtDay, fullName, keyOfStored, monthRange, parseDayKey, round2, todayKey } from './timeUtil';

type Db = typeof prisma | Prisma.TransactionClient;
const TX = { maxWait: 10_000, timeout: 60_000 };

/* ─── Policies ───────────────────────────────────────────────── */

export const UAE_LEAVE_POLICIES = [
  { code: 'ANNUAL', name: 'Annual leave', daysPerYear: 30, paid: true, accrual: 'MONTHLY', carryForwardMax: 15, minServiceMonths: 6, requiresDocument: false, gender: null, color: '#102638',
    description: 'Art. 29: 2 days per month after 6 months of service, 30 calendar days a year after the first year (accrues 2.5 days a month). Unused days carry forward up to the limit.' },
  { code: 'SICK', name: 'Sick leave', daysPerYear: 90, paid: true, accrual: 'YEARLY', carryForwardMax: 0, minServiceMonths: 3, requiresDocument: true, gender: null, color: '#C2410C',
    description: 'Art. 31: up to 90 days a year after probation — first 15 days full pay, next 30 days half pay, remaining 45 days unpaid. Medical certificate required.' },
  { code: 'MATERNITY', name: 'Maternity leave', daysPerYear: 60, paid: true, accrual: 'NONE', carryForwardMax: 0, minServiceMonths: 0, requiresDocument: true, gender: 'FEMALE', color: '#BE185D',
    description: 'Art. 30: 60 calendar days — 45 days full pay and 15 days half pay.' },
  { code: 'PATERNITY', name: 'Parental leave (father)', daysPerYear: 5, paid: true, accrual: 'NONE', carryForwardMax: 0, minServiceMonths: 0, requiresDocument: true, gender: 'MALE', color: '#0369A1',
    description: 'Art. 32: 5 working days, to be taken within 6 months of the birth.' },
  { code: 'BEREAVEMENT', name: 'Bereavement leave', daysPerYear: 5, paid: true, accrual: 'NONE', carryForwardMax: 0, minServiceMonths: 0, requiresDocument: false, gender: null, color: '#475569',
    description: 'Art. 32: 5 days on the death of a spouse; 3 days for a parent, child, sibling or grandparent (see Compassionate).' },
  { code: 'COMPASSIONATE', name: 'Compassionate leave', daysPerYear: 3, paid: true, accrual: 'NONE', carryForwardMax: 0, minServiceMonths: 0, requiresDocument: false, gender: null, color: '#64748B',
    description: 'Art. 32: 3 days on the death of a parent, child, sibling, grandchild or grandparent.' },
  { code: 'STUDY', name: 'Study leave', daysPerYear: 10, paid: true, accrual: 'YEARLY', carryForwardMax: 0, minServiceMonths: 24, requiresDocument: true, gender: null, color: '#7C3AED',
    description: 'Art. 32: 10 working days a year for exams at an accredited UAE institution, after 2 years of service.' },
  { code: 'HAJJ', name: 'Hajj leave', daysPerYear: 30, paid: false, accrual: 'NONE', carryForwardMax: 0, minServiceMonths: 0, requiresDocument: false, gender: null, color: '#B45309',
    description: 'Up to 30 days unpaid, once during employment.' },
  { code: 'UNPAID', name: 'Unpaid leave', daysPerYear: 0, paid: false, accrual: 'NONE', carryForwardMax: 0, minServiceMonths: 0, requiresDocument: false, gender: null, color: '#9CA3AF',
    description: 'By agreement with the employer; no limit. Deducted from salary (basic ÷ 30 per day).' },
];

/** Policies counted in calendar days rather than working days. */
const CALENDAR_DAY_POLICIES = ['MATERNITY'];

export async function seedLeavePolicies() {
  const created: string[] = [];
  for (const p of UAE_LEAVE_POLICIES) {
    const exists = await prisma.leavePolicy.findUnique({ where: { code: p.code } });
    if (exists) continue;
    await prisma.leavePolicy.create({ data: p });
    created.push(p.code);
  }
  return { created };
}

export async function listPolicies(opts: { includeInactive?: boolean } = {}) {
  return prisma.leavePolicy.findMany({ where: opts.includeInactive ? {} : { isActive: true }, orderBy: [{ paid: 'desc' }, { name: 'asc' }] });
}

function policyData(input: any, partial: boolean) {
  const out: any = {};
  const has = (k: string) => input[k] !== undefined;
  if (!partial || has('code')) {
    const code = String(input.code ?? '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (!code) throw new HttpError(400, 'code is required');
    out.code = code.slice(0, 40);
  }
  if (!partial || has('name')) {
    const name = String(input.name ?? '').trim();
    if (!name) throw new HttpError(400, 'name is required');
    out.name = name.slice(0, 100);
  }
  for (const k of ['daysPerYear', 'carryForwardMax']) {
    if (has(k)) {
      const n = Number(input[k]);
      if (!Number.isFinite(n) || n < 0 || n > 366) throw new HttpError(400, `${k} must be between 0 and 366`);
      out[k] = n;
    }
  }
  if (has('minServiceMonths')) {
    const n = Number(input.minServiceMonths);
    if (!Number.isInteger(n) || n < 0 || n > 600) throw new HttpError(400, 'minServiceMonths must be a whole number');
    out.minServiceMonths = n;
  }
  if (has('accrual')) {
    if (!['YEARLY', 'MONTHLY', 'NONE'].includes(input.accrual)) throw new HttpError(400, 'accrual must be YEARLY, MONTHLY or NONE');
    out.accrual = input.accrual;
  }
  if (has('gender')) out.gender = input.gender ? String(input.gender).toUpperCase() : null;
  if (out.gender && !['MALE', 'FEMALE'].includes(out.gender)) throw new HttpError(400, 'gender must be MALE, FEMALE or empty');
  for (const k of ['paid', 'requiresDocument', 'isActive']) if (has(k)) out[k] = !!input[k];
  if (has('description')) out.description = input.description ? String(input.description).slice(0, 2000) : null;
  if (has('color')) out.color = input.color && /^#[0-9a-f]{6}$/i.test(input.color) ? input.color : null;
  return out;
}

async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e: any) {
    if (e?.code === 'P2002') throw new HttpError(409, 'A policy with this code already exists');
    if (e?.code === 'P2025') throw new HttpError(404, 'Policy not found');
    throw e;
  }
}

export const createPolicy = (input: any) => guard(() => prisma.leavePolicy.create({ data: policyData(input || {}, false) }));
export async function updatePolicy(id: string, input: any) {
  const data = policyData(input || {}, true);
  if (data.code) {
    const cur = await prisma.leavePolicy.findUnique({ where: { id } });
    if (cur && cur.code !== data.code && (await prisma.leave.count({ where: { leaveType: cur.code } }))) {
      throw new HttpError(400, 'The code of a policy with leave requests cannot change');
    }
  }
  return guard(() => prisma.leavePolicy.update({ where: { id }, data }));
}
export async function deletePolicy(id: string) {
  const cur = await prisma.leavePolicy.findUnique({ where: { id } });
  if (!cur) throw new HttpError(404, 'Policy not found');
  if (await prisma.leave.count({ where: { leaveType: cur.code } })) {
    return prisma.leavePolicy.update({ where: { id }, data: { isActive: false } }); // keep history; deactivate
  }
  await prisma.leaveBalance.deleteMany({ where: { policyCode: cur.code } });
  return prisma.leavePolicy.delete({ where: { id } });
}

async function policyByCode(code: string, db: Db = prisma) {
  const p = await db.leavePolicy.findUnique({ where: { code: String(code || '').toUpperCase() } });
  if (!p) throw new HttpError(400, `Unknown leave type "${code}"`);
  return p;
}

export const isUnlimited = (p: Pick<LeavePolicy, 'paid' | 'daysPerYear'>) => !p.paid && p.daysPerYear <= 0;

/* ─── Entitlement ────────────────────────────────────────────── */

/** Completed months between two day keys. */
function monthsBetween(fromKey: string, toKey: string) {
  if (toKey < fromKey) return 0;
  const [y1, m1, d1] = fromKey.split('-').map(Number);
  const [y2, m2, d2] = toKey.split('-').map(Number);
  let months = (y2 - y1) * 12 + (m2 - m1);
  if (d2 < d1) months -= 1;
  return Math.max(0, months);
}

/** Day key `n` months after `key` (clamped to month end). */
function addMonths(key: string, n: number) {
  const [y, m, d] = key.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

const half = (n: number) => Math.round(n * 2) / 2;

/**
 * Entitlement of a policy for an employee in a year, as of `asOfKey`
 * (today for the current year, Dec 31 for past years).
 */
export function entitlementFor(
  policy: LeavePolicy,
  emp: { joiningDate: Date; gender: string | null; terminationDate?: Date | null },
  year: number,
  opts: { asOfKey?: string; hajjUsedBefore?: boolean } = {},
): { entitled: number; eligible: boolean; note?: string } {
  if (policy.gender && emp.gender && policy.gender !== String(emp.gender).toUpperCase()) return { entitled: 0, eligible: false, note: `Only for ${policy.gender.toLowerCase()} employees` };
  if (policy.gender && !emp.gender) return { entitled: 0, eligible: false, note: 'Gender not set on the employee record' };
  const today = todayKey();
  const yearEnd = `${year}-12-31`;
  const yearStart = `${year}-01-01`;
  let asOf = opts.asOfKey ?? (yearEnd < today ? yearEnd : today);
  if (emp.terminationDate && keyOfStored(emp.terminationDate) < asOf) asOf = keyOfStored(emp.terminationDate);
  const joined = keyOfStored(emp.joiningDate);
  if (joined > yearEnd) return { entitled: 0, eligible: false, note: 'Joins after this year' };
  const service = monthsBetween(joined, asOf);
  if (isUnlimited(policy)) return { entitled: 0, eligible: true };

  if (policy.code === 'ANNUAL' || (policy.accrual === 'MONTHLY')) {
    const isAnnual = policy.code === 'ANNUAL';
    if (service < policy.minServiceMonths) return { entitled: 0, eligible: false, note: `Accrues after ${policy.minServiceMonths} months of service` };
    // Walk each completed service month that ends inside the year.
    let total = 0;
    for (let k = 1; k <= service; k++) {
      const monthEnd = addMonths(joined, k);
      if (monthEnd < yearStart || monthEnd > asOf) continue;
      total += isAnnual ? (k <= 12 ? 2 : policy.daysPerYear / 12) : policy.daysPerYear / 12;
    }
    return { entitled: round2(Math.min(policy.daysPerYear, total)), eligible: true };
  }

  if (service < policy.minServiceMonths) return { entitled: 0, eligible: false, note: `Needs ${policy.minServiceMonths} months of service` };
  if (policy.accrual === 'YEARLY') {
    const start = joined > yearStart ? joined : yearStart;
    const months = Math.min(12, monthsBetween(start, yearEnd) + 1);
    return { entitled: half((policy.daysPerYear * months) / 12), eligible: true };
  }
  // NONE: fixed allowance (per event / per year).
  if (policy.code === 'HAJJ' && opts.hajjUsedBefore) return { entitled: 0, eligible: false, note: 'Hajj leave was already used' };
  return { entitled: policy.daysPerYear, eligible: true };
}

/* ─── Day counting ───────────────────────────────────────────── */

export async function countLeaveDays(
  employeeId: string, startKey: string, endKey: string,
  opts: { halfDay?: boolean; policyCode?: string; db?: Db; shift?: any } = {},
) {
  if (endKey < startKey) throw new HttpError(400, 'endDate must not be before startDate');
  const all = daysBetween(startKey, endKey, 400);
  if (CALENDAR_DAY_POLICIES.includes(String(opts.policyCode || '').toUpperCase())) {
    return { days: opts.halfDay ? 0.5 : all.length, dayKeys: all, calendarDays: all.length };
  }
  const db = opts.db || prisma;
  let shift = opts.shift;
  if (shift === undefined) {
    const emp = await db.employee.findUnique({ where: { id: employeeId }, include: { shift: true } });
    shift = emp?.shift ?? (await getDefaultShift());
  }
  const holidays = await holidaySet(startKey, endKey);
  const dayKeys = all.filter((k) => isWorkDay(shift, k) && !holidays.has(k));
  const days = opts.halfDay ? (dayKeys.length ? 0.5 : 0) : dayKeys.length;
  return { days, dayKeys, calendarDays: all.length };
}

/** Days of one leave falling inside `year`. */
async function leaveDaysInYear(l: { employeeId: string; startDate: Date; endDate: Date; halfDay: boolean; leaveType: string }, year: number, db: Db, shift?: any) {
  const s = keyOfStored(l.startDate);
  const e = keyOfStored(l.endDate);
  const from = s < `${year}-01-01` ? `${year}-01-01` : s;
  const to = e > `${year}-12-31` ? `${year}-12-31` : e;
  if (to < from) return 0;
  return (await countLeaveDays(l.employeeId, from, to, { halfDay: l.halfDay, policyCode: l.leaveType, db, shift })).days;
}

/* ─── Balances ───────────────────────────────────────────────── */

async function hajjUsed(employeeId: string, beforeYear: number, db: Db) {
  return (await db.leave.count({ where: { employeeId, leaveType: 'HAJJ', status: 'APPROVED', startDate: { lt: dayDate(`${beforeYear}-01-01`) } } })) > 0;
}

/** Sum of APPROVED (or PENDING) days of a policy in a year. */
async function sumDays(employeeId: string, year: number, code: string, status: 'APPROVED' | 'PENDING', db: Db, shift?: any) {
  const leaves = await db.leave.findMany({
    where: { employeeId, leaveType: code, status, startDate: { lte: dayDate(`${year}-12-31`) }, endDate: { gte: dayDate(`${year}-01-01`) } },
  });
  let total = 0;
  for (const l of leaves) total += await leaveDaysInYear(l, year, db, shift);
  return round2(total);
}

/**
 * Creates (or refreshes the entitlement of) the balance rows of a year.
 * `taken` is recomputed from approved leave; `adjusted` is never touched.
 */
export async function ensureBalances(opts: { employeeIds?: string[]; year?: number; db?: Db } = {}) {
  const db = opts.db || prisma;
  const year = opts.year ?? Number(todayKey().slice(0, 4));
  const [policies, employees] = await Promise.all([
    db.leavePolicy.findMany({ where: { isActive: true } }),
    db.employee.findMany({
      where: opts.employeeIds ? { id: { in: opts.employeeIds } } : { status: { in: ['ACTIVE', 'ON_LEAVE'] } },
      select: { id: true, joiningDate: true, gender: true, terminationDate: true, leaveBalances: { where: { year: { in: [year, year - 1] } } } },
    }),
  ]);
  let created = 0;
  let updated = 0;
  for (const emp of employees) {
    const used = policies.some((p) => p.code === 'HAJJ') ? await hajjUsed(emp.id, year, db) : false;
    for (const p of policies) {
      const ent = entitlementFor(p, emp, year, { hajjUsedBefore: used });
      const row = emp.leaveBalances.find((b) => b.year === year && b.policyCode === p.code);
      if (!row) {
        if (!ent.eligible && !ent.entitled && !isUnlimited(p)) {
          // Still create the row so the table shows it (0 / not eligible) — only for paid leave everyone sees.
          if (p.gender) continue;
        }
        const prev = emp.leaveBalances.find((b) => b.year === year - 1 && b.policyCode === p.code);
        const carried = prev && p.carryForwardMax > 0
          ? Math.min(p.carryForwardMax, Math.max(0, prev.entitled + prev.carried + prev.adjusted - prev.taken)) : 0;
        const taken = await sumDays(emp.id, year, p.code, 'APPROVED', db);
        try {
          await db.leaveBalance.create({ data: { employeeId: emp.id, year, policyCode: p.code, entitled: ent.entitled, carried: round2(carried), taken } });
          created++;
        } catch (e: any) { if (e?.code !== 'P2002') throw e; }
      } else if (Math.abs(row.entitled - ent.entitled) > 0.001) {
        await db.leaveBalance.update({ where: { id: row.id }, data: { entitled: ent.entitled } });
        updated++;
      }
    }
  }
  return { created, updated };
}

/** Recomputes `taken` for one employee/policy across the years a leave touches. */
async function refreshTaken(employeeId: string, code: string, years: number[], db: Db) {
  for (const year of Array.from(new Set(years))) {
    await ensureBalances({ employeeIds: [employeeId], year, db });
    const taken = await sumDays(employeeId, year, code, 'APPROVED', db);
    await db.leaveBalance.updateMany({ where: { employeeId, year, policyCode: code }, data: { taken } });
  }
}

export interface BalanceRow {
  policyCode: string; name: string; color: string | null; paid: boolean; unlimited: boolean;
  entitled: number; carried: number; adjusted: number; taken: number; pending: number; remaining: number; available: number;
  eligible: boolean; note?: string;
}

export async function getBalances(employeeId: string, year?: number): Promise<BalanceRow[]> {
  const y = year ?? Number(todayKey().slice(0, 4));
  const emp = await prisma.employee.findUnique({ where: { id: employeeId }, include: { shift: true } });
  if (!emp) throw new HttpError(404, 'Employee not found');
  await ensureBalances({ employeeIds: [employeeId], year: y });
  const [policies, rows, used] = await Promise.all([
    prisma.leavePolicy.findMany({ where: { isActive: true }, orderBy: [{ paid: 'desc' }, { name: 'asc' }] }),
    prisma.leaveBalance.findMany({ where: { employeeId, year: y } }),
    hajjUsed(employeeId, y, prisma),
  ]);
  const shift = emp.shift ?? (await getDefaultShift());
  const out: BalanceRow[] = [];
  for (const p of policies) {
    const r = rows.find((b) => b.policyCode === p.code);
    const ent = entitlementFor(p, emp, y, { hajjUsedBefore: used });
    if (!r && p.gender && !ent.eligible) continue;
    const pending = await sumDays(employeeId, y, p.code, 'PENDING', prisma, shift);
    const entitled = r?.entitled ?? ent.entitled;
    const carried = r?.carried ?? 0;
    const adjusted = r?.adjusted ?? 0;
    const taken = r?.taken ?? 0;
    const remaining = round2(entitled + carried + adjusted - taken);
    out.push({
      policyCode: p.code, name: p.name, color: p.color, paid: p.paid, unlimited: isUnlimited(p),
      entitled, carried, adjusted, taken, pending, remaining, available: round2(remaining - pending),
      eligible: ent.eligible, note: ent.note,
    });
  }
  return out;
}

export async function adjustBalance(employeeId: string, year: number, policyCode: string, delta: number, reason: string, actor?: LogActor | null) {
  if (!Number.isFinite(delta) || delta === 0) throw new HttpError(400, 'delta must be a non-zero number');
  if (Math.abs(delta) > 366) throw new HttpError(400, 'delta is too large');
  if (!reason || !String(reason).trim()) throw new HttpError(400, 'A reason is required');
  const policy = await policyByCode(policyCode);
  await ensureBalances({ employeeIds: [employeeId], year });
  const row = await prisma.leaveBalance.upsert({
    where: { employeeId_year_policyCode: { employeeId, year, policyCode: policy.code } },
    update: { adjusted: { increment: delta } },
    create: { employeeId, year, policyCode: policy.code, adjusted: delta },
  });
  await logEmployee({
    employeeId, category: 'LEAVE', action: 'balance_adjusted',
    title: `${policy.name} ${year} balance ${delta > 0 ? 'increased' : 'reduced'} by ${Math.abs(delta)} day${Math.abs(delta) === 1 ? '' : 's'}`,
    details: String(reason).slice(0, 500),
    changes: [{ field: 'adjusted', label: 'Adjustment', from: round2(row.adjusted - delta), to: row.adjusted }],
    ref: { type: 'LEAVE_BALANCE', id: row.id }, actor,
  });
  return row;
}

/* ─── Requests ───────────────────────────────────────────────── */

export interface LeaveInput {
  leaveType: string;
  startDate: unknown;
  endDate?: unknown;
  halfDay?: boolean;
  reason?: string | null;
  notes?: string | null;
  attachment?: string | null;
}

async function overlapping(employeeId: string, startKey: string, endKey: string, excludeId?: string, db: Db = prisma) {
  return db.leave.findMany({
    where: {
      employeeId, status: { in: ['PENDING', 'APPROVED'] },
      startDate: { lte: dayDate(endKey) }, endDate: { gte: dayDate(startKey) },
      ...(excludeId && { NOT: { id: excludeId } }),
    },
  });
}

/** Colleagues (same department, or same client site) off on any of the days. */
async function teamOff(employeeId: string, startKey: string, endKey: string) {
  const emp = await prisma.employee.findUnique({ where: { id: employeeId }, include: { shift: true, outsourcings: true } });
  if (!emp) return [];
  const client = clientOn(emp as any, startKey);
  const or: Prisma.EmployeeWhereInput[] = [];
  if (emp.department) or.push({ department: emp.department });
  if (client?.id) or.push({ clientId: client.id }, { outsourcings: { some: { clientId: client.id, isActive: true } } });
  if (!or.length) return [];
  const leaves = await prisma.leave.findMany({
    where: {
      employeeId: { not: employeeId }, status: { in: ['PENDING', 'APPROVED'] },
      startDate: { lte: dayDate(endKey) }, endDate: { gte: dayDate(startKey) },
      employee: { OR: or },
    },
    include: { employee: { select: { id: true, firstName: true, lastName: true, employeeId: true, department: true } } },
    take: 50,
  });
  return leaves.map((l) => ({
    leaveId: l.id, employeeId: l.employee.id, name: fullName(l.employee), department: l.employee.department,
    leaveType: l.leaveType, status: l.status, startDate: keyOfStored(l.startDate), endDate: keyOfStored(l.endDate),
  }));
}

function parseLeaveDates(input: LeaveInput) {
  const startKey = parseDayKey(input.startDate, 'startDate');
  const endKey = input.halfDay ? startKey : parseDayKey(input.endDate ?? input.startDate, 'endDate');
  if (endKey < startKey) throw new HttpError(400, 'endDate must not be before startDate');
  if (daysBetween(startKey, endKey, 400).length > 366) throw new HttpError(400, 'A leave cannot be longer than a year');
  return { startKey, endKey };
}

export async function checkLeave(employeeId: string, input: LeaveInput, excludeId?: string) {
  const emp = await prisma.employee.findUnique({ where: { id: employeeId }, include: { shift: true } });
  if (!emp) throw new HttpError(404, 'Employee not found');
  const policy = await policyByCode(input.leaveType);
  const { startKey, endKey } = parseLeaveDates(input);
  const shift = emp.shift ?? (await getDefaultShift());
  const counted = await countLeaveDays(employeeId, startKey, endKey, { halfDay: !!input.halfDay, policyCode: policy.code, shift });
  const year = Number(startKey.slice(0, 4));
  const balances = await getBalances(employeeId, year);
  const bal = balances.find((b) => b.policyCode === policy.code) ?? null;
  const own = await overlapping(employeeId, startKey, endKey, excludeId);
  const team = await teamOff(employeeId, startKey, endKey);
  const warnings: string[] = [];
  const ent = entitlementFor(policy, emp, year, { hajjUsedBefore: await hajjUsed(employeeId, year, prisma) });
  if (!policy.isActive) warnings.push('This leave type is inactive');
  if (!ent.eligible && ent.note) warnings.push(ent.note);
  if (counted.days <= 0) warnings.push('No working days in the selected range');
  // Exclude this request's own pending days when re-checking an existing request.
  let available = bal ? bal.available : 0;
  if (excludeId && bal) {
    const self = await prisma.leave.findUnique({ where: { id: excludeId } });
    if (self?.status === 'PENDING' && self.leaveType === policy.code) available = round2(available + (await leaveDaysInYear(self, year, prisma, shift)));
  }
  const insufficient = !isUnlimited(policy) && counted.days > available + 0.001;
  if (insufficient) warnings.push(`Insufficient ${policy.name.toLowerCase()} balance: ${available} day(s) available, ${counted.days} requested`);
  if (policy.requiresDocument && !input.attachment) warnings.push('A supporting document is required for this leave type');
  if (own.length) warnings.push('Overlaps an existing leave request of this employee');
  if (team.length) warnings.push(`${team.length} colleague(s) are off on some of these days`);
  if (policy.code === 'SICK' && bal) {
    const after = bal.taken + counted.days;
    if (after > 45) warnings.push('Sick days beyond 45 this year are unpaid');
    else if (after > 15) warnings.push('Sick days beyond 15 this year are paid at half pay');
  }
  return {
    policy: { code: policy.code, name: policy.name, paid: policy.paid, requiresDocument: policy.requiresDocument, unlimited: isUnlimited(policy) },
    startDate: startKey, endDate: endKey, halfDay: !!input.halfDay,
    days: counted.days, calendarDays: counted.calendarDays, workingDays: counted.dayKeys,
    balance: bal, available, insufficient, eligible: ent.eligible,
    overlaps: own.map((l) => ({ id: l.id, leaveType: l.leaveType, status: l.status, startDate: keyOfStored(l.startDate), endDate: keyOfStored(l.endDate) })),
    teamOff: team, warnings,
  };
}

const leaveVars = (l: { leaveType: string; startDate: Date; endDate: Date; days: number; halfDay: boolean; status: string; reason?: string | null; rejectReason?: string | null }, policyName?: string) => ({
  leaveType: policyName || l.leaveType, startDate: fmtDay(l.startDate), endDate: fmtDay(l.endDate),
  days: l.halfDay ? 0.5 : l.days, status: l.status.toLowerCase(), reason: l.rejectReason || l.reason || '',
});

async function emitLeave(trigger: 'LEAVE_REQUESTED' | 'LEAVE_DECIDED', leaveId: string) {
  const l = await prisma.leave.findUnique({ where: { id: leaveId }, include: { employee: true } });
  if (!l) return;
  const policy = await prisma.leavePolicy.findUnique({ where: { code: l.leaveType } });
  void emitAutomation(trigger, { type: 'EMPLOYEE', id: l.employeeId, email: l.employee.email, name: fullName(l.employee) },
    { ...leaveVars(l, policy?.name), firstName: l.employee.firstName, employeeName: fullName(l.employee), employeeId: l.employee.employeeId },
    { dedupeKey: `${trigger}:${l.id}:${l.status}` });
}

/**
 * Creates a leave request. Staff may pass `override` to skip the balance check and
 * `autoApprove` to approve in the same step. Overlaps with the employee's own
 * pending/approved leave are always rejected (409).
 */
export async function requestLeave(
  employeeId: string,
  input: LeaveInput,
  actor?: LogActor | null,
  opts: { source?: 'ADMIN' | 'PORTAL'; override?: boolean; autoApprove?: boolean } = {},
) {
  const check = await checkLeave(employeeId, input);
  if (check.overlaps.length) throw new HttpError(409, 'This employee already has leave on some of these days', { overlaps: check.overlaps });
  if (check.days <= 0) throw new HttpError(400, 'The selected dates contain no working days');
  if (!check.eligible && !opts.override) throw new HttpError(422, check.warnings[0] || 'Not eligible for this leave type', { check });
  if (check.insufficient && !opts.override) throw new HttpError(422, check.warnings.find((w) => w.startsWith('Insufficient')) || 'Insufficient balance', { check });
  const leave = await prisma.leave.create({
    data: {
      employeeId, leaveType: check.policy.code,
      startDate: dayDate(check.startDate), endDate: dayDate(check.endDate),
      days: Math.max(1, Math.ceil(check.days)), halfDay: check.halfDay,
      reason: input.reason ? String(input.reason).slice(0, 2000) : null,
      notes: input.notes ? String(input.notes).slice(0, 2000) : null,
      attachment: input.attachment ? String(input.attachment).slice(0, 500) : null,
      source: opts.source || 'ADMIN',
    },
  });
  await logEmployee({
    employeeId, category: 'LEAVE', action: 'requested',
    title: `${check.policy.name} requested: ${fmtDay(check.startDate)}${check.endDate !== check.startDate ? ` – ${fmtDay(check.endDate)}` : ''} (${check.days} day${check.days === 1 ? '' : 's'})`,
    details: [input.reason, opts.override && check.insufficient ? 'Balance check overridden' : null].filter(Boolean).join(' · ') || null,
    ref: { type: 'LEAVE', id: leave.id }, actor,
  });
  void emitLeave('LEAVE_REQUESTED', leave.id);
  if (opts.autoApprove) return decideLeave(leave.id, 'APPROVED', { override: opts.override }, actor);
  return leave;
}

/** Edits a pending request (dates/type/reason). */
export async function updateLeave(id: string, input: Partial<LeaveInput>, actor?: LogActor | null, opts: { override?: boolean } = {}) {
  const cur = await prisma.leave.findUnique({ where: { id } });
  if (!cur) throw new HttpError(404, 'Leave not found');
  if (cur.status !== 'PENDING') throw new HttpError(400, 'Only pending requests can be edited');
  const merged: LeaveInput = {
    leaveType: input.leaveType ?? cur.leaveType,
    startDate: input.startDate ?? keyOfStored(cur.startDate),
    endDate: input.endDate ?? keyOfStored(cur.endDate),
    halfDay: input.halfDay ?? cur.halfDay,
    reason: input.reason !== undefined ? input.reason : cur.reason,
    notes: input.notes !== undefined ? input.notes : cur.notes,
    attachment: input.attachment !== undefined ? input.attachment : cur.attachment,
  };
  const check = await checkLeave(cur.employeeId, merged, id);
  if (check.overlaps.length) throw new HttpError(409, 'This employee already has leave on some of these days');
  if (check.insufficient && !opts.override) throw new HttpError(422, 'Insufficient balance', { check });
  const leave = await prisma.leave.update({
    where: { id },
    data: {
      leaveType: check.policy.code, startDate: dayDate(check.startDate), endDate: dayDate(check.endDate),
      days: Math.max(1, Math.ceil(check.days)), halfDay: check.halfDay,
      reason: merged.reason ?? null, notes: merged.notes ?? null, attachment: merged.attachment ?? null,
    },
  });
  await logEmployee({ employeeId: cur.employeeId, category: 'LEAVE', action: 'updated', title: `${check.policy.name} request updated (${check.days} days)`, ref: { type: 'LEAVE', id }, actor });
  return leave;
}

const yearsOf = (l: { startDate: Date; endDate: Date }) => {
  const a = l.startDate.getUTCFullYear();
  const b = l.endDate.getUTCFullYear();
  return a === b ? [a] : [a, b];
};

export async function decideLeave(
  id: string, decision: 'APPROVED' | 'REJECTED',
  opts: { reason?: string | null; override?: boolean } = {},
  actor?: LogActor | null,
) {
  const cur = await prisma.leave.findUnique({ where: { id }, include: { employee: true } });
  if (!cur) throw new HttpError(404, 'Leave not found');
  if (decision === 'REJECTED' && !(opts.reason && String(opts.reason).trim())) throw new HttpError(400, 'A reason is required to reject');
  if (decision === 'APPROVED' && cur.status !== 'PENDING') throw new HttpError(400, `Only pending requests can be approved (this one is ${cur.status.toLowerCase()})`);
  if (decision === 'REJECTED' && !['PENDING', 'APPROVED'].includes(cur.status)) throw new HttpError(400, `This request is already ${cur.status.toLowerCase()}`);
  if (decision === 'APPROVED') {
    const check = await checkLeave(cur.employeeId, { leaveType: cur.leaveType, startDate: cur.startDate, endDate: cur.endDate, halfDay: cur.halfDay, attachment: cur.attachment }, id);
    if (check.overlaps.some((o) => o.status === 'APPROVED')) throw new HttpError(409, 'Overlaps an approved leave of this employee');
    if (check.insufficient && !opts.override) throw new HttpError(422, check.warnings.find((w) => w.startsWith('Insufficient')) || 'Insufficient balance', { check });
  }
  const policy = await prisma.leavePolicy.findUnique({ where: { code: cur.leaveType } });
  const wasApproved = cur.status === 'APPROVED';
  const leave = await prisma.$transaction(async (tx) => {
    const saved = await tx.leave.update({
      where: { id },
      data: decision === 'APPROVED'
        ? { status: 'APPROVED', approvedBy: actor?.name || null, approvedAt: new Date(), rejectReason: null }
        : { status: 'REJECTED', rejectReason: String(opts.reason).slice(0, 1000), approvedBy: actor?.name || null, approvedAt: new Date() },
    });
    await refreshTaken(cur.employeeId, cur.leaveType, yearsOf(cur), tx);
    if (decision === 'APPROVED') await markLeaveAttendance(saved, tx);
    else if (wasApproved) await clearLeaveAttendance(saved, tx);
    return saved;
  }, TX);
  const name = policy?.name || cur.leaveType;
  await logEmployee({
    employeeId: cur.employeeId, category: 'LEAVE', action: decision === 'APPROVED' ? 'approved' : 'rejected',
    title: `${name} ${decision === 'APPROVED' ? 'approved' : 'rejected'}: ${fmtDay(cur.startDate)}${cur.endDate.getTime() !== cur.startDate.getTime() ? ` – ${fmtDay(cur.endDate)}` : ''}`,
    details: [opts.reason, opts.override ? 'Balance check overridden' : null].filter(Boolean).join(' · ') || null,
    ref: { type: 'LEAVE', id }, actor,
  });
  void emitLeave('LEAVE_DECIDED', id);
  return leave;
}

export async function cancelLeave(id: string, actor?: LogActor | null, opts: { reason?: string | null; employeeId?: string } = {}) {
  const cur = await prisma.leave.findUnique({ where: { id } });
  if (!cur) throw new HttpError(404, 'Leave not found');
  if (opts.employeeId && cur.employeeId !== opts.employeeId) throw new HttpError(404, 'Leave not found');
  if (!['PENDING', 'APPROVED'].includes(cur.status)) throw new HttpError(400, `This request is already ${cur.status.toLowerCase()}`);
  if (opts.employeeId && cur.status === 'APPROVED' && keyOfStored(cur.startDate) <= todayKey()) {
    throw new HttpError(400, 'Approved leave that has started can only be cancelled by HR');
  }
  const leave = await prisma.$transaction(async (tx) => {
    const saved = await tx.leave.update({ where: { id }, data: { status: 'CANCELLED', notes: opts.reason ? `${cur.notes ? cur.notes + '\n' : ''}Cancelled: ${opts.reason}` : cur.notes } });
    if (cur.status === 'APPROVED') {
      await refreshTaken(cur.employeeId, cur.leaveType, yearsOf(cur), tx);
      await clearLeaveAttendance(saved, tx);
    }
    return saved;
  }, TX);
  await logEmployee({
    employeeId: cur.employeeId, category: 'LEAVE', action: 'cancelled',
    title: `${cur.leaveType} leave cancelled: ${fmtDay(cur.startDate)}${cur.endDate.getTime() !== cur.startDate.getTime() ? ` – ${fmtDay(cur.endDate)}` : ''}`,
    details: opts.reason || null, ref: { type: 'LEAVE', id }, actor,
  });
  if (cur.status === 'APPROVED') void emitLeave('LEAVE_DECIDED', id);
  return leave;
}

/* ─── Lists / calendar / table ───────────────────────────────── */

export async function listLeaves(q: { employeeId?: string; status?: string; leaveType?: string; from?: string; to?: string; search?: string; department?: string }) {
  const where: Prisma.LeaveWhereInput = {};
  if (q.employeeId) where.employeeId = q.employeeId;
  if (q.status) {
    // One status, or a comma-separated list (the admin "Rejected / cancelled" card asks for both).
    const statuses = q.status.split(',').map((s) => s.trim()).filter(Boolean);
    if (!statuses.length || statuses.some((s) => !['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'].includes(s))) throw new HttpError(400, 'Invalid status');
    where.status = statuses.length === 1 ? (statuses[0] as any) : { in: statuses as any };
  }
  if (q.leaveType) where.leaveType = q.leaveType;
  if (q.from) where.endDate = { gte: dayDate(parseDayKey(q.from, 'from')) };
  if (q.to) where.startDate = { lte: dayDate(parseDayKey(q.to, 'to')) };
  const empWhere: Prisma.EmployeeWhereInput = {};
  if (q.department) empWhere.department = q.department;
  if (q.search) {
    empWhere.OR = [
      { firstName: { contains: q.search, mode: 'insensitive' } },
      { lastName: { contains: q.search, mode: 'insensitive' } },
      { employeeId: { contains: q.search, mode: 'insensitive' } },
    ];
  }
  if (Object.keys(empWhere).length) where.employee = empWhere;
  const leaves = await prisma.leave.findMany({
    where, orderBy: [{ status: 'asc' }, { startDate: 'desc' }], take: 1000,
    include: { employee: { select: { id: true, firstName: true, lastName: true, employeeId: true, department: true, designation: true, photo: true } } },
  });
  const policies = await prisma.leavePolicy.findMany();
  const byCode = new Map(policies.map((p) => [p.code, p]));
  return leaves.map((l) => ({
    ...l,
    startDay: keyOfStored(l.startDate), endDay: keyOfStored(l.endDate),
    effectiveDays: l.halfDay ? 0.5 : l.days,
    policyName: byCode.get(l.leaveType)?.name || l.leaveType,
    color: byCode.get(l.leaveType)?.color || null,
    paid: byCode.get(l.leaveType)?.paid ?? true,
  }));
}

export async function leaveCalendar(year: number, month: number, q: { department?: string; leaveType?: string; includePending?: boolean } = {}) {
  const { from, to } = monthRange(year, month);
  const leaves = await listLeaves({ from, to, department: q.department, leaveType: q.leaveType });
  const shown = leaves.filter((l) => l.status === 'APPROVED' || (q.includePending !== false && l.status === 'PENDING'));
  const holidays = await holidaySet(from, to);
  return {
    year, month, from, to,
    days: daysBetween(from, to),
    holidays: Array.from(holidays.entries()).map(([date, name]) => ({ date, name })),
    leaves: shown.map((l) => ({
      id: l.id, employeeId: l.employeeId, name: fullName(l.employee), employeeCode: l.employee.employeeId, department: l.employee.department,
      leaveType: l.leaveType, policyName: l.policyName, color: l.color, status: l.status, halfDay: l.halfDay,
      startDate: l.startDay, endDate: l.endDay, days: l.effectiveDays,
    })),
  };
}

export async function balancesTable(year: number, q: { search?: string; department?: string; employeeId?: string } = {}) {
  await ensureBalances({ year, ...(q.employeeId && { employeeIds: [q.employeeId] }) });
  const where: Prisma.EmployeeWhereInput = q.employeeId ? { id: q.employeeId } : { status: { in: ['ACTIVE', 'ON_LEAVE'] } };
  if (q.department) where.department = q.department;
  if (q.search) where.OR = [
    { firstName: { contains: q.search, mode: 'insensitive' } },
    { lastName: { contains: q.search, mode: 'insensitive' } },
    { employeeId: { contains: q.search, mode: 'insensitive' } },
  ];
  const [employees, policies, pending] = await Promise.all([
    prisma.employee.findMany({
      where, orderBy: [{ firstName: 'asc' }],
      select: { id: true, employeeId: true, firstName: true, lastName: true, department: true, designation: true, joiningDate: true, gender: true, leaveBalances: { where: { year } } },
      take: 1000,
    }),
    prisma.leavePolicy.findMany({ where: { isActive: true }, orderBy: [{ paid: 'desc' }, { name: 'asc' }] }),
    prisma.leave.groupBy({ by: ['employeeId', 'leaveType'], where: { status: 'PENDING', startDate: { lte: dayDate(`${year}-12-31`) }, endDate: { gte: dayDate(`${year}-01-01`) } }, _sum: { days: true } }),
  ]);
  const pend = new Map(pending.map((p) => [`${p.employeeId}|${p.leaveType}`, p._sum.days || 0]));
  return {
    year,
    policies: policies.map((p) => ({ code: p.code, name: p.name, color: p.color, paid: p.paid, unlimited: isUnlimited(p) })),
    rows: employees.map((e) => ({
      employee: { id: e.id, employeeId: e.employeeId, name: fullName(e), department: e.department, designation: e.designation, joiningDate: keyOfStored(e.joiningDate) },
      balances: Object.fromEntries(e.leaveBalances.map((b) => [b.policyCode, {
        id: b.id, entitled: b.entitled, carried: b.carried, adjusted: b.adjusted, taken: b.taken,
        pending: pend.get(`${e.id}|${b.policyCode}`) || 0,
        remaining: round2(b.entitled + b.carried + b.adjusted - b.taken),
      }])),
    })),
  };
}

/** Approved leave days of unpaid policies in a date range (payroll deductions). */
export async function unpaidLeaveDays(employeeId: string, fromKey: string, toKey: string, db: Db = prisma) {
  const unpaid = await db.leavePolicy.findMany({ where: { paid: false }, select: { code: true } });
  if (!unpaid.length) return { days: 0, leaves: [] as { id: string; leaveType: string; days: number }[] };
  const leaves = await db.leave.findMany({
    where: { employeeId, status: 'APPROVED', leaveType: { in: unpaid.map((p) => p.code) }, startDate: { lte: dayDate(toKey) }, endDate: { gte: dayDate(fromKey) } },
  });
  let days = 0;
  const out = [];
  for (const l of leaves) {
    const s = keyOfStored(l.startDate) < fromKey ? fromKey : keyOfStored(l.startDate);
    const e = keyOfStored(l.endDate) > toKey ? toKey : keyOfStored(l.endDate);
    const d = (await countLeaveDays(employeeId, s, e, { halfDay: l.halfDay, policyCode: l.leaveType, db })).days;
    days += d;
    out.push({ id: l.id, leaveType: l.leaveType, days: d });
  }
  return { days: round2(days), leaves: out };
}
