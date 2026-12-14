/**
 * Shifts API (permission module `attendance`).
 *
 *   GET    /api/shifts            ?includeInactive=true
 *   POST   /api/shifts            create
 *   PUT    /api/shifts/:id        update
 *   DELETE /api/shifts/:id        delete (employees fall back to the default shift)
 *   POST   /api/shifts/assign     { employeeIds, shiftId | null }
 *   POST   /api/shifts/seed       creates the standard shifts (idempotent)
 *   GET    /api/shifts/employees  employees with their shift (for bulk assignment)
 */
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { body, handler, json, query } from '../http';
import { staffActor } from '../hr/employeeLog';
import { assignShift, createShift, deleteShift, listShifts, seedDefaultShifts, updateShift } from '../hr/shifts';

export const list = handler(async (req) => {
  await requirePermission(req, 'attendance', 'view', ['employees', 'view']);
  return json(await listShifts({ includeInactive: query(req).includeInactive === 'true' }));
});

export const create = handler(async (req) => {
  await requirePermission(req, 'attendance', 'edit');
  return json(await createShift(await body(req)), 201);
});

export const update = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'attendance', 'edit');
  return json(await updateShift(params.id, await body(req)));
});

export const remove = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'attendance', 'edit');
  await deleteShift(params.id);
  return json({ message: 'Shift deleted' });
});

export const assign = handler(async (req) => {
  const user = await requirePermission(req, 'attendance', 'edit', ['employees', 'edit']);
  const { employeeIds, shiftId } = (await body(req)) || {};
  return json(await assignShift(employeeIds, shiftId || null, staffActor(user)));
});

export const seed = handler(async (req) => {
  await requirePermission(req, 'attendance', 'edit');
  return json(await seedDefaultShifts());
});

export const employees = handler(async (req) => {
  await requirePermission(req, 'attendance', 'view', ['employees', 'view']);
  const q = query(req);
  const rows = await prisma.employee.findMany({
    where: {
      status: { in: ['ACTIVE', 'ON_LEAVE'] },
      ...(q.shiftId === 'none' ? { shiftId: null } : q.shiftId ? { shiftId: q.shiftId } : {}),
      ...(q.department && { department: q.department }),
      ...(q.search && { OR: [
        { firstName: { contains: q.search, mode: 'insensitive' as const } },
        { lastName: { contains: q.search, mode: 'insensitive' as const } },
        { employeeId: { contains: q.search, mode: 'insensitive' as const } },
      ] }),
    },
    select: { id: true, employeeId: true, firstName: true, lastName: true, designation: true, department: true, shiftId: true, shift: { select: { id: true, name: true } } },
    orderBy: [{ firstName: 'asc' }],
    take: 2000,
  });
  return json(rows);
});
