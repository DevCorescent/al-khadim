// Compliance centre: employees × key documents matrix, KPIs, renewals queue, settings.
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { HttpError, body, handler, json, query } from '../http';
import { logEmployee, staffActor } from '../hr/employeeLog';
import {
  COMPLIANCE_SELECT, DOC_LITE_SELECT, KEY_DOCS, KEY_DOC_BY_TYPE, MATRIX_KEYS, computeCompliance, getHrSettings, saveHrSettings,
} from '../hr/compliance';
import { csvResponse, currentAssignment, fmtDay, fullName, toCsv } from '../hr/employees';

const LIVE_STATUSES = ['ACTIVE', 'ON_LEAVE', 'INACTIVE'] as const;

export async function complianceSnapshot(filters: { clientId?: string; department?: string; employmentType?: string; search?: string; status?: string } = {}) {
  const where: any = { status: { in: filters.status ? String(filters.status).split(',') : [...LIVE_STATUSES] } };
  if (filters.department) where.department = { equals: filters.department, mode: 'insensitive' };
  if (filters.employmentType) where.employmentType = filters.employmentType;
  if (filters.clientId) where.OR = [{ clientId: filters.clientId }, { outsourcings: { some: { clientId: filters.clientId, isActive: true } } }];
  if (filters.search) {
    where.AND = [{
      OR: [
        { firstName: { contains: filters.search, mode: 'insensitive' } },
        { lastName: { contains: filters.search, mode: 'insensitive' } },
        { employeeId: { contains: filters.search, mode: 'insensitive' } },
      ],
    }];
  }
  const [employees, settings] = await Promise.all([
    prisma.employee.findMany({
      where,
      take: 5000,
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      select: {
        id: true, employeeId: true, firstName: true, lastName: true, designation: true, department: true, status: true, photo: true, email: true,
        ...COMPLIANCE_SELECT,
        documents: { select: DOC_LITE_SELECT },
        outsourcings: { select: { id: true, clientId: true, clientName: true, siteLocation: true, startDate: true, endDate: true, isActive: true, client: { select: { companyName: true } } } },
      },
    }),
    getHrSettings(),
  ]);
  const now = new Date();
  const rows = employees.map((e) => {
    const c = computeCompliance(e, e.documents, settings, now, MATRIX_KEYS);
    const a = currentAssignment(e.outsourcings, now);
    return {
      id: e.id, employeeId: e.employeeId, name: fullName(e), designation: e.designation, department: e.department, status: e.status,
      employmentType: e.employmentType, photo: e.photo, email: e.email,
      client: a ? (a.client?.companyName || a.clientName) : null, clientId: a?.clientId || null, site: a?.siteLocation || null,
      score: c.score, mandatoryCount: c.mandatoryCount, validCount: c.validCount, nextExpiry: c.nextExpiry,
      cells: Object.fromEntries(c.items.map((i) => [i.key, i])),
    };
  });

  const kpis = { expired: 0, d30: 0, d60: 0, d90: 0, missing: 0, renewal: 0, pending: 0, avgScore: 0, fullyCompliant: 0, employees: rows.length };
  const queue: any[] = [];
  for (const r of rows) {
    if (r.score === 100) kpis.fullyCompliant++;
    kpis.avgScore += r.score;
    for (const i of Object.values(r.cells)) {
      if (!i.mandatory && !i.expiry) continue;
      if (i.state === 'missing' && i.mandatory) kpis.missing++;
      if (i.state === 'pending') kpis.pending++;
      if (i.state === 'renewal') kpis.renewal++;
      if (i.daysLeft !== null) {
        if (i.daysLeft < 0) kpis.expired++;
        else {
          if (i.daysLeft <= 30) kpis.d30++;
          if (i.daysLeft <= 60) kpis.d60++;
          if (i.daysLeft <= 90) kpis.d90++;
        }
        if (i.daysLeft <= 90 || i.state === 'renewal') {
          queue.push({
            employeeId: r.id, employeeCode: r.employeeId, name: r.name, client: r.client, designation: r.designation,
            key: i.key, label: i.label, expiry: i.expiry, daysLeft: i.daysLeft, state: i.state, mandatory: i.mandatory,
            docId: i.docId, docStatus: i.docStatus, number: i.number,
          });
        }
      }
    }
  }
  kpis.avgScore = rows.length ? Math.round(kpis.avgScore / rows.length) : 100;
  queue.sort((a, b) => a.daysLeft - b.daysLeft);
  return { rows, kpis, queue, settings };
}

/** GET /api/hr/compliance?clientId&department&employmentType&search&format=csv */
export const matrix = handler(async (req) => {
  await requirePermission(req, 'employees', 'view', ['documents', 'view']);
  const q = query(req);
  const snap = await complianceSnapshot(q);
  const columns = MATRIX_KEYS.map((k) => ({ key: k, label: KEY_DOC_BY_TYPE[k].label, short: KEY_DOC_BY_TYPE[k].short }));
  if (q.format === 'csv') {
    const header = ['Code', 'Employee', 'Designation', 'Department', 'Client', 'Type', 'Score %',
      ...columns.flatMap((c) => [`${c.label} status`, `${c.label} expiry`])];
    const rows = snap.rows.map((r) => [
      r.employeeId, r.name, r.designation, r.department, r.client, r.employmentType, r.score,
      ...columns.flatMap((c) => {
        const cell = r.cells[c.key];
        return [cell ? `${cell.state}${cell.mandatory ? '' : ' (optional)'}` : '', cell?.expiry ? cell.expiry.slice(0, 10) : ''];
      }),
    ]);
    return csvResponse(`compliance-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(header, rows));
  }
  return json({ columns, ...snap });
});

/** GET /api/hr/compliance/settings */
export const getSettings = handler(async (req) => {
  await requirePermission(req, 'employees', 'view', ['documents', 'view']);
  return json({ ...(await getHrSettings()), documents: KEY_DOCS.map((d) => ({ key: d.key, label: d.label })) });
});

/** PUT /api/hr/compliance/settings — { mandatoryDocuments: { OUTSOURCED: [], INTERNAL: [] }, expiringDays } */
export const putSettings = handler(async (req) => {
  const user = await requirePermission(req, 'employees', 'edit');
  const input = (await body(req)) || {};
  return json(await saveHrSettings(input, user.name));
});

/**
 * POST /api/hr/compliance/renewal — { employeeId, key, notes? }
 * Marks a key document as "renewal in progress". When an uploaded document
 * exists it changes its status; when the item is only recorded on the employee
 * (no upload yet), a file-less tracking record is created which the renewed
 * upload later supersedes.
 */
export const startRenewal = handler(async (req) => {
  const user = await requirePermission(req, 'documents', 'upload', ['employees', 'edit']);
  const { employeeId, key, notes } = (await body(req)) || {};
  const def = KEY_DOC_BY_TYPE[key];
  if (!def) throw new HttpError(400, 'Unknown document');
  const emp: any = await prisma.employee.findUnique({ where: { id: String(employeeId) } });
  if (!emp) throw new HttpError(404, 'Employee not found');
  const existing = await prisma.document.findFirst({
    where: { employeeId: emp.id, type: key as any, status: { in: ['VALID', 'RENEWAL_IN_PROGRESS'] } },
    orderBy: [{ expiryDate: 'desc' }, { createdAt: 'desc' }],
  });
  let doc;
  if (existing) {
    if (existing.status === 'RENEWAL_IN_PROGRESS') return json(existing);
    doc = await prisma.document.update({
      where: { id: existing.id },
      data: { status: 'RENEWAL_IN_PROGRESS', ...(notes && { notes: existing.notes ? `${existing.notes}\n${notes}` : notes }) },
    });
  } else {
    doc = await prisma.document.create({
      data: {
        employeeId: emp.id, type: key as any, title: `${def.label} — renewal in progress`, filePath: '',
        expiryDate: def.expiryField ? emp[def.expiryField] || null : null, documentNo: def.numberField ? emp[def.numberField] || null : null,
        status: 'RENEWAL_IN_PROGRESS', uploadedBy: user.name, notes: notes || 'Tracking record — no file attached yet', source: 'ADMIN',
      },
    });
  }
  await logEmployee({
    employeeId: emp.id, category: 'DOCUMENT', action: 'renewal_started',
    title: `${def.label} renewal started`, details: [doc.expiryDate && `Current expiry ${fmtDay(doc.expiryDate)}`, notes].filter(Boolean).join(' — ') || null,
    ref: { type: 'Document', id: doc.id }, actor: staffActor(user),
  });
  return json(doc, existing ? 200 : 201);
});
