// Documents: upload, verification, renewal chains, preview/download.
import path from 'path';
import { prisma } from '@/lib/prisma';
import { DocumentType } from '@/generated/prisma/client';
import { requirePermission } from '../permissions';
import { HttpError, body, handler, json, query } from '../http';
import { absoluteUploadPath, parseUpload } from '../upload';
import { pickFields, toDate } from '../validate';
import { deleteUpload, readUpload } from '../storage';
import { diffFields, logEmployee, staffActor, type FieldChange } from '../hr/employeeLog';
import { KEY_DOC_BY_TYPE } from '../hr/compliance';
import { fmtDay, humanize } from '../hr/employees';

const TYPES = Object.values(DocumentType) as string[];
export const DOC_STATUSES = ['VALID', 'PENDING_VERIFICATION', 'REJECTED', 'RENEWAL_IN_PROGRESS', 'SUPERSEDED'];
const FIELDS = ['type', 'title', 'employeeId', 'candidateId', 'notes', 'expiryDate', 'documentNo', 'issueDate', 'issuingAuthority', 'status'];
const DAY = 86_400_000;

/** Disk path of a stored file, or null when it lies outside uploads/ (e.g. absolute paths saved by the Express API). */
function diskPath(stored: string): string | null {
  try {
    return absoluteUploadPath(stored);
  } catch {
    return null;
  }
}

const docLabel = (d: { title?: string | null; type: string }) => d.title || humanize(d.type);

export const list = handler(async (req) => {
  await requirePermission(req, 'documents', 'view');
  const { employeeId, candidateId, type, status, expiry, search, owner } = query(req);
  const where: any = {};
  if (employeeId) where.employeeId = employeeId;
  if (candidateId) where.candidateId = candidateId;
  if (owner === 'employee') where.employeeId = { not: null };
  if (owner === 'candidate') where.candidateId = { not: null };
  if (type) where.type = type;
  if (status) where.status = status;
  const now = new Date();
  if (expiry === 'expired') where.expiryDate = { lt: now };
  else if (expiry === 'expiring') where.expiryDate = { gte: now, lte: new Date(now.getTime() + 30 * DAY) };
  if (search) {
    where.OR = [
      { title: { contains: search, mode: 'insensitive' } },
      { documentNo: { contains: search, mode: 'insensitive' } },
      { employee: { is: { OR: [{ firstName: { contains: search, mode: 'insensitive' } }, { lastName: { contains: search, mode: 'insensitive' } }, { employeeId: { contains: search, mode: 'insensitive' } }] } } },
    ];
  }
  const docs = await prisma.document.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 5000,
    include: {
      employee: { select: { id: true, firstName: true, lastName: true, employeeId: true } },
      candidate: { select: { id: true, firstName: true, lastName: true } },
    },
  });
  return json(docs);
});

/** Whitelisted, validated document fields from the upload form. */
async function documentData(input: any, partial = false) {
  const data: any = pickFields(input || {}, FIELDS);
  if (!partial || data.title !== undefined) {
    if (!data.title || !String(data.title).trim()) throw new HttpError(400, 'title is required');
  }
  if (!partial || data.type !== undefined) {
    if (!TYPES.includes(data.type)) throw new HttpError(400, `type must be one of: ${TYPES.join(', ')}`);
  }
  if (data.status !== undefined && !DOC_STATUSES.includes(data.status)) throw new HttpError(400, 'Invalid status');
  // The form's "None" option posts an empty id.
  if (!partial || data.employeeId !== undefined) data.employeeId = data.employeeId || null;
  if (!partial || data.candidateId !== undefined) data.candidateId = data.candidateId || null;
  for (const f of ['expiryDate', 'issueDate']) if (!partial || data[f] !== undefined) data[f] = toDate(data[f], f) ?? null;
  for (const f of ['documentNo', 'issuingAuthority', 'notes']) if (data[f] === '') data[f] = null;
  if (data.issueDate && data.expiryDate && data.expiryDate < data.issueDate) throw new HttpError(400, 'Expiry date must be after the issue date');
  if (data.employeeId && !(await prisma.employee.findUnique({ where: { id: data.employeeId }, select: { id: true } }))) {
    throw new HttpError(400, 'Employee not found');
  }
  if (data.candidateId && !(await prisma.candidate.findUnique({ where: { id: data.candidateId }, select: { id: true } }))) {
    throw new HttpError(400, 'Candidate not found');
  }
  return data;
}

/**
 * Keeps the employee's own expiry/number columns in step with a VALID key
 * document (passport, visa …) when the document is newer. Returns the changes.
 */
async function syncEmployeeFields(doc: { employeeId: string | null; type: string; status: string; expiryDate: Date | null; documentNo: string | null }): Promise<FieldChange[]> {
  if (!doc.employeeId || doc.status !== 'VALID') return [];
  const def = KEY_DOC_BY_TYPE[doc.type];
  if (!def || def.key === 'CONTRACT') return [];
  const emp: any = await prisma.employee.findUnique({ where: { id: doc.employeeId } });
  if (!emp) return [];
  const data: any = {};
  const changes: FieldChange[] = [];
  if (def.expiryField && doc.expiryDate && (!emp[def.expiryField] || doc.expiryDate > emp[def.expiryField])) {
    data[def.expiryField] = doc.expiryDate;
    changes.push({ field: def.expiryField, label: `${def.label} expiry`, from: emp[def.expiryField]?.toISOString().slice(0, 10) ?? null, to: doc.expiryDate.toISOString().slice(0, 10) });
  }
  if (def.numberField && doc.documentNo && emp[def.numberField] !== doc.documentNo && (data[def.expiryField || ''] || !emp[def.numberField])) {
    data[def.numberField] = doc.documentNo;
    changes.push({ field: def.numberField, label: `${def.label} number`, from: emp[def.numberField] ?? null, to: doc.documentNo });
  }
  if (Object.keys(data).length) await prisma.employee.update({ where: { id: emp.id }, data });
  return changes;
}

/** Marks the document a renewal replaces as SUPERSEDED (once the renewal is valid). */
async function supersede(doc: { id: string; replacesId: string | null; status: string; employeeId: string | null }, actor: any) {
  if (!doc.replacesId || doc.status !== 'VALID') return;
  const old = await prisma.document.findUnique({ where: { id: doc.replacesId } });
  if (!old || old.status === 'SUPERSEDED') return;
  await prisma.document.update({ where: { id: old.id }, data: { status: 'SUPERSEDED' } });
  if (old.employeeId) {
    await logEmployee({
      employeeId: old.employeeId, category: 'DOCUMENT', action: 'superseded',
      title: `${docLabel(old)} superseded by renewal`, ref: { type: 'Document', id: old.id }, actor,
    });
  }
}

export const create = handler(async (req) => {
  const user = await requirePermission(req, 'documents', 'upload');
  const { body: input, file } = await parseUpload(req, ['file']);
  if (!file) return json({ error: 'File is required' }, 400);
  try {
    const fields = await documentData(input);
    const data: any = {
      ...fields,
      status: fields.status || 'VALID',
      filePath: file.path,
      fileSize: file.size,
      mimeType: file.mimetype,
      uploadedBy: user.name,
      source: 'ADMIN',
    };
    if (data.status === 'VALID') { data.verifiedById = user.id; data.verifiedAt = new Date(); }
    if (input?.replacesId) {
      const old = await prisma.document.findUnique({ where: { id: String(input.replacesId) } });
      if (!old) throw new HttpError(400, 'Document being renewed was not found');
      data.replacesId = old.id;
    }
    const doc = await prisma.document.create({ data });
    if (doc.employeeId) {
      const synced = await syncEmployeeFields(doc);
      await logEmployee({
        employeeId: doc.employeeId, category: 'DOCUMENT', action: doc.replacesId ? 'renewed' : 'uploaded',
        title: `${docLabel(doc)} ${doc.replacesId ? 'renewed' : 'uploaded'}${doc.expiryDate ? ` — valid until ${fmtDay(doc.expiryDate)}` : ''}`,
        details: [doc.documentNo && `No. ${doc.documentNo}`, doc.issuingAuthority && `Issued by ${doc.issuingAuthority}`].filter(Boolean).join(' · ') || null,
        changes: synced, ref: { type: 'Document', id: doc.id }, actor: staffActor(user),
      });
    }
    await supersede(doc, staffActor(user));
    return json(doc, 201);
  } catch (err: any) {
    // Don't leave the stored file behind when the record isn't created.
    if (diskPath(file.path)) await deleteUpload(file.path);
    if (err instanceof HttpError) throw err;
    return json({ error: err.message }, 400);
  }
});

/** POST /api/documents/:id/renew — upload the renewed document; the old one is superseded. */
export const renew = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'documents', 'upload');
  const old = await prisma.document.findUnique({ where: { id: params.id } });
  if (!old) return json({ error: 'Document not found' }, 404);
  const { body: input, file } = await parseUpload(req, ['file']);
  if (!file) return json({ error: 'File is required' }, 400);
  try {
    const fields = await documentData({
      type: old.type, title: old.title, employeeId: old.employeeId, candidateId: old.candidateId,
      issuingAuthority: old.issuingAuthority, ...input,
    });
    const doc = await prisma.document.create({
      data: {
        ...fields, status: fields.status || 'VALID', replacesId: old.id,
        filePath: file.path, fileSize: file.size, mimeType: file.mimetype, uploadedBy: user.name, source: 'ADMIN',
        ...((fields.status || 'VALID') === 'VALID' && { verifiedById: user.id, verifiedAt: new Date() }),
      } as any,
    });
    if (doc.employeeId) {
      const synced = await syncEmployeeFields(doc);
      const changes: FieldChange[] = [
        { field: 'expiryDate', label: `${docLabel(doc)} expiry`, from: old.expiryDate?.toISOString().slice(0, 10) ?? null, to: doc.expiryDate?.toISOString().slice(0, 10) ?? null },
        ...synced.filter((c) => !c.field.toLowerCase().includes('expiry')),
      ];
      await logEmployee({
        employeeId: doc.employeeId, category: 'DOCUMENT', action: 'renewed',
        title: `${docLabel(doc)} renewed${doc.expiryDate ? ` until ${fmtDay(doc.expiryDate)}` : ''}`,
        changes, ref: { type: 'Document', id: doc.id }, actor: staffActor(user),
      });
    }
    await supersede(doc, staffActor(user));
    return json(doc, 201);
  } catch (err: any) {
    if (diskPath(file.path)) await deleteUpload(file.path);
    if (err instanceof HttpError) throw err;
    return json({ error: err.message }, 400);
  }
});

/** PUT /api/documents/:id — edit details (no file change). */
export const update = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'documents', 'upload');
  const existing = await prisma.document.findUnique({ where: { id: params.id } });
  if (!existing) return json({ error: 'Document not found' }, 404);
  const data = await documentData(await body(req), true);
  delete data.employeeId; delete data.candidateId; delete data.status; // owner & status change through their own actions
  const doc = await prisma.document.update({ where: { id: params.id }, data });
  if (doc.employeeId) {
    const labels: Record<string, string> = { title: 'Title', type: 'Type', documentNo: 'Document no.', issueDate: 'Issue date', expiryDate: 'Expiry date', issuingAuthority: 'Issuing authority', notes: 'Notes' };
    const changes = diffFields(existing, data, labels);
    const synced = await syncEmployeeFields(doc);
    if (changes.length || synced.length) {
      await logEmployee({
        employeeId: doc.employeeId, category: 'DOCUMENT', action: 'updated', title: `${docLabel(doc)} details updated`,
        changes: [...changes, ...synced], ref: { type: 'Document', id: doc.id }, actor: staffActor(user),
      });
    }
  }
  return json(doc);
});

/**
 * POST /api/documents/:id/status — { status, notes? }: verify (VALID), reject,
 * mark renewal in progress, or back to pending.
 */
export const setStatus = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'documents', 'upload');
  const { status, notes } = (await body(req)) || {};
  if (!DOC_STATUSES.includes(status)) throw new HttpError(400, 'Invalid status');
  const existing = await prisma.document.findUnique({ where: { id: params.id } });
  if (!existing) return json({ error: 'Document not found' }, 404);
  if (existing.status === status) return json(existing);
  const data: any = { status };
  if (status === 'VALID' || status === 'REJECTED') { data.verifiedById = user.id; data.verifiedAt = new Date(); }
  if (notes) data.notes = existing.notes ? `${existing.notes}\n${notes}` : notes;
  const doc = await prisma.document.update({ where: { id: params.id }, data });
  const verbs: Record<string, string> = {
    VALID: 'verified', REJECTED: 'rejected', RENEWAL_IN_PROGRESS: 'marked renewal in progress',
    PENDING_VERIFICATION: 'sent back for verification', SUPERSEDED: 'marked superseded',
  };
  if (doc.employeeId) {
    const synced = await syncEmployeeFields(doc);
    await logEmployee({
      employeeId: doc.employeeId, category: 'DOCUMENT', action: status === 'VALID' ? 'verified' : status.toLowerCase(),
      title: `${docLabel(doc)} ${verbs[status]}`, details: notes || null,
      changes: [{ field: 'status', label: 'Document status', from: existing.status, to: status }, ...synced],
      ref: { type: 'Document', id: doc.id }, actor: staffActor(user),
    });
  }
  await supersede(doc, staffActor(user));
  return json(doc);
});

/** GET /api/documents/:id/history — the renewal chain (newest first). */
export const history = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'documents', 'view');
  const start = await prisma.document.findUnique({ where: { id: params.id } });
  if (!start) return json({ error: 'Document not found' }, 404);
  const chain = [start];
  // Walk forward (renewals of this doc) then backward (what it replaced).
  let cur = start;
  for (let i = 0; i < 50; i++) {
    const next = await prisma.document.findFirst({ where: { replacesId: cur.id }, orderBy: { createdAt: 'desc' } });
    if (!next) break;
    chain.unshift(next); cur = next;
  }
  cur = start;
  for (let i = 0; i < 50 && cur.replacesId; i++) {
    const prev = await prisma.document.findUnique({ where: { id: cur.replacesId } });
    if (!prev) break;
    chain.push(prev); cur = prev;
  }
  return json(chain);
});

export const download = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'documents', 'view');
  const doc = await prisma.document.findUnique({ where: { id: params.id } });
  if (!doc) return json({ error: 'Document not found' }, 404);
  const inline = query(req).inline === '1';
  if (!doc.filePath) throw new HttpError(404, 'No file is attached to this record');

  let data: Buffer;
  try {
    if (!diskPath(doc.filePath)) throw new Error('outside uploads/');
    data = await readUpload(doc.filePath);
  } catch {
    throw new HttpError(404, 'File not found');
  }
  // The title rarely carries an extension; add the stored file's so the download opens.
  const ext = path.extname(doc.filePath);
  const title = doc.title || 'download';
  const name = ext && !title.toLowerCase().endsWith(ext.toLowerCase()) ? `${title}${ext}` : title;
  const asciiName = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return new Response(new Uint8Array(data), {
    headers: {
      'Content-Type': doc.mimeType || 'application/octet-stream',
      'Content-Length': String(data.length),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

export const remove = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'documents', 'delete');
  try {
    const doc = await prisma.document.findUnique({ where: { id: params.id } });
    if (!doc) return json({ error: 'Document not found' }, 404);
    // Keep the renewal chain intact: point renewals of this doc at what it replaced.
    await prisma.document.updateMany({ where: { replacesId: doc.id }, data: { replacesId: doc.replacesId } });
    if (diskPath(doc.filePath)) await deleteUpload(doc.filePath);
    await prisma.document.delete({ where: { id: params.id } });
    if (doc.employeeId) {
      await logEmployee({
        employeeId: doc.employeeId, category: 'DOCUMENT', action: 'deleted',
        title: `${docLabel(doc)} deleted`, details: doc.expiryDate ? `Was valid until ${fmtDay(doc.expiryDate)}` : null,
        actor: staffActor(user),
      });
    }
    return json({ message: 'Document deleted' });
  } catch (err: any) {
    return json({ error: err.message }, 400);
  }
});

// Expiry alerts
export const expiring = handler(async (req) => {
  await requirePermission(req, 'documents', 'view');
  const thirtyDaysFromNow = new Date();
  thirtyDaysFromNow.setDate(thirtyDaysFromNow.getDate() + 30);
  const docs = await prisma.document.findMany({
    where: { expiryDate: { lte: thirtyDaysFromNow, gte: new Date() }, status: { notIn: ['SUPERSEDED', 'REJECTED'] } },
    include: {
      employee: { select: { firstName: true, lastName: true } },
      candidate: { select: { firstName: true, lastName: true } },
    },
    orderBy: { expiryDate: 'asc' },
  });
  return json(docs);
});
