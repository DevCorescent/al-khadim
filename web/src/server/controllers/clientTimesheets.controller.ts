/**
 * Company-portal timesheets: a client user sees SUBMITTED-and-later timesheets of
 * their own company's employees and approves / rejects them (actorType CLIENT).
 *
 *   GET  /api/client-auth/timesheets               ?status&from&to&search
 *   GET  /api/client-auth/timesheets/:id
 *   POST /api/client-auth/timesheets/:id/approve   { comment? }
 *   POST /api/client-auth/timesheets/:id/reject    { comment* }
 *   GET  /api/client-auth/timesheets/:id/export    ?format=csv|html
 */
import { requireApprovedClient } from '../auth';
import { body, handler, json, query } from '../http';
import { clientDecision, getTimesheet, listForClient, timesheetCsv, timesheetHtml } from '../hr/timesheets';

/** Client-safe view of a timesheet (no rates, pay or internal ids beyond what's needed). */
function forClient(ts: Awaited<ReturnType<typeof getTimesheet>>) {
  return {
    id: ts.id, status: ts.status, period: ts.period, periodStartDay: ts.periodStartDay, periodEndDay: ts.periodEndDay,
    employeeName: ts.employeeName, employeeCode: ts.employee.employeeId,
    designation: ts.assignment?.designation || ts.employee.designation, site: ts.assignment?.siteLocation || null,
    regularHours: ts.regularHours, overtimeHours: ts.overtimeHours, totalHours: ts.totalHours, daysWorked: ts.daysWorked,
    submittedAt: ts.submittedAt, clientApprovedAt: ts.clientApprovedAt, clientApprovedByName: ts.clientApprovedByName,
    approvedAt: ts.approvedAt, rejectReason: ts.rejectReason, notes: ts.notes, shift: ts.shift,
    days: ts.days.map((d) => ({ date: d.date, weekday: d.weekday, workDay: d.workDay, holiday: d.holiday, attendance: d.attendance, entry: d.entry })),
  };
}

export const list = handler(async (req) => {
  const { client } = await requireApprovedClient(req);
  return json(await listForClient(client.id, query(req)));
});

export const get = handler<{ id: string }>(async (req, { params }) => {
  const { client } = await requireApprovedClient(req);
  return json(forClient(await getTimesheet(params.id, { clientId: client.id })));
});

export const approve = handler<{ id: string }>(async (req, { params }) => {
  const { clientUser, client } = await requireApprovedClient(req);
  const { comment } = (await body(req)) || {};
  await clientDecision(params.id, { id: clientUser.id, name: clientUser.name, clientId: client.id }, 'APPROVE', comment);
  return json(forClient(await getTimesheet(params.id, { clientId: client.id })));
});

export const reject = handler<{ id: string }>(async (req, { params }) => {
  const { clientUser, client } = await requireApprovedClient(req);
  const { comment } = (await body(req)) || {};
  await clientDecision(params.id, { id: clientUser.id, name: clientUser.name, clientId: client.id }, 'REJECT', comment);
  return json(forClient(await getTimesheet(params.id, { clientId: client.id })));
});

export const exportOne = handler<{ id: string }>(async (req, { params }) => {
  const { client } = await requireApprovedClient(req);
  const ts = await getTimesheet(params.id, { clientId: client.id });
  if (query(req).format === 'html') return new Response(timesheetHtml(ts), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  return new Response(timesheetCsv(ts), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="timesheet-${ts.employee.employeeId}-${ts.periodStartDay}.csv"` },
  });
});
