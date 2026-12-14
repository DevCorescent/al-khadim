/**
 * Super Admin audit log API (/api/audit-logs). SUPER_ADMIN only.
 * Rows are written by src/server/audit (handler() + Prisma extension + system jobs).
 */
import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { requireStaff } from '../auth';
import { HttpError, body, handler, json, query } from '../http';
import { annotateAudit } from '../audit/context';
import { AUDIT_MODULES } from '../audit/describe';
import { cleanupAuditLogs, getAuditSettings, lastAuditCleanup, saveAuditSettings } from '../audit/maintenance';

const superAdmin = (req: NextRequest) => requireStaff(req, 'SUPER_ADMIN');

const LIST_SELECT = {
  id: true, createdAt: true, actorType: true, actorId: true, actorName: true, actorEmail: true, userId: true,
  action: true, module: true, summary: true, entity: true, entityId: true, method: true, path: true,
  statusCode: true, success: true, severity: true, durationMs: true, source: true,
} satisfies Prisma.AuditLogSelect;

/** The table only has the new columns once migration 20261209110000_audit_logs is applied. */
function migrationGuard(err: any): never {
  if (err?.code === 'P2022' || /column .* does not exist/i.test(String(err?.message))) {
    throw new HttpError(409, 'The audit log migration has not been applied yet. Run `npx prisma migrate deploy` and restart the server.', { needsMigration: true });
  }
  throw err;
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

function parseDate(v: unknown, endOfDay = false): Date | undefined {
  const s = str(v);
  if (!s) return undefined;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}` : s);
  return isNaN(d.getTime()) ? undefined : d;
}

/** Prisma filter from the page's query string. */
function whereFrom(q: Record<string, any>): Prisma.AuditLogWhereInput {
  const where: Prisma.AuditLogWhereInput = {};
  const and: Prisma.AuditLogWhereInput[] = [];
  const from = parseDate(q.from);
  const to = parseDate(q.to, true);
  if (from || to) where.createdAt = { ...(from && { gte: from }), ...(to && { lte: to }) };
  if (str(q.userId)) and.push({ OR: [{ userId: q.userId }, { actorId: q.userId }] });
  if (str(q.actorType)) where.actorType = q.actorType;
  if (str(q.module)) where.module = q.module;
  if (str(q.action)) where.action = q.action;
  if (q.status === 'success') where.success = true;
  if (q.status === 'failed') where.success = false;
  if (str(q.severity)) where.severity = q.severity;
  if (str(q.entity)) where.entity = q.entity;
  if (str(q.entityId)) and.push({ OR: [{ entityId: q.entityId }, { recordId: q.entityId }] });
  if (str(q.requestId)) and.push({ OR: [{ requestId: q.requestId }, { newData: { path: ['parentRequestId'], equals: q.requestId } }] });
  const text = str(q.q);
  if (text) {
    const c = { contains: text.slice(0, 100), mode: 'insensitive' as const };
    and.push({ OR: [{ summary: c }, { actorName: c }, { actorEmail: c }, { path: c }, { entityId: c }, { ipAddress: c }, { action: c }] });
  }
  if (and.length) where.AND = and;
  return where;
}

export const list = handler(async (req) => {
  await superAdmin(req);
  const q = query(req);
  const pageSize = Math.min(100, Math.max(10, Number(q.pageSize) || 25));
  const page = Math.max(1, Number(q.page) || 1);
  const where = whereFrom(q);
  try {
    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({ where, select: LIST_SELECT, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize }),
      prisma.auditLog.count({ where }),
    ]);
    annotateAudit({ skip: true });
    return json({ items, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) });
  } catch (err) { migrationGuard(err); }
});

export const get = handler<{ id: string }>(async (req, { params }) => {
  await superAdmin(req);
  try {
    const row = await prisma.auditLog.findUnique({ where: { id: params.id } });
    if (!row) throw new HttpError(404, 'Audit entry not found');
    // Other entries of the same request (AI assistant actions run as nested requests).
    const related = row.requestId
      ? await prisma.auditLog.findMany({
          where: { id: { not: row.id }, OR: [{ requestId: row.requestId }, { newData: { path: ['parentRequestId'], equals: row.requestId } }] },
          select: LIST_SELECT, orderBy: { createdAt: 'asc' }, take: 20,
        })
      : [];
    return json({ ...row, related });
  } catch (err) { migrationGuard(err); }
});

export const stats = handler(async (req) => {
  await superAdmin(req);
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const since90 = new Date(Date.now() - 90 * 86_400_000);
  try {
    const [today, failed, critical, active, modules, actions, users, oldest, total] = await Promise.all([
      prisma.auditLog.count({ where: { createdAt: { gte: startOfDay } } }),
      prisma.auditLog.count({ where: { createdAt: { gte: startOfDay }, success: false } }),
      prisma.auditLog.count({ where: { createdAt: { gte: startOfDay }, severity: 'critical' } }),
      prisma.auditLog.groupBy({
        by: ['actorType', 'actorId'],
        where: { createdAt: { gte: startOfDay }, actorType: { in: ['staff', 'candidate', 'client', 'employee'] }, actorId: { not: null } },
      }),
      prisma.auditLog.groupBy({ by: ['module'], where: { createdAt: { gte: since90 } }, _count: { _all: true } }),
      prisma.auditLog.groupBy({ by: ['action'], where: { createdAt: { gte: since90 } }, _count: { _all: true } }),
      prisma.user.findMany({ select: { id: true, name: true, email: true, role: true, isActive: true }, orderBy: { name: 'asc' } }),
      prisma.auditLog.findFirst({ orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
      prisma.auditLog.count(),
    ]);
    const moduleNames = new Set([...AUDIT_MODULES, ...modules.map((m) => m.module)]);
    annotateAudit({ skip: true });
    return json({
      today, failedToday: failed, criticalToday: critical,
      activeUsersToday: active.length,
      activeStaffToday: active.filter((a) => a.actorType === 'staff').length,
      total, oldest: oldest?.createdAt || null,
      modules: [...moduleNames].sort(),
      actions: actions.sort((a, b) => b._count._all - a._count._all).map((a) => a.action),
      users,
    });
  } catch (err) { migrationGuard(err); }
});

const csvCell = (v: unknown) => {
  if (v === null || v === undefined) return '';
  const s = v instanceof Date ? v.toISOString() : String(v);
  // Prevent CSV formula injection in spreadsheet apps.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

const EXPORT_LIMIT = 50_000;

export const exportCsv = handler(async (req) => {
  const me = await superAdmin(req);
  const q = query(req);
  const where = whereFrom(q);
  let rows;
  try {
    rows = await prisma.auditLog.findMany({
      where, orderBy: { createdAt: 'desc' }, take: EXPORT_LIMIT,
      select: { ...LIST_SELECT, ipAddress: true, userAgent: true, requestId: true },
    });
  } catch (err) { migrationGuard(err); }
  const header = ['Time (UTC)', 'Actor', 'Actor type', 'Actor email', 'Action', 'Module', 'Summary', 'Entity', 'Entity ID', 'Method', 'Path', 'Status', 'Result', 'Severity', 'Duration (ms)', 'IP address', 'User agent', 'Request ID'];
  const lines = [header.join(',')];
  for (const r of rows!) {
    lines.push([
      r.createdAt, r.actorName, r.actorType, r.actorEmail, r.action, r.module, r.summary, r.entity, r.entityId, r.method, r.path,
      r.statusCode, r.success ? 'success' : 'failed', r.severity, r.durationMs, r.ipAddress, r.userAgent, r.requestId,
    ].map(csvCell).join(','));
  }
  const filters = Object.fromEntries(Object.entries(q).filter(([k, v]) => v && !['page', 'pageSize'].includes(k)));
  annotateAudit({
    action: 'EXPORT', module: 'system', entity: 'AuditLog', severity: 'warning',
    summary: `Exported ${rows!.length} audit log entr${rows!.length === 1 ? 'y' : 'ies'} to CSV`,
    meta: { rows: rows!.length, filters, by: me.email },
  });
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response('﻿' + lines.join('\r\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="audit-log-${stamp}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
});

export const getSettings = handler(async (req) => {
  await superAdmin(req);
  return json({ ...(await getAuditSettings()), lastCleanup: lastAuditCleanup() });
});

export const updateSettings = handler(async (req) => {
  const me = await superAdmin(req);
  const b = await body(req);
  const days = Number(b.retentionDays);
  if (!Number.isFinite(days) || days < 30 || days > 3650) throw new HttpError(400, 'Retention must be between 30 and 3650 days');
  const saved = await saveAuditSettings({ retentionDays: days }, me.id);
  annotateAudit({ summary: `Set audit log retention to ${saved.retentionDays} days`, action: 'UPDATE', entity: 'SiteConfig', severity: 'critical' });
  return json(saved);
});

export const cleanup = handler(async (req) => {
  await superAdmin(req);
  const deleted = await cleanupAuditLogs();
  annotateAudit({ summary: `Ran audit log retention cleanup (${deleted} removed)`, action: 'RUN', severity: 'warning' });
  return json({ deleted });
});
