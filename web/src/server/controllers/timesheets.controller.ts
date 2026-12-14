/**
 * Timesheets API (permission module `attendance`; billing needs `invoices:create`).
 *
 *   GET    /api/timesheets                  ?status&clientId&employeeId&from&to&search
 *   POST   /api/timesheets                  generate { employeeIds? | clientId? | all?, periodStart, periodEnd, refresh? }
 *   GET    /api/timesheets/:id              detail with the day grid
 *   PUT    /api/timesheets/:id              { entries?: [{ date, hours, overtimeHours, task, description, location }], notes? }
 *   DELETE /api/timesheets/:id              draft / rejected only
 *   POST   /api/timesheets/:id/submit
 *   POST   /api/timesheets/:id/approve
 *   POST   /api/timesheets/:id/reject       { reason* }
 *   POST   /api/timesheets/:id/reopen
 *   GET    /api/timesheets/:id/export       ?format=csv|html
 *   POST   /api/timesheets/bulk             { ids, action: submit|approve|reject, reason? }
 *   GET    /api/timesheets/billable         ?clientId&from&to  (approved, uninvoiced)
 *   POST   /api/timesheets/invoice          { timesheetIds, status?: DRAFT|SENT, issueDate?, taxRate?, subject? }
 */
import { requirePermission } from '../permissions';
import { HttpError, body, handler, json, query } from '../http';
import { staffActor } from '../hr/employeeLog';
import {
  approveTimesheet, billablePreview, createInvoiceFromTimesheets, deleteTimesheet, generateTimesheets, getTimesheet,
  listTimesheets, rejectTimesheet, reopenTimesheet, submitTimesheet, timesheetCsv, timesheetHtml, updateTimesheet,
} from '../hr/timesheets';

export const list = handler(async (req) => {
  await requirePermission(req, 'attendance', 'view', ['invoices', 'view']);
  return json(await listTimesheets(query(req)));
});

export const generate = handler(async (req) => {
  const user = await requirePermission(req, 'attendance', 'create');
  return json(await generateTimesheets((await body(req)) || {}, staffActor(user)), 201);
});

export const get = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'attendance', 'view', ['invoices', 'view']);
  return json(await getTimesheet(params.id));
});

export const update = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'attendance', 'edit');
  const { entries, notes } = (await body(req)) || {};
  await updateTimesheet(params.id, { entries, notes }, staffActor(user));
  return json(await getTimesheet(params.id));
});

export const remove = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'attendance', 'edit');
  return json(await deleteTimesheet(params.id, staffActor(user)));
});

export const submit = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'attendance', 'edit');
  return json(await submitTimesheet(null, params.id, staffActor(user)));
});

export const approve = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'attendance', 'edit', ['payroll', 'approve']);
  return json(await approveTimesheet(params.id, staffActor(user)));
});

export const reject = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'attendance', 'edit', ['payroll', 'approve']);
  const { reason } = (await body(req)) || {};
  return json(await rejectTimesheet(params.id, String(reason || ''), staffActor(user)));
});

export const reopen = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'attendance', 'edit');
  return json(await reopenTimesheet(params.id, staffActor(user)));
});

export const bulk = handler(async (req) => {
  const user = await requirePermission(req, 'attendance', 'edit');
  const { ids, action, reason } = (await body(req)) || {};
  if (!Array.isArray(ids) || !ids.length || ids.length > 500) throw new HttpError(400, 'ids must be a list of 1–500 timesheets');
  const actor = staffActor(user);
  const done: string[] = [];
  const errors: { id: string; error: string }[] = [];
  for (const id of ids) {
    try {
      if (action === 'submit') await submitTimesheet(null, id, actor);
      else if (action === 'approve') await approveTimesheet(id, actor);
      else if (action === 'reject') await rejectTimesheet(id, String(reason || ''), actor);
      else throw new HttpError(400, 'action must be submit, approve or reject');
      done.push(id);
    } catch (e: any) {
      if (e instanceof HttpError && e.message.startsWith('action must')) throw e;
      errors.push({ id, error: e?.message || 'Failed' });
    }
  }
  return json({ done: done.length, errors });
});

export const exportOne = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'attendance', 'view', ['invoices', 'view']);
  const ts = await getTimesheet(params.id);
  const name = `timesheet-${ts.employee.employeeId}-${ts.periodStartDay}`;
  if (query(req).format === 'html') return new Response(timesheetHtml(ts), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  return new Response(timesheetCsv(ts), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.csv"` } });
});

export const billable = handler(async (req) => {
  await requirePermission(req, 'invoices', 'create', ['invoices', 'view']);
  const q = query(req);
  if (!q.clientId) throw new HttpError(400, 'clientId is required');
  return json(await billablePreview(String(q.clientId), { from: q.from, to: q.to }));
});

export const invoice = handler(async (req) => {
  const user = await requirePermission(req, 'invoices', 'create');
  return json(await createInvoiceFromTimesheets((await body(req)) || {}, user), 201);
});
