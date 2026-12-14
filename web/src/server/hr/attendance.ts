/**
 * Attendance engine & service.
 *
 * Service API (used by admin controllers and the Employee Self-Service portal):
 *   computeAttendance(checkIn, checkOut, shift, { dayKey, restDay })
 *       → { hoursWorked, overtime, lateMinutes, earlyLeaveMinutes, breakMinutes, status }
 *   saveAttendance(input, actor, { requireReason? })      upsert one employee-day (computes, logs)
 *   regularizeAttendance(id, input, reason, actor)          edit with a reason → regularized=true
 *   clockIn(employeeId, { lat?, lng?, source?, at? })        portal/biometric check-in (now)
 *   clockOut(employeeId, { lat?, lng?, source?, at? })       closes the open check-in (night shifts ok)
 *   getToday(employeeId)                                    → today's shift, leave, holiday, record, canClockIn/Out
 *   dailyRegister(dayKey, filters)                          → rows + KPIs for every active employee
 *   markAllPresent({ date, shiftId?, clientId?, department?, employeeIds? }, actor)
 *   monthlyGrid(year, month, filters)                       → employees × days codes + totals (+ gridCsv)
 *   importAttendance(csv, { commit, source }, actor)        → preview / commit (employeeCode,date,checkIn,checkOut)
 *   markLeaveAttendance(leave, db?) / clearLeaveAttendance(leave, db?)   ON_LEAVE rows for approved leave
 *
 * Rules:
 *  - Hours = (checkOut − checkIn) − break (break is only deducted when the span is over 5 h,
 *    UAE: no more than 5 consecutive hours without a break). A checkOut before checkIn is the next day.
 *  - Late = minutes after shift start when beyond the grace period. Early leave = minutes before shift end.
 *  - Overtime = hours beyond shift.overtimeAfterHours; on a rest day / public holiday every hour is overtime.
 *  - Status: HALF_DAY when worked < half the scheduled hours, else LATE when late, else PRESENT.
 *    REMOTE / HALF_DAY sent explicitly are kept. ABSENT / ON_LEAVE / HOLIDAY / WEEKEND clear hours.
 *  - Employees without a shift use the default shift.
 */
import { prisma } from '@/lib/prisma';
import type { Attendance, Prisma } from '@/generated/prisma/client';
import { HttpError } from '../http';
import { logEmployee, diffFields, type LogActor } from './employeeLog';
import { getDefaultShift, isOvernight, isWorkDay, shiftWindow, type ShiftLike } from './shifts';
import { holidaySet } from './holidays';
import {
  DAY_MS, addDays, dayDate, dayKeyOf, daysBetween, fmtDay, fullName, keyOfStored, localHM, monthRange,
  parseClock, parseCsv, parseDayKey, round2, toCsv, todayKey, weekdayOf,
} from './timeUtil';

type Db = typeof prisma | Prisma.TransactionClient;

export const ATTENDANCE_STATUSES = ['PRESENT', 'ABSENT', 'LATE', 'HALF_DAY', 'ON_LEAVE', 'HOLIDAY', 'WEEKEND', 'REMOTE'] as const;
export const ATTENDANCE_SOURCES = ['MANUAL', 'PORTAL', 'IMPORT', 'BIOMETRIC'] as const;
const OFF_STATUSES = ['ABSENT', 'ON_LEAVE', 'HOLIDAY', 'WEEKEND'];
const WORKED_STATUSES = ['PRESENT', 'LATE', 'HALF_DAY', 'REMOTE'];

/** Grid codes. */
export const STATUS_CODE: Record<string, string> = {
  PRESENT: 'P', LATE: 'L', HALF_DAY: 'H', REMOTE: 'R', ABSENT: 'A', ON_LEAVE: 'LV', HOLIDAY: 'HO', WEEKEND: 'W',
};

export function normaliseStatus(v: unknown): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const s = String(v).trim().toUpperCase().replace(/[\s-]+/g, '_');
  const mapped = s === 'LEAVE' ? 'ON_LEAVE' : s === 'HALF' ? 'HALF_DAY' : s === 'WFH' ? 'REMOTE' : s;
  if (!(ATTENDANCE_STATUSES as readonly string[]).includes(mapped)) throw new HttpError(400, `Invalid status "${v}"`);
  return mapped;
}

/* ─── The engine ─────────────────────────────────────────────── */

export interface Computed {
  hoursWorked: number | null;
  overtime: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  breakMinutes: number;
  status: string;
}

export function computeAttendance(
  checkIn: Date | null | undefined,
  checkOut: Date | null | undefined,
  shift: ShiftLike | null,
  opts: { dayKey: string; restDay?: boolean },
): Computed {
  if (!checkIn) return { hoursWorked: null, overtime: 0, lateMinutes: 0, earlyLeaveMinutes: 0, breakMinutes: 0, status: 'ABSENT' };
  const restDay = !!opts.restDay;
  let lateMinutes = 0;
  let earlyLeaveMinutes = 0;
  let scheduled = 8;
  let win: ReturnType<typeof shiftWindow> | null = null;
  if (shift) {
    win = shiftWindow(shift, opts.dayKey);
    scheduled = win.scheduledHours;
    if (!restDay) {
      const late = Math.floor((checkIn.getTime() - win.start.getTime()) / 60_000);
      if (late > (shift.graceMinutes || 0)) lateMinutes = late;
    }
  }
  if (!checkOut) {
    return { hoursWorked: null, overtime: 0, lateMinutes, earlyLeaveMinutes: 0, breakMinutes: 0, status: lateMinutes ? 'LATE' : 'PRESENT' };
  }
  let out = checkOut;
  while (out <= checkIn) out = new Date(out.getTime() + DAY_MS);
  const spanH = (out.getTime() - checkIn.getTime()) / 3_600_000;
  const breakMinutes = spanH > 5 ? Math.min(shift?.breakMinutes ?? 60, Math.round(spanH * 60)) : 0;
  const hoursWorked = round2(Math.max(0, spanH - breakMinutes / 60));
  if (win && !restDay) {
    const early = Math.floor((win.end.getTime() - out.getTime()) / 60_000);
    if (early > 0) earlyLeaveMinutes = early;
  }
  const otAfter = shift?.overtimeAfterHours ?? 8;
  const overtime = round2(restDay ? hoursWorked : Math.max(0, hoursWorked - otAfter));
  let status = 'PRESENT';
  if (!restDay && hoursWorked < scheduled / 2) status = 'HALF_DAY';
  else if (lateMinutes) status = 'LATE';
  return { hoursWorked, overtime, lateMinutes, earlyLeaveMinutes, breakMinutes, status };
}

/* ─── Context loading ────────────────────────────────────────── */

const employeeInclude = {
  shift: true,
  outsourcings: {
    select: { id: true, clientId: true, clientName: true, siteLocation: true, startDate: true, endDate: true, isActive: true, designation: true },
    orderBy: { startDate: 'desc' as const },
  },
} satisfies Prisma.EmployeeInclude;

type EmpWithCtx = Prisma.EmployeeGetPayload<{ include: typeof employeeInclude }>;

/** The assignment (outsourcing) an employee works on that day, if any. */
export function assignmentOn(emp: { outsourcings: EmpWithCtx['outsourcings'] }, key: string) {
  return emp.outsourcings.find((o) => {
    const s = keyOfStored(o.startDate);
    const e = o.endDate ? keyOfStored(o.endDate) : null;
    return s <= key && (!e || e >= key) && (o.isActive || e);
  }) || null;
}

/** Client (site) of an employee on a day: the assignment's client, else the employee's clientId. */
export function clientOn(emp: EmpWithCtx, key: string) {
  const a = assignmentOn(emp, key);
  if (a) return { id: a.clientId || null, name: a.clientName, site: a.siteLocation || null, assignmentId: a.id };
  return emp.clientId ? { id: emp.clientId, name: null as string | null, site: null as string | null, assignmentId: null as string | null } : null;
}

function leaveCovers(l: { startDate: Date; endDate: Date }, key: string) {
  return keyOfStored(l.startDate) <= key && keyOfStored(l.endDate) >= key;
}

const ACTIVE_EMP = { in: ['ACTIVE', 'ON_LEAVE'] as any };

interface Filters { clientId?: string; department?: string; shiftId?: string; search?: string; employeeId?: string; employmentType?: string }

function matches(emp: EmpWithCtx, shiftId: string | null, client: ReturnType<typeof clientOn>, f: Filters) {
  if (f.employeeId && emp.id !== f.employeeId) return false;
  if (f.clientId && client?.id !== f.clientId) return false;
  if (f.department && (emp.department || '').toLowerCase() !== f.department.toLowerCase()) return false;
  if (f.shiftId && shiftId !== f.shiftId) return false;
  if (f.employmentType && emp.employmentType !== f.employmentType) return false;
  if (f.search) {
    const s = f.search.toLowerCase();
    if (!`${emp.firstName} ${emp.lastName} ${emp.employeeId} ${emp.designation}`.toLowerCase().includes(s)) return false;
  }
  return true;
}

export function withTimes<T extends { checkIn: Date | null; checkOut: Date | null; date: Date }>(r: T) {
  return { ...r, day: keyOfStored(r.date), inTime: localHM(r.checkIn), outTime: localHM(r.checkOut) };
}

async function clientNames(ids: (string | null | undefined)[]) {
  const unique = Array.from(new Set(ids.filter(Boolean))) as string[];
  if (!unique.length) return new Map<string, string>();
  const rows = await prisma.client.findMany({ where: { id: { in: unique } }, select: { id: true, companyName: true } });
  return new Map(rows.map((c) => [c.id, c.companyName]));
}

/* ─── Save / regularize ──────────────────────────────────────── */

export interface AttendanceInput {
  employeeId: string;
  date: unknown;
  checkIn?: unknown;
  checkOut?: unknown;
  status?: unknown;
  notes?: unknown;
  hoursWorked?: unknown;
  overtime?: unknown;
  source?: string;
  clientId?: string | null;
  checkInLat?: number | null; checkInLng?: number | null; checkOutLat?: number | null; checkOutLng?: number | null;
  reason?: string | null;
}

const num = (v: unknown, field: string) => {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 24) throw new HttpError(400, `${field} must be between 0 and 24`);
  return n;
};

/**
 * Builds the stored fields for one employee-day from the merged inputs.
 * `restDay` = not a work day of the shift, or a public holiday.
 */
function buildRecord(p: {
  key: string; shift: ShiftLike | null; restDay: boolean; existing: Attendance | null;
  checkIn: Date | null | undefined; checkOut: Date | null | undefined; status?: string;
  hoursWorked?: number | null; overtime?: number | null;
}) {
  const checkIn = p.checkIn !== undefined ? p.checkIn : p.existing?.checkIn ?? null;
  const checkOut = p.checkOut !== undefined ? p.checkOut : p.existing?.checkOut ?? null;
  if (checkOut && !checkIn) throw new HttpError(400, 'checkOut needs a checkIn');
  const out: any = { checkIn, checkOut };

  if (p.status && OFF_STATUSES.includes(p.status) && !checkIn) {
    return { ...out, status: p.status, hoursWorked: p.status === 'ABSENT' ? 0 : null, overtime: 0, lateMinutes: 0, earlyLeaveMinutes: 0, breakMinutes: 0 };
  }
  if (checkIn) {
    const c = computeAttendance(checkIn, checkOut, p.shift, { dayKey: p.key, restDay: p.restDay });
    let status = c.status;
    if (p.status === 'REMOTE' || p.status === 'HALF_DAY') status = p.status;
    return {
      ...out, ...c, status,
      ...(p.hoursWorked != null && { hoursWorked: p.hoursWorked }),
      ...(p.overtime != null && { overtime: p.overtime }),
    };
  }
  // No clock times: manual hours (or a plain "present").
  const hours = p.hoursWorked !== undefined ? p.hoursWorked : p.existing?.hoursWorked ?? null;
  const otAfter = p.shift?.overtimeAfterHours ?? 8;
  const overtime = p.overtime != null ? p.overtime : hours != null ? round2(p.restDay ? hours : Math.max(0, hours - otAfter)) : 0;
  return {
    ...out, status: p.status || (p.existing && !OFF_STATUSES.includes(p.existing.status) ? p.existing.status : 'PRESENT'),
    hoursWorked: hours, overtime, lateMinutes: 0, earlyLeaveMinutes: 0, breakMinutes: 0,
  };
}

const LOG_LABELS = {
  status: 'Status', inTime: 'Check-in', outTime: 'Check-out', hoursWorked: 'Hours', overtime: 'Overtime', notes: 'Notes',
};

function describe(r: { status: string; inTime?: string | null; outTime?: string | null; hoursWorked?: number | null }) {
  const times = r.inTime ? ` ${r.inTime}${r.outTime ? `–${r.outTime}` : ''}` : '';
  const hrs = r.hoursWorked ? ` (${r.hoursWorked}h)` : '';
  return `${r.status.replace('_', ' ').toLowerCase()}${times}${hrs}`;
}

/** Upserts one employee-day. Pass `reason` to record it as a regularization. */
export async function saveAttendance(
  input: AttendanceInput,
  actor?: LogActor | null,
  opts: { requireReason?: boolean; db?: Db; log?: boolean } = {},
) {
  const db = opts.db || prisma;
  if (!input?.employeeId) throw new HttpError(400, 'employeeId is required');
  const key = parseDayKey(input.date);
  const emp = await db.employee.findUnique({ where: { id: input.employeeId }, include: employeeInclude });
  if (!emp) throw new HttpError(404, 'Employee not found');
  const shift = emp.shift ?? (await getDefaultShift());
  const holidays = await holidaySet(key, key);
  const restDay = !isWorkDay(shift, key) || holidays.has(key);
  const existing = await db.attendance.findUnique({ where: { employeeId_date: { employeeId: emp.id, date: dayDate(key) } } });
  const reason = input.reason ? String(input.reason).trim().slice(0, 500) : '';
  if (opts.requireReason && !reason) throw new HttpError(400, 'A reason is required to regularize attendance');

  const status = normaliseStatus(input.status);
  const built = buildRecord({
    key, shift, restDay, existing,
    checkIn: parseClock(input.checkIn, key, 'checkIn'),
    checkOut: parseClock(input.checkOut, key, 'checkOut'),
    status, hoursWorked: num(input.hoursWorked, 'hoursWorked'), overtime: num(input.overtime, 'overtime'),
  });
  const client = clientOn(emp, key);
  const data: any = {
    ...built,
    shiftId: shift?.id ?? null,
    clientId: input.clientId !== undefined ? input.clientId : existing?.clientId ?? client?.id ?? null,
  };
  if (input.notes !== undefined) data.notes = input.notes ? String(input.notes).slice(0, 1000) : null;
  if (input.source && (ATTENDANCE_SOURCES as readonly string[]).includes(input.source)) data.source = input.source;
  for (const k of ['checkInLat', 'checkInLng', 'checkOutLat', 'checkOutLng'] as const) if (input[k] !== undefined) data[k] = input[k];
  if (reason) {
    data.regularized = true;
    data.regularizeReason = reason;
    data.approvedById = actor?.type === 'STAFF' ? actor.id ?? null : null;
  }

  const saved = await db.attendance.upsert({
    where: { employeeId_date: { employeeId: emp.id, date: dayDate(key) } },
    update: data,
    create: { employeeId: emp.id, date: dayDate(key), ...data },
  });
  const after = withTimes(saved);
  if (opts.log !== false) {
    const before = existing ? withTimes(existing) : null;
    const changes = before ? diffFields(before, after, LOG_LABELS) : [];
    if (!before || changes.length || reason) {
      await logEmployee({
        employeeId: emp.id, category: 'ATTENDANCE',
        action: reason ? 'regularized' : before ? 'updated' : 'marked',
        title: `${reason ? 'Attendance regularized' : before ? 'Attendance updated' : 'Attendance marked'} for ${fmtDay(key)}: ${describe(after)}`,
        details: reason || null, changes, ref: { type: 'ATTENDANCE', id: saved.id }, actor,
      }, db);
    }
  }
  return after;
}

export async function regularizeAttendance(id: string, input: Omit<AttendanceInput, 'employeeId' | 'date'>, reason: string, actor?: LogActor | null) {
  const existing = await prisma.attendance.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, 'Attendance record not found');
  return saveAttendance({ ...input, employeeId: existing.employeeId, date: keyOfStored(existing.date), reason }, actor, { requireReason: true });
}

/* ─── Clock in / out (portal, kiosks) ────────────────────────── */

export interface ClockInput { lat?: number | null; lng?: number | null; source?: string; at?: Date; notes?: string }

async function openRecord(employeeId: string, at: Date) {
  return prisma.attendance.findFirst({
    where: { employeeId, checkIn: { not: null, gte: new Date(at.getTime() - 20 * 3_600_000), lte: at }, checkOut: null },
    orderBy: { checkIn: 'desc' },
  });
}

export async function clockIn(employeeId: string, input: ClockInput = {}) {
  const at = input.at ?? new Date();
  const key = dayKeyOf(at);
  const existing = await prisma.attendance.findUnique({ where: { employeeId_date: { employeeId, date: dayDate(key) } } });
  if (existing?.checkIn) throw new HttpError(409, 'Already checked in today');
  const onLeave = await prisma.leave.findFirst({
    where: { employeeId, status: 'APPROVED', halfDay: false, startDate: { lte: dayDate(key) }, endDate: { gte: dayDate(key) } },
  });
  if (onLeave) throw new HttpError(409, `You are on approved ${onLeave.leaveType.toLowerCase()} leave today`);
  return saveAttendance({
    employeeId, date: key, checkIn: at, source: input.source || 'PORTAL',
    checkInLat: input.lat ?? null, checkInLng: input.lng ?? null,
    ...(input.notes !== undefined && { notes: input.notes }),
  }, { type: input.source === 'BIOMETRIC' ? 'SYSTEM' : 'EMPLOYEE', id: employeeId });
}

export async function clockOut(employeeId: string, input: ClockInput = {}) {
  const at = input.at ?? new Date();
  const open = await openRecord(employeeId, at);
  if (!open) throw new HttpError(409, 'No open check-in to close');
  return saveAttendance({
    employeeId, date: keyOfStored(open.date), checkOut: at,
    checkOutLat: input.lat ?? null, checkOutLng: input.lng ?? null,
    ...(input.notes !== undefined && { notes: input.notes }),
  }, { type: input.source === 'BIOMETRIC' ? 'SYSTEM' : 'EMPLOYEE', id: employeeId });
}

export async function getToday(employeeId: string) {
  const now = new Date();
  const key = dayKeyOf(now);
  const emp = await prisma.employee.findUnique({ where: { id: employeeId }, include: employeeInclude });
  if (!emp) throw new HttpError(404, 'Employee not found');
  const shift = emp.shift ?? (await getDefaultShift());
  const [holidays, record, open, leave] = await Promise.all([
    holidaySet(key, key),
    prisma.attendance.findUnique({ where: { employeeId_date: { employeeId, date: dayDate(key) } } }),
    openRecord(employeeId, now),
    prisma.leave.findFirst({ where: { employeeId, status: 'APPROVED', startDate: { lte: dayDate(key) }, endDate: { gte: dayDate(key) } } }),
  ]);
  const win = shift ? shiftWindow(shift, key) : null;
  const shown = record ?? open;
  return {
    date: key,
    shift: shift ? { id: shift.id, name: shift.name, startTime: shift.startTime, endTime: shift.endTime, breakMinutes: shift.breakMinutes, overnight: isOvernight(shift) } : null,
    shiftStart: win?.start ?? null,
    shiftEnd: win?.end ?? null,
    isWorkDay: isWorkDay(shift, key) && !holidays.has(key),
    holiday: holidays.get(key) ?? null,
    leave: leave ? { id: leave.id, leaveType: leave.leaveType, halfDay: leave.halfDay } : null,
    attendance: shown ? withTimes(shown) : null,
    canClockIn: !record?.checkIn && !open && !(leave && !leave.halfDay),
    canClockOut: !!open,
    client: clientOn(emp, key),
  };
}

/* ─── Daily register ─────────────────────────────────────────── */

export async function dailyRegister(key: string, filters: Filters = {}) {
  const day = dayDate(key);
  const [employees, defShift, holidays] = await Promise.all([
    prisma.employee.findMany({
      where: { OR: [{ status: ACTIVE_EMP }, { attendances: { some: { date: day } } }], joiningDate: { lte: new Date(day.getTime() + DAY_MS) } },
      include: { ...employeeInclude, attendances: { where: { date: day } } },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    }),
    getDefaultShift(),
    holidaySet(key, key),
  ]);
  const leaves = await prisma.leave.findMany({
    where: { employeeId: { in: employees.map((e) => e.id) }, status: 'APPROVED', startDate: { lte: day }, endDate: { gte: day } },
  });
  const leaveBy = new Map(leaves.map((l) => [l.employeeId, l]));
  const names = await clientNames(employees.map((e) => clientOn(e, key)?.id));
  const holiday = holidays.get(key) ?? null;

  const rows = [];
  for (const emp of employees) {
    const shift = emp.shift ?? defShift;
    const client = clientOn(emp, key);
    if (!matches(emp, shift?.id ?? null, client, filters)) continue;
    const att = emp.attendances[0] ?? null;
    const leave = leaveBy.get(emp.id) ?? null;
    const workDay = isWorkDay(shift, key) && !holiday;
    const status = att?.status
      ?? (leave && !leave.halfDay ? 'ON_LEAVE' : holiday ? 'HOLIDAY' : !isWorkDay(shift, key) ? 'WEEKEND' : 'NOT_MARKED');
    rows.push({
      employee: { id: emp.id, employeeId: emp.employeeId, name: fullName(emp), designation: emp.designation, department: emp.department, photo: emp.photo, employmentType: emp.employmentType },
      shift: shift ? { id: shift.id, name: shift.name, startTime: shift.startTime, endTime: shift.endTime } : null,
      client: client ? { ...client, name: client.name || (client.id ? names.get(client.id) ?? null : null) } : null,
      attendance: att ? withTimes(att) : null,
      leave: leave ? { id: leave.id, leaveType: leave.leaveType, halfDay: leave.halfDay } : null,
      workDay,
      status,
    });
  }
  const count = (fn: (r: (typeof rows)[number]) => boolean) => rows.filter(fn).length;
  const kpis = {
    total: rows.length,
    present: count((r) => WORKED_STATUSES.includes(r.status)),
    late: count((r) => r.status === 'LATE'),
    halfDay: count((r) => r.status === 'HALF_DAY'),
    absent: count((r) => r.status === 'ABSENT'),
    onLeave: count((r) => r.status === 'ON_LEAVE'),
    notMarked: count((r) => r.status === 'NOT_MARKED'),
    off: count((r) => r.status === 'WEEKEND' || r.status === 'HOLIDAY'),
    overtimeHours: round2(rows.reduce((s, r) => s + (r.attendance?.overtime || 0), 0)),
  };
  return { date: key, weekday: weekdayOf(key), holiday, isFuture: key > todayKey(), kpis, rows };
}

/** Marks every unmarked employee (matching the filters) present for their full shift. */
export async function markAllPresent(input: { date: unknown; shiftId?: string; clientId?: string; department?: string; employeeIds?: string[] }, actor?: LogActor | null) {
  const key = parseDayKey(input.date);
  if (key > todayKey()) throw new HttpError(400, 'Cannot mark attendance for a future date');
  const reg = await dailyRegister(key, { shiftId: input.shiftId, clientId: input.clientId, department: input.department });
  const wanted = input.employeeIds?.length ? new Set(input.employeeIds) : null;
  const targets = reg.rows.filter((r) => r.status === 'NOT_MARKED' && (!wanted || wanted.has(r.employee.id)));
  let marked = 0;
  for (const r of targets) {
    await saveAttendance({
      employeeId: r.employee.id, date: key,
      checkIn: r.shift?.startTime ?? '09:00', checkOut: r.shift?.endTime ?? '18:00',
      source: 'MANUAL', notes: 'Bulk marked present',
    }, actor);
    marked++;
  }
  return { marked, skipped: reg.rows.length - marked };
}

/* ─── Monthly grid ───────────────────────────────────────────── */

export async function monthlyGrid(year: number, month: number, filters: Filters = {}) {
  const { from, to } = monthRange(year, month);
  const fromD = dayDate(from);
  const toD = dayDate(to);
  const [employees, defShift, holidays] = await Promise.all([
    prisma.employee.findMany({
      where: {
        OR: [{ status: ACTIVE_EMP }, { attendances: { some: { date: { gte: fromD, lte: toD } } } }],
        joiningDate: { lte: new Date(toD.getTime() + DAY_MS) },
      },
      include: { ...employeeInclude, attendances: { where: { date: { gte: fromD, lte: toD } } } },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    }),
    getDefaultShift(),
    holidaySet(from, to),
  ]);
  const leaves = await prisma.leave.findMany({
    where: { employeeId: { in: employees.map((e) => e.id) }, status: 'APPROVED', startDate: { lte: toD }, endDate: { gte: fromD } },
  });
  const today = todayKey();
  const days = daysBetween(from, to).map((k) => ({ key: k, day: Number(k.slice(8)), weekday: weekdayOf(k), holiday: holidays.get(k) ?? null }));
  const names = await clientNames(employees.map((e) => clientOn(e, to)?.id));

  const rows = [];
  for (const emp of employees) {
    const shift = emp.shift ?? defShift;
    const client = clientOn(emp, to > today ? today : to) ?? clientOn(emp, from);
    if (!matches(emp, shift?.id ?? null, client, filters)) continue;
    const byDay = new Map(emp.attendances.map((a) => [keyOfStored(a.date), a]));
    const empLeaves = leaves.filter((l) => l.employeeId === emp.id);
    const joined = keyOfStored(emp.joiningDate);
    const cells: Record<string, { code: string; status: string; hours?: number | null; overtime?: number | null; lateMinutes?: number; regularized?: boolean; id?: string } | null> = {};
    const t = { present: 0, late: 0, halfDays: 0, absent: 0, leave: 0, unmarked: 0, hours: 0, overtime: 0, remote: 0 };
    for (const d of days) {
      const a = byDay.get(d.key);
      if (a) {
        cells[d.key] = { code: STATUS_CODE[a.status] || a.status.slice(0, 2), status: a.status, hours: a.hoursWorked, overtime: a.overtime, lateMinutes: a.lateMinutes, regularized: a.regularized, id: a.id };
        if (a.status === 'PRESENT' || a.status === 'LATE' || a.status === 'REMOTE') t.present += 1;
        if (a.status === 'HALF_DAY') { t.present += 0.5; t.halfDays += 1; }
        if (a.status === 'LATE') t.late += 1;
        if (a.status === 'REMOTE') t.remote += 1;
        if (a.status === 'ABSENT') t.absent += 1;
        if (a.status === 'ON_LEAVE') t.leave += 1;
        t.hours += a.hoursWorked || 0;
        t.overtime += a.overtime || 0;
        continue;
      }
      const lv = empLeaves.find((l) => leaveCovers(l, d.key));
      if (d.key < joined) cells[d.key] = null;
      else if (lv && !lv.halfDay && isWorkDay(shift, d.key) && !d.holiday) { cells[d.key] = { code: 'LV', status: 'ON_LEAVE' }; t.leave += 1; }
      else if (d.holiday) cells[d.key] = { code: 'HO', status: 'HOLIDAY' };
      else if (!isWorkDay(shift, d.key)) cells[d.key] = { code: 'W', status: 'WEEKEND' };
      else if (d.key <= today) { cells[d.key] = { code: '', status: 'NOT_MARKED' }; if (d.key < today) t.unmarked += 1; }
      else cells[d.key] = null;
    }
    rows.push({
      employee: { id: emp.id, employeeId: emp.employeeId, name: fullName(emp), designation: emp.designation, department: emp.department },
      shift: shift ? { id: shift.id, name: shift.name } : null,
      client: client ? { ...client, name: client.name || (client.id ? names.get(client.id) ?? null : null) } : null,
      cells,
      totals: { ...t, hours: round2(t.hours), overtime: round2(t.overtime) },
    });
  }
  return { year, month, from, to, days, rows, legend: STATUS_CODE };
}

export function gridCsv(grid: Awaited<ReturnType<typeof monthlyGrid>>): string {
  const header = ['Employee ID', 'Name', 'Client', 'Shift', ...grid.days.map((d) => String(d.day)), 'Days present', 'Late', 'Half days', 'Absent', 'Leave', 'Unmarked', 'Hours', 'OT hours'];
  const rows = grid.rows.map((r) => [
    r.employee.employeeId, r.employee.name, r.client?.name || '', r.shift?.name || '',
    ...grid.days.map((d) => r.cells[d.key]?.code || ''),
    r.totals.present, r.totals.late, r.totals.halfDays, r.totals.absent, r.totals.leave, r.totals.unmarked, r.totals.hours, r.totals.overtime,
  ]);
  return toCsv([header, ...rows]);
}

/* ─── CSV import (biometric export) ──────────────────────────── */

const COLS: Record<string, string[]> = {
  employeeCode: ['employeecode', 'employee_code', 'empcode', 'emp_code', 'employeeid', 'employee_id', 'empid', 'emp_id', 'code', 'employee', 'staffid', 'id'],
  date: ['date', 'day', 'attendancedate', 'attendance_date', 'workdate'],
  checkIn: ['checkin', 'check_in', 'in', 'intime', 'in_time', 'timein', 'time_in', 'punchin', 'clockin', 'firstin'],
  checkOut: ['checkout', 'check_out', 'out', 'outtime', 'out_time', 'timeout', 'time_out', 'punchout', 'clockout', 'lastout'],
  status: ['status'],
  notes: ['notes', 'remarks', 'note'],
};
const MAX_IMPORT = 5000;

export async function importAttendance(csv: string, opts: { commit?: boolean; source?: string } = {}, actor?: LogActor | null) {
  const table = parseCsv(csv);
  if (!table.length) throw new HttpError(400, 'The file is empty');
  const norm = (s: string) => s.trim().toLowerCase().replace(/[\s.-]+/g, '');
  const head = table[0].map(norm);
  const index: Record<string, number> = {};
  const hasHeader = head.some((h) => COLS.employeeCode.includes(h) || COLS.date.includes(h));
  if (hasHeader) {
    for (const [col, aliases] of Object.entries(COLS)) {
      const i = head.findIndex((h) => aliases.includes(h));
      if (i >= 0) index[col] = i;
    }
    if (index.employeeCode === undefined || index.date === undefined) throw new HttpError(400, 'The header must include employeeCode and date columns');
  } else Object.assign(index, { employeeCode: 0, date: 1, checkIn: 2, checkOut: 3 });
  const body = hasHeader ? table.slice(1) : table;
  if (body.length > MAX_IMPORT) throw new HttpError(400, `At most ${MAX_IMPORT} rows per import`);

  const source = opts.source === 'IMPORT' ? 'IMPORT' : 'BIOMETRIC';
  const cell = (r: string[], c: string) => (index[c] !== undefined ? (r[index[c]] ?? '').trim() : '');
  const codes = Array.from(new Set(body.map((r) => cell(r, 'employeeCode')).filter(Boolean)));
  const emps = await prisma.employee.findMany({ where: { employeeId: { in: codes } }, include: { shift: true } });
  const byCode = new Map(emps.map((e) => [e.employeeId.toLowerCase(), e]));
  for (const e of emps) byCode.set(e.employeeId, e);
  const defShift = await getDefaultShift();

  // Merge several punches of the same employee-day: earliest in, latest out.
  type Row = { line: number; employeeCode: string; date: string; checkIn: string | null; checkOut: string | null; status?: string; notes?: string; error?: string; employeeId?: string; employeeName?: string };
  const merged = new Map<string, Row>();
  const rows: Row[] = [];
  body.forEach((r, i) => {
    const line = i + (hasHeader ? 2 : 1);
    const row: Row = { line, employeeCode: cell(r, 'employeeCode'), date: cell(r, 'date'), checkIn: cell(r, 'checkIn') || null, checkOut: cell(r, 'checkOut') || null };
    if (cell(r, 'status')) row.status = cell(r, 'status');
    if (cell(r, 'notes')) row.notes = cell(r, 'notes');
    try {
      if (!row.employeeCode) throw new Error('Missing employee code');
      const emp = byCode.get(row.employeeCode) || byCode.get(row.employeeCode.toLowerCase());
      if (!emp) throw new Error(`Unknown employee code ${row.employeeCode}`);
      row.employeeId = emp.id;
      row.employeeName = fullName(emp);
      row.date = parseDayKey(row.date);
      if (row.date > todayKey()) throw new Error('Date is in the future');
      if (row.checkIn) parseClock(row.checkIn, row.date, 'checkIn');
      if (row.checkOut) parseClock(row.checkOut, row.date, 'checkOut');
      if (row.status) row.status = normaliseStatus(row.status);
      if (!row.checkIn && !row.status) throw new Error('Needs a check-in time or a status');
      if (row.checkOut && !row.checkIn) throw new Error('Check-out without check-in');
      const k = `${emp.id}|${row.date}`;
      const prev = merged.get(k);
      if (prev) {
        const inA = prev.checkIn ? parseClock(prev.checkIn, prev.date, 'checkIn')! : null;
        const inB = row.checkIn ? parseClock(row.checkIn, row.date, 'checkIn')! : null;
        if (inB && (!inA || inB < inA)) prev.checkIn = row.checkIn;
        const outA = prev.checkOut ? parseClock(prev.checkOut, prev.date, 'checkOut')! : null;
        const outB = row.checkOut ? parseClock(row.checkOut, row.date, 'checkOut')! : null;
        if (outB && (!outA || outB > outA)) prev.checkOut = row.checkOut;
        row.error = `Merged into line ${prev.line}`;
        rows.push(row);
        return;
      }
      merged.set(k, row);
    } catch (e: any) {
      row.error = e?.message || 'Invalid row';
    }
    rows.push(row);
  });

  const valid = Array.from(merged.values());
  const preview = valid.map((r) => {
    const emp = byCode.get(r.employeeCode) || byCode.get(r.employeeCode.toLowerCase())!;
    const shift = emp.shift ?? defShift;
    const ci = r.checkIn ? parseClock(r.checkIn, r.date, 'checkIn')! : null;
    const co = r.checkOut ? parseClock(r.checkOut, r.date, 'checkOut')! : null;
    const c = ci ? computeAttendance(ci, co, shift, { dayKey: r.date, restDay: !isWorkDay(shift, r.date) }) : null;
    return { line: r.line, computed: c ? { status: r.status || c.status, hoursWorked: c.hoursWorked, overtime: c.overtime, lateMinutes: c.lateMinutes } : { status: r.status } };
  });
  const computedBy = new Map(preview.map((p) => [p.line, p.computed]));
  const out = rows.map((r) => ({ ...r, ok: !r.error, computed: computedBy.get(r.line) ?? null }));
  const summary = { total: rows.length, valid: valid.length, errors: rows.filter((r) => r.error && !r.error.startsWith('Merged')).length, merged: rows.filter((r) => r.error?.startsWith('Merged')).length };
  if (!opts.commit) return { committed: false, ...summary, rows: out };

  let imported = 0;
  const failures: { line: number; error: string }[] = [];
  const perEmp = new Map<string, number>();
  for (const r of valid) {
    try {
      await saveAttendance({ employeeId: r.employeeId!, date: r.date, checkIn: r.checkIn, checkOut: r.checkOut, status: r.status, notes: r.notes, source }, actor, { log: false });
      imported++;
      perEmp.set(r.employeeId!, (perEmp.get(r.employeeId!) || 0) + 1);
    } catch (e: any) {
      failures.push({ line: r.line, error: e?.message || 'Failed' });
    }
  }
  for (const [employeeId, n] of perEmp) {
    await logEmployee({ employeeId, category: 'ATTENDANCE', action: 'imported', title: `${n} attendance day${n === 1 ? '' : 's'} imported (${source.toLowerCase()})`, actor });
  }
  return { committed: true, ...summary, imported, failures, rows: out };
}

/* ─── Leave ↔ attendance ─────────────────────────────────────── */

/** Creates ON_LEAVE rows for the counted days of an approved leave (never over worked days). */
export async function markLeaveAttendance(
  leave: { employeeId: string; startDate: Date; endDate: Date; halfDay?: boolean; leaveType: string },
  db: Db = prisma,
) {
  if (leave.halfDay) return 0;
  const from = keyOfStored(leave.startDate);
  const to = keyOfStored(leave.endDate);
  const emp = await db.employee.findUnique({ where: { id: leave.employeeId }, include: { shift: true } });
  if (!emp) return 0;
  const shift = emp.shift ?? (await getDefaultShift());
  const holidays = await holidaySet(from, to);
  const existing = await db.attendance.findMany({ where: { employeeId: emp.id, date: { gte: dayDate(from), lte: dayDate(to) } } });
  const byDay = new Map(existing.map((a) => [keyOfStored(a.date), a]));
  let n = 0;
  for (const k of daysBetween(from, to)) {
    if (!isWorkDay(shift, k) || holidays.has(k)) continue;
    const a = byDay.get(k);
    if (a && (a.checkIn || a.status === 'ON_LEAVE')) continue;
    const data = { status: 'ON_LEAVE', hoursWorked: null, overtime: 0, lateMinutes: 0, earlyLeaveMinutes: 0, breakMinutes: 0, shiftId: shift?.id ?? null, notes: `${leave.leaveType} leave` };
    if (a) await db.attendance.update({ where: { id: a.id }, data });
    else await db.attendance.create({ data: { employeeId: emp.id, date: dayDate(k), source: 'MANUAL', ...data } });
    n++;
  }
  return n;
}

/** Removes the ON_LEAVE rows of a leave that was rejected / cancelled. */
export async function clearLeaveAttendance(leave: { employeeId: string; startDate: Date; endDate: Date }, db: Db = prisma) {
  const { count } = await db.attendance.deleteMany({
    where: { employeeId: leave.employeeId, status: 'ON_LEAVE', checkIn: null, date: { gte: leave.startDate, lte: leave.endDate } },
  });
  return count;
}

/** Plain list (legacy endpoint + employee profile deep-links). */
export async function listAttendance(q: { employeeId?: string; from?: string; to?: string; month?: number; year?: number; status?: string }) {
  const where: Prisma.AttendanceWhereInput = {};
  if (q.employeeId) where.employeeId = q.employeeId;
  if (q.month && q.year) {
    const r = monthRange(q.year, q.month);
    where.date = { gte: dayDate(r.from), lte: dayDate(r.to) };
  } else if (q.from || q.to) {
    where.date = { ...(q.from && { gte: dayDate(parseDayKey(q.from, 'from')) }), ...(q.to && { lte: dayDate(parseDayKey(q.to, 'to')) }) };
  }
  if (q.status) where.status = normaliseStatus(q.status);
  const rows = await prisma.attendance.findMany({
    where, orderBy: { date: 'desc' }, take: 5000,
    include: { employee: { select: { id: true, firstName: true, lastName: true, employeeId: true } } },
  });
  return rows.map(withTimes);
}

export { addDays };
