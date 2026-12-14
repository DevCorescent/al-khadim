// Employee records (HRMS): list with compliance filters, 360 view, create/edit with
// field-level change logs, status changes, offboarding & end-of-service.
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { revokeAllSessions } from '../sessions';
import { HttpError, body, handler, json, query } from '../http';
import { parseUpload } from '../upload';
import { pagination, toDate, toNumber } from '../validate';
import { deleteUpload } from '../storage';
import { diffFields, logEmployee, staffActor, type FieldChange } from '../hr/employeeLog';
import {
  EXIT_REASONS, FIELD_LABELS, STATUSES, categorize, csvResponse, currentAssignment, employeeData, fmtDay, fullName, humanize, toCsv,
} from '../hr/employees';
import { COMPLIANCE_SELECT, DOC_LITE_SELECT, computeCompliance, getHrSettings } from '../hr/compliance';
import { calculateGratuity, settlementPreview, unpaidLeaveDays } from '../hr/gratuity';
import { emitAutomation } from '../automation/events';

const DAY = 86_400_000;

/** Deletes a stored upload (a failed request's file, or a replaced/removed photo). */
function discardUpload(stored?: string | null) {
  void deleteUpload(stored || undefined); // best effort
}

function uniqueError(err: any) {
  if (err?.code === 'P2002') return new HttpError(409, 'An employee with this employee ID or email already exists');
  return err;
}

const ASSIGNMENT_SELECT = {
  id: true, clientId: true, clientName: true, siteLocation: true, startDate: true, endDate: true, isActive: true, designation: true,
  client: { select: { id: true, companyName: true } },
} as const;

// ─── List ─────────────────────────────────────────────────────────────────────

const SORTS: Record<string, (a: any, b: any) => number> = {
  name: (a, b) => fullName(a).localeCompare(fullName(b)),
  code: (a, b) => String(a.employeeId).localeCompare(String(b.employeeId), undefined, { numeric: true }),
  joiningDate: (a, b) => new Date(a.joiningDate).getTime() - new Date(b.joiningDate).getTime(),
  compliance: (a, b) => a.compliance.score - b.compliance.score,
  nextExpiry: (a, b) => (a.compliance.nextExpiry?.daysLeft ?? 1e9) - (b.compliance.nextExpiry?.daysLeft ?? 1e9),
  createdAt: (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
};

export const list = handler(async (req) => {
  await requirePermission(req, 'employees', 'view');
  const q = query(req);
  const { search, status, department, employmentType, clientId, nationality, docState, sort = 'createdAt', dir } = q;
  const { page, limit, skip } = pagination(q, { defaultLimit: 20, maxLimit: 1000 });
  const where: any = {};
  if (search) {
    where.OR = [
      { firstName: { contains: search, mode: 'insensitive' } },
      { lastName: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
      { employeeId: { contains: search, mode: 'insensitive' } },
      { designation: { contains: search, mode: 'insensitive' } },
      { passportNo: { contains: search, mode: 'insensitive' } },
      { emiratesId: { contains: search, mode: 'insensitive' } },
    ];
  }
  if (status) {
    const list = String(status).split(',').filter(Boolean);
    if (list.some((s) => !STATUSES.includes(s))) return json({ error: 'Invalid status' }, 400);
    where.status = { in: list };
  }
  if (department) where.department = { equals: department, mode: 'insensitive' };
  if (employmentType) where.employmentType = employmentType;
  if (nationality) where.nationality = { equals: nationality, mode: 'insensitive' };
  if (clientId) {
    where.AND = [{
      OR: [
        { clientId },
        { outsourcings: { some: { clientId, isActive: true } } },
      ],
    }];
  }

  const include = {
    documents: { select: DOC_LITE_SELECT },
    outsourcings: { select: ASSIGNMENT_SELECT },
    manager: { select: { id: true, firstName: true, lastName: true } },
  } as const;
  const desc = dir ? dir === 'desc' : sort === 'createdAt';

  // Sorts the database can do, with no compliance filter: page in the database and
  // compute compliance for that page only. Compliance sorts/filters (computed per row)
  // and the numeric-aware employee-code sort still rank all matching rows in memory.
  const dbOrder: Record<string, any> = {
    createdAt: [{ createdAt: desc ? 'desc' : 'asc' }, { id: 'asc' }],
    joiningDate: [{ joiningDate: desc ? 'desc' : 'asc' }, { id: 'asc' }],
    name: [{ firstName: desc ? 'desc' : 'asc' }, { lastName: desc ? 'desc' : 'asc' }, { id: 'asc' }],
  };
  const pageInDb = !docState && !!dbOrder[sort];

  const [rows, settings, dbTotal] = await Promise.all([
    prisma.employee.findMany({
      where,
      skip: pageInDb ? skip : 0,
      take: pageInDb ? limit : 5000,
      orderBy: pageInDb ? dbOrder[sort] : { createdAt: 'desc' as const },
      include,
    }),
    getHrSettings(),
    pageInDb ? prisma.employee.count({ where }) : Promise.resolve(0),
  ]);
  const now = new Date();
  let items = rows.map(({ documents, outsourcings, ...e }) => {
    const compliance = computeCompliance(e, documents, settings, now);
    const a = currentAssignment(outsourcings, now);
    return {
      ...e,
      compliance: {
        score: compliance.score, expired: compliance.expired, expiring: compliance.expiring, missing: compliance.missing,
        mandatoryCount: compliance.mandatoryCount, validCount: compliance.validCount, nextExpiry: compliance.nextExpiry,
      },
      assignment: a ? { id: a.id, clientId: a.clientId, clientName: a.client?.companyName || a.clientName, siteLocation: a.siteLocation, startDate: a.startDate } : null,
    };
  });
  if (pageInDb) return json({ data: items, total: dbTotal, page, limit });

  if (docState === 'expired') items = items.filter((i) => i.compliance.expired > 0);
  else if (docState === 'expiring') items = items.filter((i) => i.compliance.expiring > 0);
  else if (docState === 'missing') items = items.filter((i) => i.compliance.missing > 0);
  else if (docState === 'compliant') items = items.filter((i) => i.compliance.score === 100 && i.compliance.expired === 0);

  const cmp = SORTS[sort] || SORTS.createdAt;
  items.sort((a, b) => (desc ? -cmp(a, b) : cmp(a, b)));

  const total = items.length;
  return json({ data: items.slice(skip, skip + limit), total, page, limit });
});

/** Dropdown data for the employee form and list filters. */
export const options = handler(async (req) => {
  await requirePermission(req, 'employees', 'view');
  const [employees, shifts, clients, groups] = await Promise.all([
    prisma.employee.findMany({
      where: { status: { in: ['ACTIVE', 'ON_LEAVE'] } },
      select: { id: true, firstName: true, lastName: true, employeeId: true, designation: true },
      orderBy: { firstName: 'asc' },
      take: 2000,
    }),
    prisma.shift.findMany({ where: { isActive: true }, select: { id: true, name: true, startTime: true, endTime: true }, orderBy: { name: 'asc' } }).catch(() => []),
    prisma.client.findMany({ where: { isActive: true }, select: { id: true, companyName: true }, orderBy: { companyName: 'asc' }, take: 2000 }),
    prisma.employee.findMany({ select: { department: true, nationality: true }, take: 10000 }),
  ]);
  const uniq = (vals: (string | null)[]) => [...new Set(vals.filter((v): v is string => !!v && !!v.trim()).map((v) => v.trim()))].sort();
  return json({
    managers: employees.map((e) => ({ id: e.id, name: fullName(e), code: e.employeeId, designation: e.designation })),
    shifts,
    clients,
    departments: uniq(groups.map((g) => g.department)),
    nationalities: uniq(groups.map((g) => g.nationality)),
  });
});

/** Suggests the next free employee code (EMP-0001 style, following the latest numeric code). */
export const nextCode = handler(async (req) => {
  await requirePermission(req, 'employees', 'view');
  const codes = await prisma.employee.findMany({ select: { employeeId: true } });
  let max = 0, prefix = 'EMP-', width = 4;
  for (const { employeeId } of codes) {
    const m = /^(.*?)(\d+)$/.exec(employeeId);
    if (m && Number(m[2]) > max) { max = Number(m[2]); prefix = m[1]; width = m[2].length; }
  }
  return json({ code: `${prefix}${String(max + 1).padStart(width, '0')}` });
});

// ─── 360 view ─────────────────────────────────────────────────────────────────

export const get = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'employees', 'view');
  const employee = await prisma.employee.findUnique({
    where: { id: params.id },
    include: {
      manager: { select: { id: true, firstName: true, lastName: true, employeeId: true, designation: true } },
      reports: { select: { id: true, firstName: true, lastName: true, employeeId: true, designation: true } },
      shift: true,
      outsourcings: { include: { client: { select: { id: true, companyName: true } } }, orderBy: { startDate: 'desc' } },
      documents: { orderBy: { createdAt: 'desc' } },
      assets: { orderBy: { assignedAt: 'desc' } },
      cases: { orderBy: { date: 'desc' } },
      reviews: { orderBy: { reviewDate: 'desc' } },
      account: { select: { id: true, isActive: true, invitedAt: true, activatedAt: true, lastLogin: true } },
    },
  });
  if (!employee) return json({ error: 'Employee not found' }, 404);
  const settings = await getHrSettings();
  const compliance = computeCompliance(employee, employee.documents, settings);
  const assignment = currentAssignment(employee.outsourcings);
  const allowances = (employee.housingAllowance || 0) + (employee.transportAllowance || 0) + (employee.otherAllowance || 0);
  const totalPackage = (employee.basicSalary || 0) + allowances;
  const now = Date.now();
  const serviceDays = Math.max(0, Math.floor(((employee.lastWorkingDay || employee.terminationDate || new Date()).getTime() - employee.joiningDate.getTime()) / DAY));
  return json({
    ...employee,
    compliance,
    currentAssignment: assignment,
    pay: { basic: employee.basicSalary, allowances, totalPackage, annual: totalPackage * 12 },
    serviceDays,
    flags: {
      probation: !!employee.probationEnd && employee.probationEnd.getTime() > now,
      contractEndsInDays: employee.contractEnd ? Math.ceil((employee.contractEnd.getTime() - now) / DAY) : null,
      openCases: employee.cases.filter((c) => c.status === 'OPEN').length,
      assetsOut: employee.assets.filter((a) => !a.returnedAt).length,
    },
    settings: { mandatoryDocuments: settings.mandatoryDocuments, expiringDays: settings.expiringDays },
  });
});

// ─── Create / update / delete ─────────────────────────────────────────────────

export const create = handler(async (req) => {
  const user = await requirePermission(req, 'employees', 'create');
  const { body: input, file } = await parseUpload(req, ['photo']);
  try {
    const data = employeeData(input, true);
    if (file) data.photo = file.path;
    if (data.managerId && !(await prisma.employee.findUnique({ where: { id: data.managerId }, select: { id: true } }))) {
      throw new HttpError(400, 'Manager not found');
    }
    const employee = await prisma.employee.create({ data });
    const name = fullName(employee);
    await logEmployee({
      employeeId: employee.id, category: 'PROFILE', action: 'created',
      title: `Employee record created — ${employee.designation}`,
      details: `${name} (${employee.employeeId}) joined on ${fmtDay(employee.joiningDate)} as ${humanize(employee.employmentType)} staff.`,
      actor: staffActor(user),
    });
    void emitAutomation('EMPLOYEE_ONBOARDED', { type: 'EMPLOYEE', id: employee.id, email: employee.email, name }, {
      employeeName: name, employeeCode: employee.employeeId, employeeId: employee.employeeId, designation: employee.designation,
      department: employee.department || '', joiningDate: fmtDay(employee.joiningDate),
    });
    return json(employee, 201);
  } catch (err: any) {
    discardUpload(file?.path);
    const e = uniqueError(err);
    if (e instanceof HttpError) throw e;
    return json({ error: err.message }, 400);
  }
});

/** Human value for a change log entry (resolves manager/shift ids to names). */
async function readableChanges(changes: FieldChange[]): Promise<FieldChange[]> {
  const out: FieldChange[] = [];
  for (const c of changes) {
    if (c.field === 'managerId') {
      const ids = [c.from, c.to].filter(Boolean) as string[];
      const rows = ids.length ? await prisma.employee.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true } }) : [];
      const n = (id: any) => (id ? fullName(rows.find((r) => r.id === id) || {}) || id : null);
      out.push({ ...c, from: n(c.from), to: n(c.to) });
    } else if (c.field === 'shiftId') {
      const ids = [c.from, c.to].filter(Boolean) as string[];
      const rows = ids.length ? await prisma.shift.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
      const n = (id: any) => (id ? rows.find((r) => r.id === id)?.name || id : null);
      out.push({ ...c, from: n(c.from), to: n(c.to) });
    } else if (c.field === 'photo') {
      out.push({ ...c, from: c.from ? 'previous photo' : null, to: c.to ? 'new photo' : null });
    } else out.push(c);
  }
  return out;
}

/** Writes grouped change logs (status / contract / documents / profile) for an employee update. */
async function logUpdate(employeeId: string, changes: FieldChange[], user: any, note?: string) {
  if (!changes.length) return;
  const named = await readableChanges(changes);
  const groups = new Map<string, FieldChange[]>();
  for (const c of named) {
    const cat = categorize(c.field);
    groups.set(cat, [...(groups.get(cat) || []), c]);
  }
  for (const [cat, list] of groups) {
    let title: string;
    if (cat === 'STATUS') {
      const c = list[0];
      title = `Status changed: ${humanize(String(c.from || ''))} → ${humanize(String(c.to || ''))}`;
    } else if (list.length === 1) {
      title = `${list[0].label} updated`;
    } else {
      title = `${cat === 'CONTRACT' ? 'Contract & pay' : cat === 'DOCUMENT' ? 'Document details' : 'Profile'} updated (${list.length} fields)`;
    }
    await logEmployee({
      employeeId, category: cat as any, action: cat === 'STATUS' ? 'status_changed' : 'updated', title,
      details: note || null, changes: list, actor: staffActor(user),
    });
  }
}

export const update = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'edit');
  const { body: input, file } = await parseUpload(req, ['photo']);
  try {
    const existing = await prisma.employee.findUnique({ where: { id: params.id } });
    if (!existing) throw new HttpError(404, 'Employee not found');
    const data = employeeData(input, false);
    if (file) data.photo = file.path;
    if (data.managerId === params.id) throw new HttpError(400, 'An employee cannot be their own manager');

    const employee = await prisma.employee.update({ where: { id: params.id }, data });
    if (file && existing.photo && existing.photo !== file.path) discardUpload(existing.photo);
    await logUpdate(employee.id, diffFields(existing, data, FIELD_LABELS), user, input?.changeNote || null);
    return json(employee);
  } catch (err: any) {
    discardUpload(file?.path);
    throw uniqueError(err);
  }
});

export const remove = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'employees', 'delete');
  const existing = await prisma.employee.findUnique({ where: { id: params.id }, select: { id: true, photo: true } });
  if (!existing) return json({ error: 'Employee not found' }, 404);
  try {
    await prisma.employee.delete({ where: { id: params.id } });
    discardUpload(existing.photo);
    return json({ message: 'Employee deleted' });
  } catch (err: any) {
    // Attendance, leave, payroll, documents and assignments reference the employee.
    if (err?.code === 'P2003') {
      return json({ error: 'Employee has related records (attendance, leave, payroll, documents or assignments); offboard them instead of deleting' }, 409);
    }
    throw err;
  }
});

// ─── Status ───────────────────────────────────────────────────────────────────

async function changeStatus(id: string, status: string, user: any, note?: string | null) {
  const existing = await prisma.employee.findUnique({ where: { id }, select: { id: true, status: true } });
  if (!existing) throw new HttpError(404, 'Employee not found');
  if (existing.status === status) return false;
  await prisma.employee.update({ where: { id }, data: { status: status as any } });
  await logEmployee({
    employeeId: id, category: 'STATUS', action: 'status_changed',
    title: `Status changed: ${humanize(existing.status)} → ${humanize(status)}`,
    details: note || null,
    changes: [{ field: 'status', label: 'Status', from: existing.status, to: status }],
    actor: staffActor(user),
  });
  return true;
}

export const setStatus = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'edit');
  const { status, note } = (await body(req)) || {};
  if (!STATUSES.includes(status)) throw new HttpError(400, 'Invalid status');
  await changeStatus(params.id, status, user, note);
  return json({ ok: true });
});

/** Bulk actions from the list: { ids: string[], action: 'status', status }. */
export const bulk = handler(async (req) => {
  const user = await requirePermission(req, 'employees', 'edit');
  const { ids, action, status, note } = (await body(req)) || {};
  if (!Array.isArray(ids) || !ids.length) throw new HttpError(400, 'Select at least one employee');
  if (ids.length > 1000) throw new HttpError(400, 'Too many employees selected');
  if (action !== 'status') throw new HttpError(400, 'Unsupported bulk action');
  if (!STATUSES.includes(status)) throw new HttpError(400, 'Invalid status');
  let changed = 0;
  for (const id of ids) {
    try {
      if (await changeStatus(String(id), status, user, note || 'Bulk status change')) changed++;
    } catch { /* skip missing */ }
  }
  return json({ changed });
});

// ─── Activity log ─────────────────────────────────────────────────────────────

const fmtChangeValue = (v: unknown) => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return fmtDay(v);
  return String(v);
};

export const logs = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'employees', 'view');
  const q = query(req);
  const where: any = { employeeId: params.id };
  if (q.category) where.category = { in: String(q.category).split(',') };
  if (q.from || q.to) {
    where.createdAt = {};
    if (q.from) where.createdAt.gte = toDate(q.from, 'from');
    if (q.to) where.createdAt.lte = new Date((toDate(q.to, 'to') as Date).getTime() + DAY - 1);
  }
  if (q.search) where.OR = [{ title: { contains: q.search, mode: 'insensitive' } }, { details: { contains: q.search, mode: 'insensitive' } }];

  if (q.format === 'csv') {
    const [rows, emp] = await Promise.all([
      prisma.employeeLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: 10000 }),
      prisma.employee.findUnique({ where: { id: params.id }, select: { employeeId: true } }),
    ]);
    const csv = toCsv(
      ['Date', 'Time', 'Category', 'Action', 'Title', 'Changes', 'Details', 'Actor', 'Actor type'],
      rows.map((r) => [
        r.createdAt.toISOString().slice(0, 10),
        r.createdAt.toISOString().slice(11, 16),
        r.category, r.action, r.title,
        Array.isArray(r.changes) ? (r.changes as any[]).map((c) => `${c.label}: ${fmtChangeValue(c.from)} → ${fmtChangeValue(c.to)}`).join('; ') : '',
        r.details || '', r.actorName || '', r.actorType,
      ]),
    );
    return csvResponse(`activity-${emp?.employeeId || params.id}.csv`, csv);
  }

  const { page, limit, skip } = pagination(q, { defaultLimit: 50, maxLimit: 1000 });
  const [rows, total, counts] = await Promise.all([
    prisma.employeeLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: limit }),
    prisma.employeeLog.count({ where }),
    prisma.employeeLog.groupBy({ by: ['category'], where: { employeeId: params.id }, _count: { _all: true } }),
  ]);
  return json({ data: rows, total, page, limit, categories: Object.fromEntries(counts.map((c) => [c.category, c._count._all])) });
});

/** Adds a free-text note to the timeline. */
export const addNote = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'edit');
  const { title, details } = (await body(req)) || {};
  if (!title || !String(title).trim()) throw new HttpError(400, 'Note is required');
  if (!(await prisma.employee.findUnique({ where: { id: params.id }, select: { id: true } }))) throw new HttpError(404, 'Employee not found');
  await logEmployee({ employeeId: params.id, category: 'NOTE', action: 'note', title: String(title).trim(), details: details || null, actor: staffActor(user) });
  return json({ ok: true }, 201);
});

// ─── Read-only summaries of time modules (owned elsewhere) ────────────────────

export const timeSummary = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'employees', 'view');
  const now = new Date();
  const year = now.getUTCFullYear();
  const since = new Date(now.getTime() - 90 * DAY);
  const id = params.id;
  const [attendance, timesheets, leaves, balances, payrolls] = await Promise.all([
    prisma.attendance.findMany({ where: { employeeId: id, date: { gte: since } }, orderBy: { date: 'desc' }, take: 120 }),
    prisma.timesheet.findMany({
      where: { employeeId: id }, orderBy: { periodStart: 'desc' }, take: 12,
      select: {
        id: true, periodStart: true, periodEnd: true, status: true, regularHours: true, overtimeHours: true, totalHours: true, daysWorked: true,
        client: { select: { id: true, companyName: true } },
      },
    }),
    prisma.leave.findMany({ where: { employeeId: id }, orderBy: { startDate: 'desc' }, take: 20 }),
    prisma.leaveBalance.findMany({ where: { employeeId: id, year } }),
    prisma.payroll.findMany({ where: { employeeId: id }, orderBy: [{ year: 'desc' }, { month: 'desc' }], take: 12 }),
  ]);
  const last30 = attendance.filter((a) => a.date.getTime() >= now.getTime() - 30 * DAY);
  const count = (s: string) => last30.filter((a) => String(a.status).toUpperCase() === s).length;
  return json({
    attendance: {
      recent: attendance.slice(0, 30),
      last30: {
        present: count('PRESENT'), absent: count('ABSENT'), late: last30.filter((a) => (a.lateMinutes || 0) > 0 || String(a.status).toUpperCase() === 'LATE').length,
        halfDay: count('HALF_DAY'), onLeave: count('ON_LEAVE') + count('LEAVE'),
        hours: Math.round(last30.reduce((s, a) => s + (a.hoursWorked || 0), 0) * 10) / 10,
        overtime: Math.round(last30.reduce((s, a) => s + (a.overtime || 0), 0) * 10) / 10,
      },
    },
    timesheets,
    leave: {
      recent: leaves,
      balances,
      takenThisYear: leaves.filter((l) => l.status === 'APPROVED' && l.startDate.getUTCFullYear() === year).reduce((s, l) => s + (l.days || 0), 0),
      pending: leaves.filter((l) => l.status === 'PENDING').length,
    },
    payroll: {
      recent: payrolls,
      ytdNet: payrolls.filter((p) => p.year === year).reduce((s, p) => s + (p.netSalary || 0), 0),
      ytdGross: payrolls.filter((p) => p.year === year).reduce((s, p) => s + (p.grossSalary || 0), 0),
    },
  });
});

// ─── Gratuity & offboarding ──────────────────────────────────────────────────

async function loadForExit(id: string) {
  const emp = await prisma.employee.findUnique({ where: { id } });
  if (!emp) throw new HttpError(404, 'Employee not found');
  return emp;
}

/** GET /api/employees/:id/gratuity?lastWorkingDay=YYYY-MM-DD — UAE end-of-service gratuity. */
export const gratuity = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'employees', 'view');
  const emp = await loadForExit(params.id);
  const q = query(req);
  const lwd = (toDate(q.lastWorkingDay, 'lastWorkingDay') as Date | null) || emp.lastWorkingDay || new Date();
  const basic = toNumber(q.basicSalary, 'basicSalary') ?? emp.basicSalary;
  const unpaid = q.unpaidLeaveDays !== undefined ? (toNumber(q.unpaidLeaveDays, 'unpaidLeaveDays') || 0) : await unpaidLeaveDays(emp.id, emp.joiningDate, lwd);
  const result = calculateGratuity({ basicSalary: basic, joiningDate: emp.joiningDate, lastWorkingDay: lwd, unpaidLeaveDays: unpaid });
  return json({
    employee: { id: emp.id, name: fullName(emp), code: emp.employeeId, joiningDate: emp.joiningDate, basicSalary: basic, currency: emp.currency },
    lastWorkingDay: lwd,
    ...result,
  });
});

/** GET /api/employees/:id/offboard?lastWorkingDay&noticeGivenOn&leaveDays — settlement preview. */
export const offboardPreview = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'employees', 'view');
  const emp = await loadForExit(params.id);
  const q = query(req);
  const lwd = (toDate(q.lastWorkingDay, 'lastWorkingDay') as Date | null) || new Date();
  const preview = await settlementPreview(emp, {
    lastWorkingDay: lwd,
    noticeGivenOn: (toDate(q.noticeGivenOn, 'noticeGivenOn') as Date | null) || null,
    leaveDays: q.leaveDays !== undefined && q.leaveDays !== '' ? toNumber(q.leaveDays, 'leaveDays') ?? null : null,
  });
  return json({
    employee: {
      id: emp.id, name: fullName(emp), code: emp.employeeId, designation: emp.designation, joiningDate: emp.joiningDate,
      status: emp.status, noticeDays: emp.noticeDays, contractEnd: emp.contractEnd, employmentType: emp.employmentType,
      basicSalary: emp.basicSalary, housingAllowance: emp.housingAllowance, transportAllowance: emp.transportAllowance,
      otherAllowance: emp.otherAllowance, currency: emp.currency, nationality: emp.nationality, passportNo: emp.passportNo,
      bankName: emp.bankName, iban: emp.iban,
    },
    lastWorkingDay: lwd,
    ...preview,
  });
});

/**
 * POST /api/employees/:id/offboard — confirms the exit:
 * { lastWorkingDay, exitReason, noticeGivenOn?, returnedAssetIds?, settlement?, notes? }
 */
export const offboard = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'edit');
  const input = (await body(req)) || {};
  const emp = await loadForExit(params.id);
  if (emp.status === 'TERMINATED' || emp.status === 'RESIGNED') throw new HttpError(400, 'This employee has already been offboarded');
  const lwd = toDate(input.lastWorkingDay, 'lastWorkingDay') as Date | null;
  if (!lwd) throw new HttpError(400, 'lastWorkingDay is required');
  if (lwd < emp.joiningDate) throw new HttpError(400, 'Last working day is before the joining date');
  const exitReason = String(input.exitReason || '');
  if (!EXIT_REASONS.includes(exitReason)) throw new HttpError(400, `exitReason must be one of: ${EXIT_REASONS.join(', ')}`);
  const status = exitReason === 'RESIGNATION' || exitReason === 'RETIREMENT' ? 'RESIGNED' : 'TERMINATED';
  const returnedIds: string[] = Array.isArray(input.returnedAssetIds) ? input.returnedAssetIds.map(String) : [];
  const settlement = input.settlement && typeof input.settlement === 'object' ? input.settlement : null;
  const actor = staffActor(user);

  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.employee.update({
      where: { id: emp.id },
      data: { status, terminationDate: lwd, lastWorkingDay: lwd, exitReason },
    });
    await logEmployee({
      employeeId: emp.id, category: 'STATUS', action: 'offboarded',
      title: `Offboarded — ${humanize(exitReason)}, last working day ${fmtDay(lwd)}`,
      details: input.notes || null,
      changes: [
        { field: 'status', label: 'Status', from: emp.status, to: status },
        { field: 'lastWorkingDay', label: 'Last working day', from: emp.lastWorkingDay?.toISOString().slice(0, 10) ?? null, to: lwd.toISOString().slice(0, 10) },
        { field: 'exitReason', label: 'Exit reason', from: emp.exitReason, to: exitReason },
      ],
      actor,
    }, tx);

    const active = await tx.outsourcing.findMany({ where: { employeeId: emp.id, isActive: true } });
    for (const a of active) {
      await tx.outsourcing.update({ where: { id: a.id }, data: { isActive: false, endDate: a.endDate && a.endDate < lwd ? a.endDate : lwd } });
      await logEmployee({
        employeeId: emp.id, category: 'ASSIGNMENT', action: 'ended',
        title: `Assignment at ${a.clientName} ended (offboarding)`, ref: { type: 'Outsourcing', id: a.id }, actor,
      }, tx);
    }

    let returned = 0;
    if (returnedIds.length) {
      const assets = await tx.employeeAsset.findMany({ where: { id: { in: returnedIds }, employeeId: emp.id, returnedAt: null } });
      for (const a of assets) {
        await tx.employeeAsset.update({ where: { id: a.id }, data: { returnedAt: lwd } });
        await logEmployee({
          employeeId: emp.id, category: 'ASSET', action: 'returned',
          title: `${a.name} returned (offboarding)`, ref: { type: 'EmployeeAsset', id: a.id }, actor,
        }, tx);
        returned++;
      }
    }

    if (settlement) {
      const cur = emp.currency || 'AED';
      const money = (n: any) => `${cur} ${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      await logEmployee({
        employeeId: emp.id, category: 'PAYROLL', action: 'final_settlement',
        title: `Final settlement prepared — net ${money(settlement.net)}`,
        details: JSON.stringify(settlement),
        actor,
      }, tx);
    }
    return { employee: updated, assignmentsEnded: active.length, assetsReturned: returned };
  });
  // Disable portal access for exited staff (best effort; the account module is owned elsewhere).
  await prisma.employeeAccount.updateMany({ where: { employeeId: emp.id }, data: { isActive: false } }).catch(() => null);
  await revokeAllSessions('employee', emp.id, 'deactivated').catch(() => null);
  return json(result);
});
