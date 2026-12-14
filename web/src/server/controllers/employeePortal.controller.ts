/**
 * Employee Self-Service portal — authenticated endpoints (requireEmployee).
 *
 * Every query is scoped to the employee id carried by the token; ids in the URL
 * (timesheet, leave, payslip, document) are only ever looked up together with it.
 * Business rules live in the HR services (attendance, timesheets, leave), which
 * also write the activity log; this controller only adapts requests to them.
 */
import { prisma } from '@/lib/prisma';
import { DocumentType } from '@/generated/prisma/client';
import { requireEmployee } from '../auth';
import { HttpError, body, handler, json, query } from '../http';
import { parseUpload } from '../upload';
import { deleteUpload } from '../storage';
import { toDate } from '../validate';
import { fileResponse, wantsInline } from '../utils/fileResponse';
import { diffFields, logEmployee } from '../hr/employeeLog';
import { employeeActor } from '../hr/employeePortal';
import { clockIn as svcClockIn, clockOut as svcClockOut, getToday, listAttendance } from '../hr/attendance';
import { getTimesheet, listTimesheets, submitTimesheet as svcSubmit, updateTimesheet as svcUpdate, upsertWorkLog } from '../hr/timesheets';
import { cancelLeave as svcCancel, checkLeave as svcCheck, getBalances, listLeaves, requestLeave as svcRequest } from '../hr/leave';
import { getHolidays } from '../hr/holidays';
import { COMPLIANCE_SELECT, DOC_LITE_SELECT, computeCompliance, getHrSettings } from '../hr/compliance';
import { currentAssignment, fullName, humanize } from '../hr/employees';
import { monthRange, parseMonthYear, todayKey } from '../hr/timeUtil';

const DOC_TYPES = Object.values(DocumentType) as string[];
const PAYSLIP_STATUSES = ['APPROVED', 'PAID'] as const;

/** Fields an employee may change themselves (label → used for the diff log). */
const SELF_EDITABLE: Record<string, string> = {
  phone: 'Phone',
  personalEmail: 'Personal email',
  address: 'Address',
  emergencyName: 'Emergency contact name',
  emergencyPhone: 'Emergency contact phone',
};

const num = (v: unknown) => (v === undefined || v === null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/* ─── Profile ────────────────────────────────────────────────── */

export const me = handler(async (req) => {
  const { employee: me, employeeAccount } = await requireEmployee(req);
  const emp = await prisma.employee.findUniqueOrThrow({
    where: { id: me.id },
    include: {
      manager: { select: { id: true, firstName: true, lastName: true, designation: true, phone: true, email: true } },
      shift: { select: { id: true, name: true, startTime: true, endTime: true, breakMinutes: true, workDays: true } },
      outsourcings: { include: { client: { select: { id: true, companyName: true } } }, orderBy: { startDate: 'desc' } },
    },
  });
  const asg = currentAssignment(emp.outsourcings);
  const [pendingLeaves, openTimesheets, rejectedTimesheets, docs, settings] = await Promise.all([
    prisma.leave.count({ where: { employeeId: me.id, status: 'PENDING' } }),
    prisma.timesheet.count({ where: { employeeId: me.id, status: 'DRAFT', totalHours: { gt: 0 } } }),
    prisma.timesheet.count({ where: { employeeId: me.id, status: 'REJECTED' } }),
    prisma.document.findMany({ where: { employeeId: me.id }, select: DOC_LITE_SELECT }),
    getHrSettings(),
  ]);
  const compliance = computeCompliance(emp, docs, settings);
  return json({
    id: emp.id, employeeId: emp.employeeId, firstName: emp.firstName, lastName: emp.lastName, photo: emp.photo,
    email: emp.email, personalEmail: emp.personalEmail, phone: emp.phone, address: emp.address,
    emergencyName: emp.emergencyName, emergencyPhone: emp.emergencyPhone,
    nationality: emp.nationality, gender: emp.gender, dateOfBirth: emp.dateOfBirth,
    designation: emp.designation, department: emp.department, status: emp.status,
    employmentType: emp.employmentType, contractType: emp.contractType, joiningDate: emp.joiningDate,
    contractStart: emp.contractStart, contractEnd: emp.contractEnd, probationEnd: emp.probationEnd,
    workLocation: emp.workLocation, accommodation: emp.accommodation,
    bankName: emp.bankName, ibanLast4: emp.iban ? emp.iban.replace(/\s/g, '').slice(-4) : null,
    manager: emp.manager ? { ...emp.manager, name: fullName(emp.manager) } : null,
    shift: emp.shift,
    assignment: asg ? {
      id: asg.id, clientName: asg.client?.companyName || asg.clientName, designation: asg.designation,
      siteLocation: asg.siteLocation, supervisorName: asg.supervisorName, startDate: asg.startDate, endDate: asg.endDate,
    } : null,
    account: { lastLogin: employeeAccount.lastLogin, activatedAt: employeeAccount.activatedAt },
    pending: { leaves: pendingLeaves, timesheetsToSubmit: openTimesheets, rejectedTimesheets },
    compliance: { score: compliance.score, expired: compliance.expired, expiring: compliance.expiring, missing: compliance.missing, nextExpiry: compliance.nextExpiry },
    editableFields: Object.keys(SELF_EDITABLE),
  });
});

export const updateMe = handler(async (req) => {
  const { employee } = await requireEmployee(req);
  const input = await body(req);
  const data: Record<string, string | null> = {};
  for (const f of Object.keys(SELF_EDITABLE)) {
    if (input[f] === undefined) continue;
    if (input[f] !== null && typeof input[f] !== 'string') throw new HttpError(400, `${SELF_EDITABLE[f]} must be text`);
    const v = (input[f] ?? '').trim();
    data[f] = v ? v.slice(0, f === 'address' ? 500 : 120) : null;
  }
  if ('phone' in data && !data.phone) throw new HttpError(400, 'Phone cannot be empty');
  if (data.personalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.personalEmail)) throw new HttpError(400, 'Personal email is not valid');
  if (data.personalEmail) data.personalEmail = data.personalEmail.toLowerCase();
  // The personal email doubles as the login when there is no work email — keep it set then.
  if (!employee.email && 'personalEmail' in data && !data.personalEmail) throw new HttpError(400, 'Personal email is your login and cannot be removed');
  const changes = diffFields(employee, data, SELF_EDITABLE);
  if (!changes.length) return json({ message: 'No changes' });
  const patch = Object.fromEntries(changes.map((c) => [c.field, data[c.field]]));
  await prisma.employee.update({ where: { id: employee.id }, data: patch });
  await logEmployee({
    employeeId: employee.id, category: 'PROFILE', action: 'updated',
    title: `Updated own ${changes.map((c) => c.label.toLowerCase()).join(', ')} on the portal`,
    changes, actor: employeeActor(employee),
  });
  return json({ message: 'Profile updated', changes });
});

/* ─── Attendance ─────────────────────────────────────────────── */

export const today = handler(async (req) => {
  const { employee } = await requireEmployee(req);
  return json(await getToday(employee.id));
});

async function clock(req: any, dir: 'in' | 'out') {
  const { employee } = await requireEmployee(req);
  const input = await body(req);
  let lat = num(input.lat);
  let lng = num(input.lng);
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) { lat = null; lng = null; }
  const opts = { lat, lng, source: 'PORTAL', ...(typeof input.notes === 'string' && input.notes.trim() && { notes: input.notes.trim().slice(0, 500) }) };
  await (dir === 'in' ? svcClockIn(employee.id, opts) : svcClockOut(employee.id, opts));
  return json(await getToday(employee.id));
}
export const clockIn = handler(async (req) => clock(req, 'in'));
export const clockOut = handler(async (req) => clock(req, 'out'));

export const attendance = handler(async (req) => {
  const { employee } = await requireEmployee(req);
  const { month, year } = parseMonthYear(query(req));
  const rows = await listAttendance({ employeeId: employee.id, month, year });
  const { from, to } = monthRange(year, month);
  const holidays = (await getHolidays(year)).filter((h) => h.date >= from && h.date <= to);
  const sum = (k: 'hoursWorked' | 'overtime') => Math.round(rows.reduce((s, r: any) => s + (r[k] || 0), 0) * 100) / 100;
  const count = (st: string[]) => rows.filter((r) => st.includes(r.status)).length;
  return json({
    month, year,
    data: rows.map(({ employee: _e, ...r }: any) => r),
    holidays,
    totals: {
      present: count(['PRESENT', 'LATE', 'HALF_DAY', 'REMOTE']), late: count(['LATE']), absent: count(['ABSENT']),
      onLeave: count(['ON_LEAVE']), hours: sum('hoursWorked'), overtime: sum('overtime'),
    },
  });
});

/* ─── Work logs & timesheets ─────────────────────────────────── */

export const workLog = handler(async (req) => {
  const { employee } = await requireEmployee(req);
  const { date, hours, overtimeHours, task, description, location } = await body(req);
  return json(await upsertWorkLog(employee.id, date || todayKey(), { hours, overtimeHours, task, description, location }, employeeActor(employee)));
});

export const timesheets = handler(async (req) => {
  const { employee } = await requireEmployee(req);
  const { status } = query(req);
  return json(await listTimesheets({ employeeId: employee.id, ...(status && { status }) }));
});

export const timesheet = handler<{ id: string }>(async (req, { params }) => {
  const { employee } = await requireEmployee(req);
  return json(await getTimesheet(params.id, { employeeId: employee.id }));
});

export const updateTimesheet = handler<{ id: string }>(async (req, { params }) => {
  const { employee } = await requireEmployee(req);
  const { entries, notes } = await body(req);
  await svcUpdate(params.id, { entries, notes }, employeeActor(employee), { employeeId: employee.id });
  return json(await getTimesheet(params.id, { employeeId: employee.id }));
});

export const submitTimesheet = handler<{ id: string }>(async (req, { params }) => {
  const { employee } = await requireEmployee(req);
  await svcSubmit(employee.id, params.id, employeeActor(employee));
  return json(await getTimesheet(params.id, { employeeId: employee.id }));
});

/* ─── Leave ──────────────────────────────────────────────────── */

function leaveInput(b: any) {
  return {
    leaveType: String(b.leaveType || ''), startDate: b.startDate, endDate: b.endDate,
    halfDay: b.halfDay === true || b.halfDay === 'true', reason: b.reason ?? null,
  };
}

export const leaves = handler(async (req) => {
  const { employee } = await requireEmployee(req);
  const { status } = query(req);
  const rows = await listLeaves({ employeeId: employee.id, ...(status && { status }) });
  return json(rows.map(({ employee: _e, ...l }: any) => l));
});

export const leaveBalances = handler(async (req) => {
  const { employee } = await requireEmployee(req);
  const y = Number(query(req).year) || Number(todayKey().slice(0, 4));
  if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new HttpError(400, 'year is invalid');
  return json(await getBalances(employee.id, y));
});

export const checkLeave = handler(async (req) => {
  const { employee } = await requireEmployee(req);
  const input = leaveInput(await body(req));
  if (!input.leaveType) throw new HttpError(400, 'leaveType is required');
  const c = await svcCheck(employee.id, input);
  // Colleagues' names are not shown to employees, only the count (in warnings).
  return json({ ...c, teamOff: c.teamOff.length });
});

export const requestLeave = handler(async (req) => {
  const { employee } = await requireEmployee(req);
  const input = leaveInput(await body(req));
  if (!input.leaveType) throw new HttpError(400, 'leaveType is required');
  try {
    const leave = await svcRequest(employee.id, input, employeeActor(employee), { source: 'PORTAL' });
    return json(leave, 201);
  } catch (e) {
    // Strip colleagues' details from the attached check before it reaches the employee.
    if (e instanceof HttpError && (e.extra as any)?.check) (e.extra as any).check = { ...(e.extra as any).check, teamOff: (e.extra as any).check.teamOff?.length ?? 0 };
    throw e;
  }
});

export const cancelLeave = handler<{ id: string }>(async (req, { params }) => {
  const { employee } = await requireEmployee(req);
  const { reason } = await body(req);
  return json(await svcCancel(params.id, employeeActor(employee), { employeeId: employee.id, reason: typeof reason === 'string' ? reason.slice(0, 500) : null }));
});

export const holidays = handler(async (req) => {
  await requireEmployee(req);
  const y = Number(query(req).year) || Number(todayKey().slice(0, 4));
  return json(await getHolidays(y));
});

/* ─── Payslips ───────────────────────────────────────────────── */

export const payslips = handler(async (req) => {
  const { employee } = await requireEmployee(req);
  const rows = await prisma.payroll.findMany({
    where: { employeeId: employee.id, status: { in: [...PAYSLIP_STATUSES] } },
    orderBy: [{ year: 'desc' }, { month: 'desc' }],
    select: { id: true, month: true, year: true, grossSalary: true, netSalary: true, deductions: true, currency: true, status: true, paymentDate: true },
  });
  return json(rows);
});

export const payslip = handler<{ id: string }>(async (req, { params }) => {
  const { employee } = await requireEmployee(req);
  const p = await prisma.payroll.findFirst({
    where: { id: params.id, employeeId: employee.id, status: { in: [...PAYSLIP_STATUSES] } },
    select: {
      id: true, month: true, year: true, basicSalary: true, allowances: true, overtime: true, deductions: true,
      grossSalary: true, netSalary: true, currency: true, status: true, paymentDate: true, paymentMethod: true,
      employee: { select: { firstName: true, lastName: true, employeeId: true, designation: true, department: true, bankName: true, iban: true } },
    },
  });
  if (!p) throw new HttpError(404, 'Payslip not found');
  const general = await prisma.siteConfig.findUnique({ where: { key: 'general' } });
  const g: any = general?.value || {};
  const { iban, ...emp } = p.employee;
  return json({
    ...p,
    employee: { ...emp, ibanLast4: iban ? iban.replace(/\s/g, '').slice(-4) : null },
    company: { name: g.companyName || 'Al Khadim LLC', address: g.companyAddress || '', email: g.companyEmail || '', phone: g.companyPhone || '' },
  });
});

/* ─── Documents ──────────────────────────────────────────────── */

export const documents = handler(async (req) => {
  const { employee } = await requireEmployee(req);
  const [docs, emp, settings] = await Promise.all([
    prisma.document.findMany({
      where: { employeeId: employee.id, status: { not: 'SUPERSEDED' } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, type: true, title: true, status: true, source: true, expiryDate: true, issueDate: true, documentNo: true, mimeType: true, fileSize: true, notes: true, createdAt: true },
    }),
    prisma.employee.findUniqueOrThrow({ where: { id: employee.id }, select: COMPLIANCE_SELECT }),
    getHrSettings(),
  ]);
  const now = Date.now();
  const compliance = computeCompliance(emp, docs as any, settings);
  return json({
    data: docs.map((d) => {
      const daysLeft = d.expiryDate ? Math.ceil((d.expiryDate.getTime() - now) / 86_400_000) : null;
      const expiry = daysLeft === null ? 'none' : daysLeft < 0 ? 'expired' : daysLeft <= settings.expiringDays ? 'expiring' : 'valid';
      return { ...d, typeLabel: humanize(d.type), daysLeft, expiry };
    }),
    compliance,
    types: DOC_TYPES.filter((t) => t !== 'CV').map((t) => ({ value: t, label: humanize(t) })),
    expiringDays: settings.expiringDays,
  });
});

export const uploadDocument = handler(async (req) => {
  const { employee } = await requireEmployee(req);
  const { body: input, file } = await parseUpload(req, ['file']);
  if (!file) throw new HttpError(400, 'Please attach a file');
  try {
    const type = String(input.type || '');
    if (!DOC_TYPES.includes(type)) throw new HttpError(400, 'Choose a document type');
    const title = String(input.title || '').trim().slice(0, 200) || humanize(type);
    const expiryDate = toDate(input.expiryDate, 'expiryDate') ?? null;
    const issueDate = toDate(input.issueDate, 'issueDate') ?? null;
    if (issueDate && expiryDate && expiryDate < issueDate) throw new HttpError(400, 'Expiry date must be after the issue date');
    const doc = await prisma.document.create({
      data: {
        type: type as DocumentType, title, employeeId: employee.id,
        filePath: file.path, fileSize: file.size, mimeType: file.mimetype,
        expiryDate, issueDate,
        documentNo: String(input.documentNo || '').trim().slice(0, 100) || null,
        notes: String(input.notes || '').trim().slice(0, 1000) || null,
        uploadedBy: fullName(employee), status: 'PENDING_VERIFICATION', source: 'PORTAL',
      },
      select: { id: true, type: true, title: true, status: true, expiryDate: true, createdAt: true },
    });
    await logEmployee({
      employeeId: employee.id, category: 'DOCUMENT', action: 'uploaded',
      title: `Uploaded ${title} on the portal (pending verification)`,
      details: expiryDate ? `Expires ${expiryDate.toISOString().slice(0, 10)}` : null,
      ref: { type: 'Document', id: doc.id }, actor: employeeActor(employee),
    });
    return json(doc, 201);
  } catch (e) {
    await deleteUpload(file.path).catch(() => {});
    throw e;
  }
});

export const downloadDocument = handler<{ id: string }>(async (req, { params }) => {
  const { employee } = await requireEmployee(req);
  const doc = await prisma.document.findFirst({ where: { id: params.id, employeeId: employee.id } });
  if (!doc || !doc.filePath) throw new HttpError(404, 'Document not found');
  return fileResponse(doc.filePath, doc.title, { inline: wantsInline(req), mimeType: doc.mimeType });
});
