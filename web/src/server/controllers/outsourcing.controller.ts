// Assignments of employees to client sites (Outsourcing rows), with billing terms.
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { HttpError, body, handler, json, query } from '../http';
import { pickFields, toDate, toNumber } from '../validate';
import { diffFields, logEmployee, staffActor } from '../hr/employeeLog';
import { fmtDay } from '../hr/employees';

const FIELDS = [
  'employeeId', 'clientName', 'startDate', 'endDate', 'designation', 'salary', 'currency',
  'visaStatus', 'accommodation', 'insurance', 'notes', 'isActive',
  'clientId', 'billingRate', 'billingType', 'overtimeRate', 'siteLocation', 'supervisorName', 'supervisorEmail', 'hoursPerDay',
];
const REQUIRED = ['employeeId', 'startDate', 'designation', 'salary'];
const BILLING_TYPES = ['HOURLY', 'DAILY', 'MONTHLY'];
const PER: Record<string, string> = { HOURLY: 'hour', DAILY: 'day', MONTHLY: 'month' };
const LABELS: Record<string, string> = {
  clientName: 'Client', designation: 'Designation', startDate: 'Start date', endDate: 'End date', salary: 'Salary',
  billingRate: 'Billing rate', billingType: 'Billing type', overtimeRate: 'Overtime rate', siteLocation: 'Site',
  supervisorName: 'Supervisor', supervisorEmail: 'Supervisor email', hoursPerDay: 'Hours per day', isActive: 'Active',
  visaStatus: 'Visa status', accommodation: 'Accommodation', insurance: 'Insurance',
};

function toBool(value: unknown) {
  return value === true || value === 'true';
}

/** Whitelisted, converted fields (the admin form posts everything as strings). */
async function outsourcingData(input: any, existing?: { startDate: Date; endDate: Date | null }) {
  const data: any = pickFields(input || {}, FIELDS);
  for (const f of ['employeeId', 'designation']) {
    if (data[f] !== undefined && !String(data[f]).trim()) throw new HttpError(400, `${f} is required`);
  }
  if (data.clientId !== undefined) {
    data.clientId = data.clientId || null;
    if (data.clientId) {
      const client = await prisma.client.findUnique({ where: { id: data.clientId }, select: { companyName: true } });
      if (!client) throw new HttpError(400, 'Client not found');
      if (!data.clientName) data.clientName = client.companyName;
    }
  }
  if (data.clientName !== undefined && !String(data.clientName || '').trim()) throw new HttpError(400, 'clientName is required');
  if (data.startDate !== undefined) {
    data.startDate = toDate(data.startDate, 'startDate');
    if (!data.startDate) throw new HttpError(400, 'startDate is required');
  }
  if (data.endDate !== undefined) data.endDate = toDate(data.endDate, 'endDate');
  if (data.salary !== undefined) {
    const salary = toNumber(data.salary, 'salary');
    if (salary === undefined || salary < 0) throw new HttpError(400, 'salary must be a non-negative number');
    data.salary = salary;
  }
  for (const f of ['billingRate', 'overtimeRate']) {
    if (data[f] === undefined) continue;
    const n = toNumber(data[f], f);
    if (n !== undefined && n < 0) throw new HttpError(400, `${f} must not be negative`);
    data[f] = n ?? null;
  }
  if (data.hoursPerDay !== undefined) {
    const n = toNumber(data.hoursPerDay, 'hoursPerDay');
    data.hoursPerDay = n && n > 0 && n <= 24 ? n : 8;
  }
  if (data.billingType !== undefined) {
    if (!data.billingType) data.billingType = 'MONTHLY';
    if (!BILLING_TYPES.includes(data.billingType)) throw new HttpError(400, 'billingType must be HOURLY, DAILY or MONTHLY');
  }
  for (const f of ['siteLocation', 'supervisorName', 'supervisorEmail', 'visaStatus', 'accommodation', 'notes']) if (data[f] === '') data[f] = null;
  if (data.insurance !== undefined) data.insurance = toBool(data.insurance);
  if (data.isActive !== undefined) data.isActive = toBool(data.isActive);
  const start = data.startDate ?? existing?.startDate;
  const end = data.endDate !== undefined ? data.endDate : existing?.endDate;
  if (start && end && end < start) throw new HttpError(400, 'endDate must not be before startDate');
  return data;
}

async function assertEmployee(id: string) {
  const employee = await prisma.employee.findUnique({ where: { id }, select: { id: true } });
  if (!employee) throw new HttpError(400, 'Employee not found');
}

export const list = handler(async (req) => {
  await requirePermission(req, 'employees', 'view');
  const { search, isActive, employeeId, clientId } = query(req);
  const where: any = {};
  if (search) {
    where.OR = [
      { clientName: { contains: search, mode: 'insensitive' } },
      { siteLocation: { contains: search, mode: 'insensitive' } },
      { employee: { is: { OR: [{ firstName: { contains: search, mode: 'insensitive' } }, { lastName: { contains: search, mode: 'insensitive' } }] } } },
    ];
  }
  if (isActive !== undefined && isActive !== '') where.isActive = isActive === 'true';
  if (employeeId) where.employeeId = employeeId;
  if (clientId) where.clientId = clientId;
  const records = await prisma.outsourcing.findMany({
    where,
    orderBy: { startDate: 'desc' },
    include: {
      employee: { select: { id: true, firstName: true, lastName: true, employeeId: true, designation: true } },
      client: { select: { id: true, companyName: true } },
    },
  });
  return json(records);
});

export const create = handler(async (req) => {
  const user = await requirePermission(req, 'employees', 'create', ['employees', 'edit']);
  const input = (await body(req)) || {};
  const missing = REQUIRED.filter((f) => input[f] === undefined || input[f] === null || input[f] === '');
  if (!input.clientName && !input.clientId) missing.push('clientName');
  if (missing.length) return json({ error: `Missing required fields: ${missing.join(', ')}` }, 400);
  const data = await outsourcingData(input);
  await assertEmployee(data.employeeId);
  // Starting a new assignment ends the employee's current one, unless told otherwise.
  const endPrevious = input.endPrevious !== false && input.endPrevious !== 'false';
  try {
    const record = await prisma.$transaction(async (tx) => {
      if (endPrevious && data.isActive !== false) {
        const prev = await tx.outsourcing.findMany({ where: { employeeId: data.employeeId, isActive: true } });
        for (const p of prev) {
          const end = new Date(data.startDate.getTime() - 86_400_000);
          await tx.outsourcing.update({ where: { id: p.id }, data: { isActive: false, endDate: p.endDate && p.endDate < end ? p.endDate : end < p.startDate ? p.startDate : end } });
          await logEmployee({
            employeeId: p.employeeId, category: 'ASSIGNMENT', action: 'ended',
            title: `Assignment at ${p.clientName} ended (moved to ${data.clientName})`, ref: { type: 'Outsourcing', id: p.id }, actor: staffActor(user),
          }, tx);
        }
      }
      const rec = await tx.outsourcing.create({ data, include: { employee: true, client: { select: { id: true, companyName: true } } } });
      if (rec.clientId) await tx.employee.update({ where: { id: rec.employeeId }, data: { clientId: rec.clientId } });
      await logEmployee({
        employeeId: rec.employeeId, category: 'ASSIGNMENT', action: 'started',
        title: `Assigned to ${rec.clientName}${rec.siteLocation ? ` (${rec.siteLocation})` : ''} from ${fmtDay(rec.startDate)}`,
        details: [rec.designation, rec.billingRate ? `Billing ${rec.currency} ${rec.billingRate}/${PER[rec.billingType] || 'month'}` : null].filter(Boolean).join(' · '),
        ref: { type: 'Outsourcing', id: rec.id }, actor: staffActor(user),
      }, tx);
      return rec;
    });
    return json(record, 201);
  } catch (err: any) {
    return json({ error: err.message }, 400);
  }
});

export const update = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'edit');
  const existing = await prisma.outsourcing.findUnique({ where: { id: params.id } });
  if (!existing) return json({ error: 'Record not found' }, 404);
  const data = await outsourcingData(await body(req), existing);
  if (data.employeeId && data.employeeId !== existing.employeeId) await assertEmployee(data.employeeId);
  const record = await prisma.outsourcing.update({ where: { id: params.id }, data });
  const changes = diffFields(existing, data, LABELS);
  if (changes.length) {
    await logEmployee({
      employeeId: record.employeeId, category: 'ASSIGNMENT', action: 'updated',
      title: `Assignment at ${record.clientName} updated`, changes, ref: { type: 'Outsourcing', id: record.id }, actor: staffActor(user),
    });
  }
  return json(record);
});

/** POST /api/outsourcing/:id/end — { endDate?, notes? } ends the assignment. */
export const end = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'edit');
  const existing = await prisma.outsourcing.findUnique({ where: { id: params.id } });
  if (!existing) return json({ error: 'Record not found' }, 404);
  const input = (await body(req)) || {};
  const endDate = (toDate(input.endDate, 'endDate') as Date | null) || new Date();
  if (endDate < existing.startDate) throw new HttpError(400, 'End date must not be before the start date');
  const record = await prisma.outsourcing.update({
    where: { id: params.id },
    data: { isActive: false, endDate, ...(input.notes && { notes: existing.notes ? `${existing.notes}\n${input.notes}` : input.notes }) },
  });
  await logEmployee({
    employeeId: record.employeeId, category: 'ASSIGNMENT', action: 'ended',
    title: `Assignment at ${record.clientName} ended on ${fmtDay(endDate)}`, details: input.notes || null,
    ref: { type: 'Outsourcing', id: record.id }, actor: staffActor(user),
  });
  return json(record);
});

export const remove = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'delete');
  const existing = await prisma.outsourcing.findUnique({ where: { id: params.id } });
  if (!existing) return json({ error: 'Record not found' }, 404);
  try {
    await prisma.outsourcing.delete({ where: { id: params.id } });
  } catch {
    return json({ error: 'This assignment has timesheets and cannot be deleted — end it instead' }, 409);
  }
  await logEmployee({
    employeeId: existing.employeeId, category: 'ASSIGNMENT', action: 'deleted',
    title: `Assignment record at ${existing.clientName} deleted`, actor: staffActor(user),
  });
  return json({ message: 'Record deleted' });
});
