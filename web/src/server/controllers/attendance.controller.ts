/**
 * Attendance API — thin wrappers around src/server/hr/attendance.ts.
 *
 *   GET    /api/attendance                    list (?employeeId&month&year | from&to, status)
 *   POST   /api/attendance                    upsert one employee-day (computed from the shift)
 *   PUT    /api/attendance/:id                edit (send `reason` to regularize)
 *   DELETE /api/attendance/:id
 *   POST   /api/attendance/:id/regularize     { checkIn, checkOut, status, notes, reason* }
 *   POST   /api/attendance/bulk               { records: [...] }   (legacy bulk upsert)
 *   GET    /api/attendance/register           ?date&clientId&department&shiftId&search
 *   POST   /api/attendance/register/mark-all  { date, shiftId?, clientId?, department?, employeeIds? }
 *   GET    /api/attendance/grid               ?month&year&clientId&department&shiftId&employeeId[&format=csv]
 *   POST   /api/attendance/import             { csv, commit?, source? }  (preview unless commit)
 *   GET    /api/attendance/lookups            shifts, clients, departments, leave policies (for filters)
 */
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { HttpError, body, handler, json, query } from '../http';
import { logEmployee, staffActor } from '../hr/employeeLog';
import {
  dailyRegister, gridCsv, importAttendance, listAttendance, markAllPresent, monthlyGrid, regularizeAttendance, saveAttendance,
} from '../hr/attendance';
import { listShifts } from '../hr/shifts';
import { fmtDay, keyOfStored, parseDayKey, parseMonthYear, todayKey } from '../hr/timeUtil';

const MAX_BULK = 1000;

const filtersOf = (q: Record<string, any>) => ({
  clientId: q.clientId || undefined, department: q.department || undefined, shiftId: q.shiftId || undefined,
  search: q.search || undefined, employeeId: q.employeeId || undefined, employmentType: q.employmentType || undefined,
});

export const list = handler(async (req) => {
  await requirePermission(req, 'attendance', 'view');
  const q = query(req);
  const month = q.month ? Number(q.month) : undefined;
  const year = q.year ? Number(q.year) : undefined;
  if (month !== undefined && !(month >= 1 && month <= 12)) return json({ error: 'month must be between 1 and 12' }, 400);
  if (year !== undefined && !(year >= 1900 && year <= 9999)) return json({ error: 'year is invalid' }, 400);
  return json(await listAttendance({ employeeId: q.employeeId, month, year, from: q.from, to: q.to, status: q.status }));
});

export const create = handler(async (req) => {
  const user = await requirePermission(req, 'attendance', 'create');
  const input = (await body(req)) || {};
  if (input.date === undefined || input.date === '') throw new HttpError(400, 'date is required');
  if (parseDayKey(input.date) > todayKey() && !['ON_LEAVE', 'HOLIDAY', 'WEEKEND'].includes(String(input.status || '').toUpperCase())) {
    throw new HttpError(400, 'Cannot mark attendance for a future date');
  }
  const record = await saveAttendance({ ...input, source: input.source || 'MANUAL' }, staffActor(user));
  return json(record, 201);
});

export const update = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'attendance', 'edit');
  const existing = await prisma.attendance.findUnique({ where: { id: params.id } });
  if (!existing) return json({ error: 'Record not found' }, 404);
  const input = (await body(req)) || {};
  const { employeeId: _e, date: _d, ...rest } = input;
  const record = await saveAttendance({ ...rest, employeeId: existing.employeeId, date: keyOfStored(existing.date) }, staffActor(user));
  return json(record);
});

export const regularize = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'attendance', 'edit');
  const { reason, employeeId: _e, date: _d, ...rest } = (await body(req)) || {};
  return json(await regularizeAttendance(params.id, rest, String(reason || ''), staffActor(user)));
});

export const remove = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'attendance', 'edit');
  const existing = await prisma.attendance.findUnique({ where: { id: params.id } });
  if (!existing) return json({ error: 'Record not found' }, 404);
  await prisma.attendance.delete({ where: { id: params.id } });
  await logEmployee({
    employeeId: existing.employeeId, category: 'ATTENDANCE', action: 'deleted',
    title: `Attendance for ${fmtDay(existing.date)} removed (was ${existing.status.toLowerCase()})`, actor: staffActor(user),
  });
  return json({ message: 'Attendance removed' });
});

export const bulk = handler(async (req) => {
  const user = await requirePermission(req, 'attendance', 'create');
  const { records } = (await body(req)) || {};
  if (!Array.isArray(records)) return json({ error: 'records must be an array' }, 400);
  if (!records.length) return json({ error: 'records must not be empty' }, 400);
  if (records.length > MAX_BULK) return json({ error: `At most ${MAX_BULK} records per import` }, 400);
  const actor = staffActor(user);
  let imported = 0;
  const errors: { index: number; error: string }[] = [];
  for (const [i, r] of records.entries()) {
    try { await saveAttendance({ ...r, source: r?.source || 'IMPORT' }, actor); imported++; }
    catch (e: any) { errors.push({ index: i, error: e?.message || 'Failed' }); }
  }
  return json({ imported, errors });
});

export const register = handler(async (req) => {
  await requirePermission(req, 'attendance', 'view');
  const q = query(req);
  const key = q.date ? parseDayKey(q.date) : todayKey();
  return json(await dailyRegister(key, filtersOf(q)));
});

export const markAll = handler(async (req) => {
  const user = await requirePermission(req, 'attendance', 'create');
  return json(await markAllPresent((await body(req)) || {}, staffActor(user)));
});

export const grid = handler(async (req) => {
  await requirePermission(req, 'attendance', 'view');
  const q = query(req);
  const { month, year } = parseMonthYear(q);
  const data = await monthlyGrid(year, month, filtersOf(q));
  if (q.format === 'csv') {
    return new Response(gridCsv(data), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="attendance-${year}-${String(month).padStart(2, '0')}.csv"`,
      },
    });
  }
  return json(data);
});

export const importCsv = handler(async (req) => {
  const user = await requirePermission(req, 'attendance', 'create');
  const { csv, commit, source } = (await body(req)) || {};
  if (typeof csv !== 'string' || !csv.trim()) throw new HttpError(400, 'csv text is required');
  if (csv.length > 2_000_000) throw new HttpError(400, 'File is too large (2 MB max)');
  return json(await importAttendance(csv, { commit: commit === true || commit === 'true', source }, staffActor(user)));
});

export const lookups = handler(async (req) => {
  await requirePermission(req, 'attendance', 'view', ['leave', 'view'], ['payroll', 'view'], ['invoices', 'view']);
  const [shifts, departments, assignmentClients, employeeClients, policies] = await Promise.all([
    listShifts(),
    prisma.employee.findMany({ where: { department: { not: null } }, distinct: ['department'], select: { department: true } }),
    prisma.outsourcing.findMany({ where: { clientId: { not: null } }, distinct: ['clientId'], select: { clientId: true } }),
    prisma.employee.findMany({ where: { clientId: { not: null } }, distinct: ['clientId'], select: { clientId: true } }),
    prisma.leavePolicy.findMany({ where: { isActive: true }, orderBy: [{ paid: 'desc' }, { name: 'asc' }], select: { code: true, name: true, color: true, paid: true, daysPerYear: true, requiresDocument: true, gender: true } }),
  ]);
  const ids = Array.from(new Set([...assignmentClients, ...employeeClients].map((c) => c.clientId).filter(Boolean))) as string[];
  const clients = ids.length ? await prisma.client.findMany({ where: { id: { in: ids } }, select: { id: true, companyName: true }, orderBy: { companyName: 'asc' } }) : [];
  return json({
    shifts: shifts.map((s) => ({ id: s.id, name: s.name, startTime: s.startTime, endTime: s.endTime, isDefault: s.isDefault, workDays: s.workDays })),
    departments: departments.map((d) => d.department).filter(Boolean).sort(),
    clients,
    policies,
    today: todayKey(),
  });
});
