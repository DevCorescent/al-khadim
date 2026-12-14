/**
 * Leave API — thin wrappers around src/server/hr/leave.ts.
 *
 *   GET    /api/leave                     ?employeeId&status&leaveType&from&to&search&department
 *   POST   /api/leave                     { employeeId, leaveType, startDate, endDate, halfDay?, reason?, attachment?, override?, autoApprove? }
 *   PUT    /api/leave/:id                 edit a pending request (legacy: { status } approves / rejects / cancels)
 *   DELETE /api/leave/:id                 delete a pending / rejected / cancelled request
 *   POST   /api/leave/:id/approve         { override? }
 *   POST   /api/leave/:id/reject          { reason* }
 *   POST   /api/leave/:id/cancel          { reason? }
 *   POST   /api/leave/check               preview: days, balance, overlaps, colleagues off, warnings
 *   GET    /api/leave/balances            ?year&employeeId (one employee: detailed rows) | table for all
 *   POST   /api/leave/balances/adjust     { employeeId, year, policyCode, delta, reason }
 *   GET    /api/leave/calendar            ?month&year&department&leaveType&includePending
 *   GET    /api/leave/holidays            ?year
 *   PUT    /api/leave/holidays            { holidays: [{ date, name }] }
 */
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { HttpError, body, handler, json, query } from '../http';
import { staffActor } from '../hr/employeeLog';
import {
  adjustBalance, balancesTable, cancelLeave, checkLeave, decideLeave, getBalances, leaveCalendar, listLeaves, requestLeave, updateLeave,
} from '../hr/leave';
import { getHolidays, saveHolidays } from '../hr/holidays';
import { parseMonthYear, todayKey } from '../hr/timeUtil';

const yearOf = (v: any) => {
  const y = v ? Number(v) : Number(todayKey().slice(0, 4));
  if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new HttpError(400, 'year is invalid');
  return y;
};

export const list = handler(async (req) => {
  await requirePermission(req, 'leave', 'view');
  const q = query(req);
  return json(await listLeaves(q));
});

export const create = handler(async (req) => {
  const user = await requirePermission(req, 'leave', 'approve', ['employees', 'edit']);
  const input = (await body(req)) || {};
  if (!input.employeeId) throw new HttpError(400, 'employeeId is required');
  if (!input.leaveType) throw new HttpError(400, 'leaveType is required');
  const leave = await requestLeave(input.employeeId, input, staffActor(user), {
    source: 'ADMIN', override: !!input.override, autoApprove: !!input.autoApprove,
  });
  return json(leave, 201);
});

export const check = handler(async (req) => {
  await requirePermission(req, 'leave', 'view');
  const input = (await body(req)) || {};
  if (!input.employeeId || !input.leaveType || !input.startDate) throw new HttpError(400, 'employeeId, leaveType and startDate are required');
  return json(await checkLeave(input.employeeId, input, input.excludeId || undefined));
});

export const update = handler<{ id: string }>(async (req, { params }) => {
  const input = (await body(req)) || {};
  const user = await requirePermission(req, 'leave', input.status === 'REJECTED' ? 'reject' : 'approve');
  if (input.status !== undefined && input.status !== null && !['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'].includes(input.status)) {
    throw new HttpError(400, 'status must be APPROVED, REJECTED or CANCELLED');
  }
  const actor = staffActor(user);
  if (input.status === 'APPROVED') return json(await decideLeave(params.id, 'APPROVED', { override: !!input.override }, actor));
  if (input.status === 'REJECTED') return json(await decideLeave(params.id, 'REJECTED', { reason: input.rejectReason || input.reason || input.notes }, actor));
  if (input.status === 'CANCELLED') return json(await cancelLeave(params.id, actor, { reason: input.reason }));
  const { status: _s, ...rest } = input;
  return json(await updateLeave(params.id, rest, actor, { override: !!input.override }));
});

export const approve = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'leave', 'approve');
  const { override, reason } = (await body(req)) || {};
  return json(await decideLeave(params.id, 'APPROVED', { override: !!override, reason }, staffActor(user)));
});

export const reject = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'leave', 'reject');
  const { reason } = (await body(req)) || {};
  return json(await decideLeave(params.id, 'REJECTED', { reason }, staffActor(user)));
});

export const cancel = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'leave', 'approve');
  const { reason } = (await body(req)) || {};
  return json(await cancelLeave(params.id, staffActor(user), { reason }));
});

export const remove = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'leave', 'approve');
  const leave = await prisma.leave.findUnique({ where: { id: params.id } });
  if (!leave) return json({ error: 'Leave not found' }, 404);
  if (leave.status === 'APPROVED') return json({ error: 'Cancel an approved leave instead of deleting it' }, 400);
  await prisma.leave.delete({ where: { id: params.id } });
  return json({ message: 'Leave deleted' });
});

export const balances = handler(async (req) => {
  await requirePermission(req, 'leave', 'view');
  const q = query(req);
  const year = yearOf(q.year);
  if (q.employeeId && q.detail !== 'table') return json({ year, employeeId: q.employeeId, balances: await getBalances(String(q.employeeId), year) });
  return json(await balancesTable(year, { search: q.search, department: q.department, employeeId: q.employeeId }));
});

export const adjust = handler(async (req) => {
  const user = await requirePermission(req, 'leave', 'approve');
  const { employeeId, year, policyCode, delta, reason } = (await body(req)) || {};
  if (!employeeId || !policyCode) throw new HttpError(400, 'employeeId and policyCode are required');
  return json(await adjustBalance(String(employeeId), yearOf(year), String(policyCode), Number(delta), String(reason || ''), staffActor(user)));
});

export const calendar = handler(async (req) => {
  await requirePermission(req, 'leave', 'view');
  const q = query(req);
  const { month, year } = parseMonthYear(q);
  return json(await leaveCalendar(year, month, { department: q.department, leaveType: q.leaveType, includePending: q.includePending !== 'false' }));
});

export const holidays = handler(async (req) => {
  await requirePermission(req, 'leave', 'view', ['attendance', 'view']);
  const q = query(req);
  return json(await getHolidays(q.year ? yearOf(q.year) : undefined));
});

export const saveHolidayList = handler(async (req) => {
  const user = await requirePermission(req, 'leave', 'approve', ['attendance', 'edit']);
  const { holidays: list } = (await body(req)) || {};
  return json(await saveHolidays(list, user.id));
});
