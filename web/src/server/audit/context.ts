/**
 * Per-request audit context (AsyncLocalStorage).
 *
 * `handler()` in src/server/http.ts opens a context for every API request; the auth
 * guards (src/server/auth.ts) record who the actor is, and the Prisma audit extension
 * (./prismaAudit.ts) appends field-level changes to it. When the request finishes, the
 * logger turns the context into one AuditLog row.
 *
 * Background jobs (email scheduler, sweeps, automations) run inside `runAsSystem`, so
 * their changes are attributed to a system actor.
 *
 * Kept free of Prisma / Next imports so src/lib/prisma.ts can import it.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

export type ActorType = 'staff' | 'candidate' | 'client' | 'employee' | 'system' | 'anonymous';

export interface AuditActor {
  type: ActorType;
  /** Id of the principal (User / Candidate / ClientUser / Employee id, or job name for system). */
  id?: string | null;
  /** Staff user id (FK to users) — staff actors only. */
  userId?: string | null;
  name?: string | null;
  email?: string | null;
  role?: string | null;
}

export interface AuditChange {
  model: string;
  op: string;
  id?: string | null;
  label?: string | null;
  /** Field-level diff (updates) or the redacted values (creates/deletes). */
  fields?: { field: string; from?: unknown; to?: unknown }[];
  /** For updateMany/deleteMany/createMany: rows affected. */
  count?: number;
  where?: unknown;
}

export interface AuditContext {
  requestId: string;
  source: 'http' | 'ai' | 'system';
  actor?: AuditActor;
  changes: AuditChange[];
  /** Set once the request's entry has been built; later changes are ignored. */
  done?: boolean;
  /** Request that started this one (AI assistant calling a controller in-process). */
  parentRequestId?: string;
  /** Free-form extras a controller can attach (e.g. { exportRows: 120 }). */
  meta?: Record<string, unknown>;
  /** Overrides a controller can set for the request's entry. */
  override?: { action?: string; summary?: string; severity?: 'info' | 'warning' | 'critical'; module?: string; entity?: string; entityId?: string };
  /** Skip logging this request entirely. */
  skip?: boolean;
}

// One storage per process, even when Next dev re-evaluates modules.
const g = globalThis as unknown as { __auditAls?: AsyncLocalStorage<AuditContext> };
export const auditStorage: AsyncLocalStorage<AuditContext> = g.__auditAls ?? (g.__auditAls = new AsyncLocalStorage<AuditContext>());

export const newRequestId = () => randomUUID();

export function getAuditContext(): AuditContext | undefined {
  return auditStorage.getStore();
}

export function runWithAuditContext<T>(ctx: AuditContext, fn: () => T): T {
  return auditStorage.run(ctx, fn);
}

/** Called by the auth guards once the principal is known. Never throws. */
export function setAuditActor(actor: AuditActor): void {
  const ctx = auditStorage.getStore();
  if (ctx && !ctx.done) ctx.actor = actor;
}

/**
 * Lets a controller describe its request better than the automatic summary, e.g.
 * `annotateAudit({ action: 'EXPORT', summary: 'Exported 120 invoices to CSV' })`.
 */
export function annotateAudit(o: AuditContext['override'] & { meta?: Record<string, unknown>; skip?: boolean }): void {
  const ctx = auditStorage.getStore();
  if (!ctx || ctx.done) return;
  const { meta, skip, ...override } = o;
  ctx.override = { ...ctx.override, ...override };
  if (meta) ctx.meta = { ...ctx.meta, ...meta };
  if (skip !== undefined) ctx.skip = skip;
}
