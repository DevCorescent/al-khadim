/**
 * Shifts — working patterns (times, break, grace, work days, overtime threshold).
 *
 * Service API:
 *   listShifts({ includeInactive })                → Shift[] with employee counts
 *   createShift(input, actor) / updateShift(id, input, actor) / deleteShift(id)
 *   assignShift(employeeIds, shiftId | null, actor) → { updated }
 *   seedDefaultShifts()                            → { created: string[] }   (idempotent)
 *   getDefaultShift()                              → Shift | null
 *   resolveShift(employee, defaultShift?)          → the employee's shift, else the default
 *   isWorkDay(shift, dayKey)                       → boolean (no shift ⇒ Mon–Fri)
 *   shiftWindow(shift, dayKey)                     → { start, end, scheduledHours, overnight }
 */
import { prisma } from '@/lib/prisma';
import type { Shift } from '@/generated/prisma/client';
import { HttpError } from '../http';
import { logEmployee, type LogActor } from './employeeLog';
import { DAY_MS, atLocal, hmToMinutes, normaliseHM, weekdayOf } from './timeUtil';

export type ShiftLike = Pick<Shift, 'startTime' | 'endTime' | 'breakMinutes' | 'graceMinutes' | 'workDays' | 'overtimeAfterHours'> & { id?: string; name?: string };

export const UAE_WORK_DAYS = [1, 2, 3, 4, 5];

export const DEFAULT_SHIFTS = [
  { name: 'General 9–6 (Mon–Fri)', startTime: '09:00', endTime: '18:00', breakMinutes: 60, graceMinutes: 10, workDays: [1, 2, 3, 4, 5], overtimeAfterHours: 8, isDefault: true },
  { name: 'Site 7–4 (Mon–Sat)', startTime: '07:00', endTime: '16:00', breakMinutes: 60, graceMinutes: 10, workDays: [1, 2, 3, 4, 5, 6], overtimeAfterHours: 8, isDefault: false },
  { name: 'Night 10pm–7am (Mon–Sat)', startTime: '22:00', endTime: '07:00', breakMinutes: 60, graceMinutes: 10, workDays: [1, 2, 3, 4, 5, 6], overtimeAfterHours: 8, isDefault: false },
];

export function isOvernight(shift: Pick<ShiftLike, 'startTime' | 'endTime'>): boolean {
  return hmToMinutes(shift.endTime) <= hmToMinutes(shift.startTime);
}

export function isWorkDay(shift: Pick<ShiftLike, 'workDays'> | null | undefined, key: string): boolean {
  const days = shift?.workDays?.length ? shift.workDays : UAE_WORK_DAYS;
  return days.includes(weekdayOf(key));
}

/** Shift start/end instants on a day (end moves to the next day for night shifts). */
export function shiftWindow(shift: ShiftLike, key: string) {
  const start = atLocal(key, shift.startTime);
  let end = atLocal(key, shift.endTime);
  const overnight = end <= start;
  if (overnight) end = new Date(end.getTime() + DAY_MS);
  const scheduledHours = Math.max(0, (end.getTime() - start.getTime()) / 3_600_000 - (shift.breakMinutes || 0) / 60);
  return { start, end, scheduledHours, overnight };
}

export async function getDefaultShift(): Promise<Shift | null> {
  return (await prisma.shift.findFirst({ where: { isDefault: true, isActive: true } }))
    ?? (await prisma.shift.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } }));
}

export function resolveShift<S extends ShiftLike>(employee: { shift?: S | null }, fallback?: S | null): S | null {
  return employee.shift ?? fallback ?? null;
}

function shiftData(input: any, partial: boolean) {
  const out: any = {};
  const has = (k: string) => input[k] !== undefined;
  if (!partial || has('name')) {
    const name = String(input.name ?? '').trim();
    if (!name) throw new HttpError(400, 'name is required');
    out.name = name.slice(0, 100);
  }
  for (const k of ['startTime', 'endTime']) {
    if (!partial || has(k)) {
      const v = normaliseHM(input[k]);
      if (!v) throw new HttpError(400, `${k} is required (HH:MM)`);
      out[k] = v;
    }
  }
  for (const [k, lo, hi] of [['breakMinutes', 0, 600], ['graceMinutes', 0, 240]] as const) {
    if (has(k)) {
      const n = Number(input[k]);
      if (!Number.isInteger(n) || n < lo || n > hi) throw new HttpError(400, `${k} must be a whole number between ${lo} and ${hi}`);
      out[k] = n;
    }
  }
  if (has('overtimeAfterHours')) {
    const n = Number(input.overtimeAfterHours);
    if (!Number.isFinite(n) || n < 0 || n > 24) throw new HttpError(400, 'overtimeAfterHours must be between 0 and 24');
    out.overtimeAfterHours = n;
  }
  if (has('workDays')) {
    const days = Array.isArray(input.workDays) ? input.workDays.map(Number) : [];
    if (!days.length || days.some((d: number) => !Number.isInteger(d) || d < 0 || d > 6)) throw new HttpError(400, 'workDays must be a list of weekdays 0 (Sun) – 6 (Sat)');
    out.workDays = Array.from(new Set<number>(days)).sort();
  }
  if (has('isDefault')) out.isDefault = !!input.isDefault;
  if (has('isActive')) out.isActive = !!input.isActive;
  return out;
}

export async function listShifts(opts: { includeInactive?: boolean } = {}) {
  const shifts = await prisma.shift.findMany({
    where: opts.includeInactive ? {} : { isActive: true },
    orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    include: { _count: { select: { employees: true } } },
  });
  return shifts.map(({ _count, ...s }) => ({ ...s, employeeCount: _count.employees, overnight: isOvernight(s) }));
}

async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e: any) {
    if (e?.code === 'P2002') throw new HttpError(409, 'A shift with this name already exists');
    if (e?.code === 'P2025') throw new HttpError(404, 'Shift not found');
    throw e;
  }
}

export async function createShift(input: any) {
  const data = shiftData(input || {}, false);
  return guard(() => prisma.$transaction(async (tx) => {
    if (data.isDefault) await tx.shift.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
    return tx.shift.create({ data });
  }));
}

export async function updateShift(id: string, input: any) {
  const data = shiftData(input || {}, true);
  return guard(() => prisma.$transaction(async (tx) => {
    if (data.isDefault) await tx.shift.updateMany({ where: { isDefault: true, NOT: { id } }, data: { isDefault: false } });
    if (data.isActive === false) data.isDefault = false;
    return tx.shift.update({ where: { id }, data });
  }));
}

/** Deletes a shift; employees on it fall back to the default shift. */
export async function deleteShift(id: string) {
  return guard(() => prisma.$transaction(async (tx) => {
    await tx.employee.updateMany({ where: { shiftId: id }, data: { shiftId: null } });
    return tx.shift.delete({ where: { id } });
  }));
}

export async function assignShift(employeeIds: string[], shiftId: string | null, actor?: LogActor | null) {
  if (!Array.isArray(employeeIds) || !employeeIds.length) throw new HttpError(400, 'employeeIds is required');
  if (employeeIds.length > 2000) throw new HttpError(400, 'Too many employees');
  const shift = shiftId ? await prisma.shift.findUnique({ where: { id: shiftId } }) : null;
  if (shiftId && !shift) throw new HttpError(404, 'Shift not found');
  const employees = await prisma.employee.findMany({ where: { id: { in: employeeIds } }, select: { id: true, shiftId: true, shift: { select: { name: true } } } });
  const changed = employees.filter((e) => e.shiftId !== shiftId);
  await prisma.employee.updateMany({ where: { id: { in: changed.map((e) => e.id) } }, data: { shiftId } });
  for (const e of changed) {
    await logEmployee({
      employeeId: e.id, category: 'ATTENDANCE', action: 'shift_assigned',
      title: shift ? `Shift set to ${shift.name}` : 'Shift cleared (uses the default shift)',
      changes: [{ field: 'shiftId', label: 'Shift', from: e.shift?.name ?? null, to: shift?.name ?? null }],
      ref: shift ? { type: 'SHIFT', id: shift.id } : null, actor,
    });
  }
  return { updated: changed.length };
}

/** Creates the three standard shifts if missing; marks one default when none is. */
export async function seedDefaultShifts() {
  const created: string[] = [];
  for (const s of DEFAULT_SHIFTS) {
    const exists = await prisma.shift.findUnique({ where: { name: s.name } });
    if (exists) continue;
    await prisma.shift.create({ data: { ...s, isDefault: false } });
    created.push(s.name);
  }
  const hasDefault = await prisma.shift.count({ where: { isDefault: true } });
  if (!hasDefault) {
    const def = DEFAULT_SHIFTS.find((s) => s.isDefault)!;
    await prisma.shift.updateMany({ where: { name: def.name }, data: { isDefault: true } });
  }
  return { created };
}
