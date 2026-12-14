// Company assets issued to employees (laptops, SIMs, PPE, accommodation …).
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { HttpError, body, handler, json, query } from '../http';
import { pickFields, toDate, toNumber } from '../validate';
import { diffFields, logEmployee, staffActor } from '../hr/employeeLog';
import { csvResponse, fmtDay, fullName, humanize, toCsv } from '../hr/employees';

export const ASSET_TYPES = ['LAPTOP', 'PHONE', 'SIM', 'VEHICLE', 'ACCESS_CARD', 'UNIFORM', 'PPE', 'TOOLS', 'ACCOMMODATION', 'OTHER'];
const FIELDS = ['type', 'name', 'serialNo', 'value', 'assignedAt', 'returnedAt', 'condition', 'notes'];
const LABELS: Record<string, string> = {
  type: 'Type', name: 'Name', serialNo: 'Serial no.', value: 'Value', assignedAt: 'Issued on', returnedAt: 'Returned on', condition: 'Condition', notes: 'Notes',
};

function assetData(input: any, isCreate: boolean) {
  const data: any = pickFields(input || {}, FIELDS);
  if (isCreate || data.type !== undefined) {
    if (!ASSET_TYPES.includes(data.type)) throw new HttpError(400, `type must be one of: ${ASSET_TYPES.join(', ')}`);
  }
  if (isCreate || data.name !== undefined) {
    if (!data.name || !String(data.name).trim()) throw new HttpError(400, 'Asset name is required');
    data.name = String(data.name).trim();
  }
  if (data.value !== undefined) {
    const n = toNumber(data.value, 'value');
    if (n !== undefined && n < 0) throw new HttpError(400, 'value must not be negative');
    data.value = n ?? null;
  }
  if (data.assignedAt !== undefined || isCreate) data.assignedAt = toDate(data.assignedAt, 'assignedAt') || new Date();
  if (data.returnedAt !== undefined) data.returnedAt = toDate(data.returnedAt, 'returnedAt');
  for (const f of ['serialNo', 'condition', 'notes']) if (data[f] === '') data[f] = null;
  if (data.returnedAt && data.assignedAt && data.returnedAt < data.assignedAt) throw new HttpError(400, 'Return date is before the issue date');
  return data;
}

/** GET /api/employees/:id/assets */
export const listForEmployee = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'employees', 'view');
  const assets = await prisma.employeeAsset.findMany({ where: { employeeId: params.id }, orderBy: { assignedAt: 'desc' } });
  return json(assets);
});

/** POST /api/employees/:id/assets — issue an asset. */
export const issue = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'edit');
  if (!(await prisma.employee.findUnique({ where: { id: params.id }, select: { id: true } }))) throw new HttpError(404, 'Employee not found');
  const data = assetData(await body(req), true);
  const asset = await prisma.employeeAsset.create({ data: { ...data, employeeId: params.id } });
  await logEmployee({
    employeeId: params.id, category: 'ASSET', action: 'issued',
    title: `${asset.name} issued${asset.serialNo ? ` (S/N ${asset.serialNo})` : ''}`,
    details: [humanize(asset.type), asset.value ? `Value AED ${asset.value.toLocaleString()}` : null, asset.condition].filter(Boolean).join(' · ') || null,
    ref: { type: 'EmployeeAsset', id: asset.id }, actor: staffActor(user),
  });
  return json(asset, 201);
});

/** PUT /api/hr/assets/:id */
export const update = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'edit');
  const existing = await prisma.employeeAsset.findUnique({ where: { id: params.id } });
  if (!existing) throw new HttpError(404, 'Asset not found');
  const data = assetData(await body(req), false);
  if (data.returnedAt === undefined && data.assignedAt && existing.returnedAt && existing.returnedAt < data.assignedAt) {
    throw new HttpError(400, 'Return date is before the issue date');
  }
  const asset = await prisma.employeeAsset.update({ where: { id: params.id }, data });
  const changes = diffFields(existing, data, LABELS);
  if (changes.length) {
    await logEmployee({
      employeeId: asset.employeeId, category: 'ASSET', action: 'updated', title: `${asset.name} updated`,
      changes, ref: { type: 'EmployeeAsset', id: asset.id }, actor: staffActor(user),
    });
  }
  return json(asset);
});

/** POST /api/hr/assets/:id/return — { returnedAt?, condition?, notes? } */
export const markReturned = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'edit');
  const existing = await prisma.employeeAsset.findUnique({ where: { id: params.id } });
  if (!existing) throw new HttpError(404, 'Asset not found');
  if (existing.returnedAt) throw new HttpError(400, 'Asset is already returned');
  const input = (await body(req)) || {};
  const returnedAt = (toDate(input.returnedAt, 'returnedAt') as Date | null) || new Date();
  if (returnedAt < existing.assignedAt) throw new HttpError(400, 'Return date is before the issue date');
  const asset = await prisma.employeeAsset.update({
    where: { id: params.id },
    data: {
      returnedAt,
      ...(input.condition && { condition: String(input.condition) }),
      ...(input.notes && { notes: existing.notes ? `${existing.notes}\n${input.notes}` : String(input.notes) }),
    },
  });
  await logEmployee({
    employeeId: asset.employeeId, category: 'ASSET', action: 'returned',
    title: `${asset.name} returned on ${fmtDay(returnedAt)}`, details: input.condition ? `Condition: ${input.condition}` : null,
    ref: { type: 'EmployeeAsset', id: asset.id }, actor: staffActor(user),
  });
  return json(asset);
});

/** DELETE /api/hr/assets/:id */
export const remove = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'delete', ['employees', 'edit']);
  const existing = await prisma.employeeAsset.findUnique({ where: { id: params.id } });
  if (!existing) throw new HttpError(404, 'Asset not found');
  await prisma.employeeAsset.delete({ where: { id: params.id } });
  await logEmployee({
    employeeId: existing.employeeId, category: 'ASSET', action: 'deleted', title: `Asset record ${existing.name} deleted`, actor: staffActor(user),
  });
  return json({ message: 'Asset deleted' });
});

/**
 * GET /api/hr/assets — the assets register.
 * ?state=issued|returned|overdue (overdue = still out while the employee has exited) &type &search &format=csv
 */
export const register = handler(async (req) => {
  await requirePermission(req, 'employees', 'view');
  const { state, type, search, employeeId, format } = query(req);
  const where: any = {};
  if (type) where.type = type;
  if (employeeId) where.employeeId = employeeId;
  if (state === 'issued') where.returnedAt = null;
  if (state === 'returned') where.returnedAt = { not: null };
  if (state === 'overdue') { where.returnedAt = null; where.employee = { is: { status: { in: ['TERMINATED', 'RESIGNED'] } } }; }
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { serialNo: { contains: search, mode: 'insensitive' } },
      { employee: { is: { OR: [{ firstName: { contains: search, mode: 'insensitive' } }, { lastName: { contains: search, mode: 'insensitive' } }, { employeeId: { contains: search, mode: 'insensitive' } }] } } },
    ];
  }
  const rows = await prisma.employeeAsset.findMany({
    where,
    orderBy: { assignedAt: 'desc' },
    take: 5000,
    include: { employee: { select: { id: true, firstName: true, lastName: true, employeeId: true, status: true, lastWorkingDay: true, designation: true } } },
  });
  const data = rows.map((a) => ({
    ...a,
    overdue: !a.returnedAt && (a.employee.status === 'TERMINATED' || a.employee.status === 'RESIGNED'),
  }));
  if (format === 'csv') {
    return csvResponse('assets-register.csv', toCsv(
      ['Employee code', 'Employee', 'Type', 'Asset', 'Serial no.', 'Value', 'Issued', 'Returned', 'Condition', 'Overdue'],
      data.map((a) => [a.employee.employeeId, fullName(a.employee), a.type, a.name, a.serialNo, a.value, a.assignedAt, a.returnedAt, a.condition, a.overdue ? 'YES' : '']),
    ));
  }
  const all = await prisma.employeeAsset.findMany({
    select: { value: true, returnedAt: true, type: true, employee: { select: { status: true } } },
  });
  const out = all.filter((a) => !a.returnedAt);
  const byType: Record<string, { count: number; value: number }> = {};
  for (const a of out) {
    byType[a.type] ||= { count: 0, value: 0 };
    byType[a.type].count++; byType[a.type].value += a.value || 0;
  }
  return json({
    data,
    stats: {
      issued: out.length,
      issuedValue: out.reduce((s, a) => s + (a.value || 0), 0),
      returned: all.length - out.length,
      overdue: out.filter((a) => a.employee.status === 'TERMINATED' || a.employee.status === 'RESIGNED').length,
      overdueValue: out.filter((a) => a.employee.status === 'TERMINATED' || a.employee.status === 'RESIGNED').reduce((s, a) => s + (a.value || 0), 0),
      byType,
    },
  });
});
