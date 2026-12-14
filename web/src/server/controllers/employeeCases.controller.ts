// Employee cases: warnings, commendations, incidents, grievances, training records.
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { HttpError, handler, json, query } from '../http';
import { parseUpload } from '../upload';
import { pickFields, toDate } from '../validate';
import { deleteUpload } from '../storage';
import { diffFields, logEmployee, staffActor } from '../hr/employeeLog';
import { fullName, humanize } from '../hr/employees';

export const CASE_TYPES = ['WARNING', 'COMMENDATION', 'INCIDENT', 'GRIEVANCE', 'TRAINING'];
const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH'];
const CASE_STATUSES = ['OPEN', 'RESOLVED', 'CLOSED'];
const FIELDS = ['type', 'severity', 'title', 'description', 'date', 'status', 'resolution'];
const LABELS: Record<string, string> = {
  type: 'Type', severity: 'Severity', title: 'Title', description: 'Description', date: 'Date', status: 'Status', resolution: 'Resolution',
};

function caseData(input: any, isCreate: boolean) {
  const data: any = pickFields(input || {}, FIELDS);
  if (isCreate || data.type !== undefined) if (!CASE_TYPES.includes(data.type)) throw new HttpError(400, `type must be one of: ${CASE_TYPES.join(', ')}`);
  if (isCreate || data.title !== undefined) {
    if (!data.title || !String(data.title).trim()) throw new HttpError(400, 'Title is required');
    data.title = String(data.title).trim();
  }
  if (data.severity !== undefined && !SEVERITIES.includes(data.severity)) data.severity = 'LOW';
  if (data.status !== undefined && !CASE_STATUSES.includes(data.status)) throw new HttpError(400, 'Invalid status');
  if (data.date !== undefined || isCreate) data.date = toDate(data.date, 'date') || new Date();
  for (const f of ['description', 'resolution']) if (data[f] === '') data[f] = null;
  return data;
}

/** GET /api/employees/:id/cases */
export const listForEmployee = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'employees', 'view');
  return json(await prisma.employeeCase.findMany({ where: { employeeId: params.id }, orderBy: { date: 'desc' } }));
});

/** POST /api/employees/:id/cases (JSON or multipart with `attachment`) */
export const create = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'edit');
  if (!(await prisma.employee.findUnique({ where: { id: params.id }, select: { id: true } }))) throw new HttpError(404, 'Employee not found');
  const { body: input, file } = await parseUpload(req, ['attachment']);
  try {
    const data = caseData(input, true);
    const row = await prisma.employeeCase.create({
      data: { ...data, employeeId: params.id, createdBy: user.name, ...(file && { attachment: file.path }) },
    });
    await logEmployee({
      employeeId: params.id, category: 'CASE', action: 'created',
      title: `${humanize(row.type)} recorded: ${row.title}`,
      details: [row.type !== 'COMMENDATION' && row.type !== 'TRAINING' ? `Severity ${humanize(row.severity)}` : null, row.description].filter(Boolean).join(' — ') || null,
      ref: { type: 'EmployeeCase', id: row.id }, actor: staffActor(user),
    });
    return json(row, 201);
  } catch (err) {
    if (file) void deleteUpload(file.path);
    throw err;
  }
});

/** PUT /api/hr/cases/:id */
export const update = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'edit');
  const existing = await prisma.employeeCase.findUnique({ where: { id: params.id } });
  if (!existing) throw new HttpError(404, 'Case not found');
  const { body: input, file } = await parseUpload(req, ['attachment']);
  const data = caseData(input, false);
  if (file) data.attachment = file.path;
  const row = await prisma.employeeCase.update({ where: { id: params.id }, data });
  if (file && existing.attachment) void deleteUpload(existing.attachment);
  const changes = diffFields(existing, data, LABELS);
  if (changes.length || file) {
    const statusChange = changes.find((c) => c.field === 'status');
    await logEmployee({
      employeeId: row.employeeId, category: 'CASE', action: statusChange ? String(row.status).toLowerCase() : 'updated',
      title: statusChange ? `${humanize(row.type)} "${row.title}" ${humanize(row.status).toLowerCase()}` : `${humanize(row.type)} "${row.title}" updated`,
      details: statusChange && row.resolution ? row.resolution : null,
      changes, ref: { type: 'EmployeeCase', id: row.id }, actor: staffActor(user),
    });
  }
  return json(row);
});

/** DELETE /api/hr/cases/:id */
export const remove = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'delete', ['employees', 'edit']);
  const existing = await prisma.employeeCase.findUnique({ where: { id: params.id } });
  if (!existing) throw new HttpError(404, 'Case not found');
  await prisma.employeeCase.delete({ where: { id: params.id } });
  if (existing.attachment) void deleteUpload(existing.attachment);
  await logEmployee({
    employeeId: existing.employeeId, category: 'CASE', action: 'deleted',
    title: `${humanize(existing.type)} "${existing.title}" deleted`, actor: staffActor(user),
  });
  return json({ message: 'Case deleted' });
});

/** GET /api/hr/cases — all cases (?status=OPEN&type=). */
export const listAll = handler(async (req) => {
  await requirePermission(req, 'employees', 'view');
  const { status, type } = query(req);
  const where: any = {};
  if (status) where.status = status;
  if (type) where.type = type;
  const rows = await prisma.employeeCase.findMany({
    where, orderBy: { date: 'desc' }, take: 1000,
    include: { employee: { select: { id: true, firstName: true, lastName: true, employeeId: true } } },
  });
  return json(rows.map((r) => ({ ...r, employeeName: fullName(r.employee) })));
});
