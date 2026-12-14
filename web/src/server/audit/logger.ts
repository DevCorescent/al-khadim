/**
 * Audit log writer.
 *
 * Entries are queued in memory and written in batches (createMany) shortly after the
 * request has finished, so logging never blocks or fails a request. Every error is
 * swallowed and counted (see `auditStats`, shown on /admin/system).
 *
 * Before migration 20261209110000_audit_logs is applied the new columns don't exist;
 * the writer then falls back to the legacy columns (staff entries only) instead of failing.
 */
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '@/lib/prisma';
import {
  getAuditContext, newRequestId, runWithAuditContext,
  type ActorType, type AuditActor, type AuditChange, type AuditContext,
} from './context';
import { describeRequest, moduleFor, type Severity } from './describe';
import { capJson, safe } from './redact';

export interface AuditEntry {
  actorType: ActorType;
  userId?: string | null;
  actorId?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  action: string;
  module: string;
  summary: string;
  entity?: string | null;
  entityId?: string | null;
  changes?: unknown;
  newData?: unknown;
  oldData?: unknown;
  method?: string | null;
  path?: string | null;
  statusCode?: number | null;
  durationMs?: number | null;
  success?: boolean;
  severity?: Severity;
  source?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt?: Date;
}

// ── state (on globalThis so hot reload keeps one queue) ─────────────────────────────
interface AuditState {
  queue: AuditEntry[];
  timer: ReturnType<typeof setTimeout> | null;
  flushing: boolean;
  legacyUntil: number;
  stats: { written: number; failed: number; dropped: number; lastWriteAt: number | null; lastError: string | null; lastErrorAt: number | null; legacyMode: boolean };
  actorCache: Map<string, { v: AuditActor; at: number }>;
  hooked?: boolean;
}
const g = globalThis as unknown as { __audit?: AuditState };
const state: AuditState = g.__audit ?? (g.__audit = {
  queue: [], timer: null, flushing: false, legacyUntil: 0,
  stats: { written: 0, failed: 0, dropped: 0, lastWriteAt: null, lastError: null, lastErrorAt: null, legacyMode: false },
  actorCache: new Map(),
});

const MAX_QUEUE = 5000;
const BATCH = 100;
const FLUSH_MS = 1000;

export const auditStats = () => ({ ...state.stats, queued: state.queue.length });

const disabled = () => process.env.AUDIT_LOG === 'off';

/** Queue one entry. Never throws. */
export function writeAudit(entry: AuditEntry): void {
  try {
    if (disabled()) return;
    if (state.queue.length >= MAX_QUEUE) { state.queue.shift(); state.stats.dropped++; }
    state.queue.push({ ...entry, createdAt: entry.createdAt || new Date() });
    if (state.queue.length >= BATCH) void flushAudit();
    else if (!state.timer) {
      state.timer = setTimeout(() => { state.timer = null; void flushAudit(); }, FLUSH_MS);
      (state.timer as any).unref?.();
    }
    if (!state.hooked) {
      state.hooked = true;
      const drain = () => { void flushAudit(); };
      // beforeExit only: a SIGTERM listener would replace Node's default exit behaviour.
      process.once?.('beforeExit', drain);
    }
  } catch { /* never throw */ }
}

const str = (v: unknown, max = 500) => (v === null || v === undefined ? null : String(v).slice(0, max));
const json = (v: unknown) => (v === undefined || v === null ? undefined : (capJson(v, 32_000) as any));

function toRow(e: AuditEntry) {
  return {
    userId: e.userId || null,
    actorType: e.actorType,
    actorId: str(e.actorId, 100),
    actorName: str(e.actorName, 200),
    actorEmail: str(e.actorEmail, 200),
    action: str(e.action, 80) || 'UNKNOWN',
    module: str(e.module, 60) || 'system',
    recordId: str(e.entityId, 100),
    entity: str(e.entity, 80),
    entityId: str(e.entityId, 100),
    summary: str(e.summary, 300),
    changes: json(e.changes),
    newData: json(e.newData),
    oldData: json(e.oldData),
    method: str(e.method, 10),
    path: str(e.path, 300),
    statusCode: e.statusCode ?? null,
    durationMs: e.durationMs ?? null,
    success: e.success ?? true,
    severity: e.severity || 'info',
    source: str(e.source, 20),
    requestId: str(e.requestId, 64),
    ipAddress: str(e.ipAddress, 64),
    userAgent: str(e.userAgent, 300),
    createdAt: e.createdAt || new Date(),
  };
}

/** Rows for a database that has not had the audit migration yet (old columns only). */
async function writeLegacy(batch: AuditEntry[]) {
  for (const e of batch) {
    if (!e.userId) continue; // old schema requires a staff user
    const newData = JSON.stringify(capJson({ summary: e.summary, path: e.path, status: e.statusCode, changes: e.changes }, 16_000));
    await prisma.$executeRaw`INSERT INTO "audit_logs" ("id","userId","action","module","recordId","newData","ipAddress","userAgent","createdAt")
      VALUES (${randomUUID()}, ${e.userId}, ${e.action}, ${e.module}, ${e.entityId ?? null}, ${newData}::jsonb, ${e.ipAddress ?? null}, ${e.userAgent ?? null}, ${e.createdAt || new Date()})`;
  }
}

const isSchemaError = (err: any) =>
  err?.code === 'P2022' || err?.code === 'P2011' || /column .* does not exist|null value in column|Unknown argument/i.test(String(err?.message || ''));

export async function flushAudit(): Promise<void> {
  if (state.flushing || !state.queue.length) return;
  state.flushing = true;
  try {
    while (state.queue.length) {
      const batch = state.queue.splice(0, BATCH);
      try {
        if (Date.now() < state.legacyUntil) await writeLegacy(batch);
        else await prisma.auditLog.createMany({ data: batch.map(toRow) as any });
        state.stats.written += batch.length;
        state.stats.lastWriteAt = Date.now();
        state.stats.legacyMode = Date.now() < state.legacyUntil;
      } catch (err: any) {
        if (isSchemaError(err) && Date.now() >= state.legacyUntil) {
          // Migration not applied yet: retry this batch with the legacy columns for 5 minutes.
          state.legacyUntil = Date.now() + 5 * 60_000;
          state.stats.legacyMode = true;
          try { await writeLegacy(batch); state.stats.written += batch.length; state.stats.lastWriteAt = Date.now(); continue; } catch { /* fall through */ }
        }
        if (err?.code === 'P2003' && Date.now() >= state.legacyUntil) {
          // A staff user in the batch was deleted before the flush (e.g. the "delete user"
          // request itself). Without this the whole batch — up to BATCH entries of other
          // requests — would be lost. Keep the actor snapshot, drop only the dangling link.
          try {
            const rows = batch.map(toRow) as any[];
            const ids = [...new Set(rows.map((r) => r.userId).filter(Boolean))] as string[];
            const existing = new Set((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((u) => u.id));
            await prisma.auditLog.createMany({ data: rows.map((r) => (r.userId && !existing.has(r.userId) ? { ...r, userId: null } : r)) });
            state.stats.written += batch.length;
            state.stats.lastWriteAt = Date.now();
            continue;
          } catch { /* fall through */ }
        }
        state.stats.failed += batch.length;
        state.stats.lastError = String(err?.message || err).slice(0, 300);
        if (!state.stats.lastErrorAt || Date.now() - state.stats.lastErrorAt > 60_000) {
          console.warn('[audit] could not write audit entries:', state.stats.lastError);
        }
        state.stats.lastErrorAt = Date.now();
      }
    }
  } finally {
    state.flushing = false;
  }
}

// ── actors ─────────────────────────────────────────────────────────────────────────
const ACTOR_TTL = 10 * 60_000;

async function cachedActor(key: string, load: () => Promise<AuditActor | null>): Promise<AuditActor | null> {
  const hit = state.actorCache.get(key);
  if (hit && Date.now() - hit.at < ACTOR_TTL) return hit.v;
  const v = await load().catch(() => null);
  if (v) {
    if (state.actorCache.size > 1000) state.actorCache.clear();
    state.actorCache.set(key, { v, at: Date.now() });
  }
  return v;
}

/** Actor from an access token (bearer header or a login response). Expired tokens still identify the caller. */
export async function actorFromToken(token?: string | null): Promise<AuditActor | null> {
  if (!token || !process.env.JWT_SECRET) return null;
  let d: any;
  try { d = jwt.verify(token, process.env.JWT_SECRET, { ignoreExpiration: true }); } catch { return null; }
  if (!d || typeof d !== 'object') return null;
  if (!d.type && typeof d.id === 'string') {
    return cachedActor(`staff:${d.id}`, async () => {
      const u = await prisma.user.findUnique({ where: { id: d.id }, select: { id: true, name: true, email: true, role: true } });
      return u ? { type: 'staff', id: u.id, userId: u.id, name: u.name, email: u.email, role: u.role } : { type: 'staff', id: d.id, userId: null };
    });
  }
  if (d.type === 'candidate' && d.candidateId) {
    return cachedActor(`candidate:${d.candidateId}`, async () => {
      const c = await prisma.candidate.findUnique({ where: { id: d.candidateId }, select: { id: true, firstName: true, lastName: true, email: true } });
      return { type: 'candidate', id: d.candidateId, name: c ? `${c.firstName} ${c.lastName}`.trim() : null, email: c?.email };
    });
  }
  if (d.type === 'client' && d.clientUserId) {
    return cachedActor(`client:${d.clientUserId}`, async () => {
      const c = await prisma.clientUser.findUnique({ where: { id: d.clientUserId }, select: { id: true, name: true, email: true } });
      return { type: 'client', id: d.clientUserId, name: c?.name, email: c?.email };
    });
  }
  if (d.type === 'employee' && d.employeeId) {
    return cachedActor(`employee:${d.employeeId}`, async () => {
      const e = await prisma.employee.findUnique({ where: { id: d.employeeId }, select: { id: true, firstName: true, lastName: true, email: true } });
      return { type: 'employee', id: d.employeeId, name: e ? `${e.firstName} ${e.lastName}`.trim() : null, email: e?.email };
    });
  }
  return null;
}

export async function actorFromStaffId(id: string): Promise<AuditActor | null> {
  return cachedActor(`staff:${id}`, async () => {
    const u = await prisma.user.findUnique({ where: { id }, select: { id: true, name: true, email: true, role: true } });
    return u ? { type: 'staff', id: u.id, userId: u.id, name: u.name, email: u.email, role: u.role } : null;
  });
}

// ── request entries ────────────────────────────────────────────────────────────────
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Successful calls that are pure noise in an audit trail. */
const QUIET_SUCCESS = /(\/refresh$|^\/api\/ai-public\/chat|\/track|analytics|pageview|beacon|heartbeat|\/ping$|\/api\/email\/(open|click))/;
const FILE_TYPES = /(text\/csv|application\/(pdf|zip|octet-stream|vnd\.openxmlformats|vnd\.ms-excel|msword|x-zip))/i;

export function isFileResponse(pathname: string, res: Response): boolean {
  const cd = res.headers.get('content-disposition') || '';
  const ct = res.headers.get('content-type') || '';
  if (/attachment/i.test(cd)) return true;
  if (FILE_TYPES.test(ct)) return true;
  return res.status < 400 && /\/(download|export)[^/]*$|\/(export|download)-/.test(pathname) && !/^image\//.test(ct);
}

/** Whether a finished request gets an audit entry (decided synchronously, before the response is sent). */
export function shouldAudit(method: string, pathname: string, res: Response, ctx: AuditContext): boolean {
  if (disabled() || ctx.skip) return false;
  const status = res.status;
  if (MUTATING.has(method)) return !(status < 400 && QUIET_SUCCESS.test(pathname));
  if (status === 403 || status >= 500) return true;
  return method === 'GET' && status < 400 && isFileResponse(pathname, res);
}

export interface FinishedRequest {
  ctx: AuditContext;
  method: string;
  pathname: string;
  search: string;
  status: number;
  startedAt: number;
  authHeader: string | null;
  ip: string | null;
  userAgent: string | null;
  isFile: boolean;
  /** Raw request body text (JSON / urlencoded only), already size-limited. */
  bodyText: Promise<string | null>;
  /** Clone of a JSON response (errors, logins), read here in the background. */
  responseClone: Response | null;
  thrownMessage?: string | null;
  internalStaffId?: string | null;
}

function parseBody(text: string | null): any {
  if (!text) return null;
  try { return JSON.parse(text); } catch { /* urlencoded */ }
  try { return Object.fromEntries(new URLSearchParams(text)); } catch { return null; }
}

/** Builds and queues the entry for a finished API request. Never throws. */
export async function recordRequest(r: FinishedRequest): Promise<void> {
  try {
    const durationMs = Date.now() - r.startedAt;
    const [bodyText, resJson] = await Promise.all([
      r.bodyText.catch(() => null),
      r.responseClone ? r.responseClone.json().catch(() => null) : Promise.resolve(null),
    ]);
    const reqBody = parseBody(bodyText);
    const error = r.thrownMessage || (r.status >= 400 ? (resJson?.error || resJson?.message || resJson?.errors?.[0]?.msg || resJson?.errors?.[0]?.message || null) : null);
    const email = typeof reqBody?.email === 'string' ? reqBody.email.trim().toLowerCase().slice(0, 200) : null;

    const d = describeRequest({
      method: r.method, pathname: r.pathname, status: r.status, changes: r.ctx.changes, error: error ? String(error).slice(0, 200) : null,
      isFile: r.isFile, email,
    });
    const o = r.ctx.override || {};

    // actor: guard-provided → AI/in-process user → bearer token → login response token → anonymous
    let actor: AuditActor | null = r.ctx.actor || null;
    if (!actor && r.internalStaffId) actor = await actorFromStaffId(r.internalStaffId);
    if (!actor && r.authHeader?.startsWith('Bearer ')) actor = await actorFromToken(r.authHeader.slice(7));
    if (!actor && resJson?.accessToken) actor = await actorFromToken(resJson.accessToken);
    if (!actor && typeof reqBody?.refreshToken === 'string') {
      try {
        const dec: any = jwt.decode(reqBody.refreshToken);
        if (dec?.id && !dec.type) actor = await actorFromStaffId(dec.id);
      } catch { /* ignore */ }
    }
    if (!actor) actor = { type: 'anonymous', email };

    const newData: Record<string, unknown> = {};
    if (reqBody && Object.keys(reqBody).length) newData.body = safe(reqBody, 8000);
    if (r.search) newData.query = safe(Object.fromEntries(new URLSearchParams(r.search)), 2000);
    if (error) newData.error = String(error).slice(0, 500);
    if (r.ctx.meta) newData.meta = safe(r.ctx.meta, 4000);
    if (r.ctx.parentRequestId) newData.parentRequestId = r.ctx.parentRequestId;
    if (actor.role) newData.actorRole = actor.role;

    writeAudit({
      actorType: actor.type,
      userId: actor.userId || null,
      actorId: actor.id || null,
      actorName: actor.name || null,
      actorEmail: actor.email || null,
      action: o.action || d.action,
      module: o.module || d.module,
      summary: o.summary || d.summary,
      entity: o.entity || d.entity,
      entityId: o.entityId || d.entityId,
      changes: r.ctx.changes.length ? r.ctx.changes : undefined,
      newData: Object.keys(newData).length ? newData : undefined,
      method: r.method,
      path: r.pathname,
      statusCode: r.status,
      durationMs,
      success: d.success,
      severity: o.severity || d.severity,
      source: r.ctx.source,
      requestId: r.ctx.requestId,
      ipAddress: r.ip,
      userAgent: r.userAgent,
    });
  } catch (err: any) {
    state.stats.failed++;
    state.stats.lastError = `build: ${String(err?.message || err).slice(0, 200)}`;
  }
}

// ── explicit events & system jobs ───────────────────────────────────────────────────
export interface AuditEventInput {
  action: string;
  module: string;
  summary: string;
  entity?: string | null;
  entityId?: string | null;
  severity?: Severity;
  success?: boolean;
  details?: unknown;
  changes?: AuditChange[];
  /** Defaults to the current request's actor, or the system job running, or "system". */
  actor?: AuditActor;
}

/** Log something that is not an HTTP request (or needs its own row). Never throws. */
export function auditEvent(e: AuditEventInput): void {
  try {
    const ctx = getAuditContext();
    const actor = e.actor || ctx?.actor || { type: 'system' as const, id: 'system', name: 'System' };
    writeAudit({
      actorType: actor.type, userId: actor.userId || null, actorId: actor.id || null, actorName: actor.name || null, actorEmail: actor.email || null,
      action: e.action, module: e.module, summary: e.summary, entity: e.entity, entityId: e.entityId,
      severity: e.severity || 'info', success: e.success ?? true,
      changes: e.changes?.length ? e.changes : undefined,
      newData: e.details === undefined ? undefined : safe(e.details, 8000),
      source: ctx?.source || 'system', requestId: ctx?.requestId,
    });
  } catch { /* never throw */ }
}

const JOB_LABEL: Record<string, string> = {
  'email-scheduler': 'Email scheduler', sweeps: 'Scheduled sweeps', automation: 'Email automation', 'audit-retention': 'Audit retention',
  'mail-outbox': 'Mail outbox', 'mail-sync': 'Mail sync',
};

/**
 * Runs a background job with a system actor. Business changes it makes are diffed by the
 * Prisma extension; one summary entry is written when it changed something (or failed).
 * `describe` can turn the job's result into a better summary.
 */
export async function runAsSystem<T>(
  job: string,
  fn: () => Promise<T>,
  opts: { module?: string; describe?: (result: T, changes: AuditChange[]) => string | null } = {},
): Promise<T> {
  const ctx: AuditContext = {
    requestId: newRequestId(), source: 'system', changes: [],
    actor: { type: 'system', id: job, name: JOB_LABEL[job] || job },
  };
  const started = Date.now();
  try {
    const result = await runWithAuditContext(ctx, fn);
    ctx.done = true;
    try {
      const custom = opts.describe?.(result, ctx.changes);
      if (custom || ctx.changes.length) {
        const counts: Record<string, number> = {};
        for (const c of ctx.changes) if (c.op !== 'more') counts[c.model] = (counts[c.model] || 0) + (c.count || 1);
        const what = Object.entries(counts).map(([m, n]) => `${n} ${m}`).join(', ');
        writeAudit({
          actorType: 'system', actorId: job, actorName: ctx.actor!.name, action: 'SYSTEM_JOB', module: opts.module || 'system',
          summary: custom || `${ctx.actor!.name} changed ${what}`,
          changes: ctx.changes.length ? ctx.changes : undefined, durationMs: Date.now() - started,
          success: true, severity: 'info', source: 'system', requestId: ctx.requestId,
        });
      }
    } catch { /* ignore */ }
    return result;
  } catch (err: any) {
    ctx.done = true;
    writeAudit({
      actorType: 'system', actorId: job, actorName: ctx.actor!.name, action: 'SYSTEM_JOB_FAILED', module: opts.module || 'system',
      summary: `${ctx.actor!.name} failed: ${String(err?.message || err).slice(0, 200)}`,
      changes: ctx.changes.length ? ctx.changes : undefined, durationMs: Date.now() - started,
      success: false, severity: 'critical', source: 'system', requestId: ctx.requestId,
    });
    throw err;
  }
}

export { moduleFor };
