/**
 * Prisma query extension that records field-level before/after values of every
 * business write made inside an audit context (an API request or a system job).
 *
 * The changes are attached to the current AuditContext; the request's single AuditLog
 * row carries them in `changes`. Nothing is written here and every failure is swallowed,
 * so the extension can never break or block a query (the only added cost is one
 * findUnique before an update/upsert, capped at BEFORE_TIMEOUT_MS).
 *
 * Wired in src/lib/prisma.ts. Disable with AUDIT_DIFFS=off.
 */
import { getAuditContext, type AuditChange } from './context';
import { REDACTED, isSecretKey, redact } from './redact';

/** Internal / high-volume tables that are never diffed. */
const SKIP_MODELS = new Set([
  'AuditLog', 'OtpCode', 'ScheduledEmail', 'ChatMessage', 'ChatConversation', 'ProfileShareEvent',
  'EmailAutomationRun', 'CandidateEditHistory', 'RefreshToken',
  // Personal mailboxes: message bodies and sealed credentials never go into audit diffs
  // (connect/disconnect and sends are audited at the request level only).
  'MailAccount', 'MailFolder', 'MailMessage', 'MailOutbox', 'MailLabel', 'MailUpload',
]);
/** Future analytics/session/log tables are skipped by name too. */
const SKIP_PATTERN = /(PageView|Analytics|Session|Visit|EmailLog|EmailEvent|TrackingEvent|Heartbeat|Metric)/;

const WRITE_OPS = new Set([
  'create', 'createMany', 'createManyAndReturn', 'update', 'updateMany', 'updateManyAndReturn',
  'upsert', 'delete', 'deleteMany',
]);

const IGNORED_FIELDS = new Set(['updatedAt', 'createdAt']);
const MAX_CHANGES_PER_REQUEST = 40;
const MAX_FIELDS = 40;
const BEFORE_TIMEOUT_MS = 1500;

const lcFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export function shouldAuditModel(model?: string): boolean {
  return !!model && !SKIP_MODELS.has(model) && !SKIP_PATTERN.test(model);
}

/** Human label for a record: invoice number, title, name, email… */
export function recordLabel(row: any): string | null {
  if (!row || typeof row !== 'object') return null;
  for (const k of ['invoiceNo', 'expenseNo', 'entryNo', 'creditNoteNo', 'documentNo', 'number', 'title', 'name', 'subject', 'label']) {
    const v = row[k];
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 120);
  }
  if (typeof row.firstName === 'string') return `${row.firstName} ${row.lastName || ''}`.trim().slice(0, 120);
  if (typeof row.email === 'string' && row.email) return row.email.slice(0, 120);
  if (typeof row.key === 'string' && row.key) return row.key.slice(0, 120);
  return null;
}

/** Scalar-ish value (skip nested relation objects/arrays returned by include). */
function isScalar(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  if (v instanceof Date) return true;
  const t = typeof v;
  if (t !== 'object') return t !== 'function';
  // Decimal
  if ((v as any)?.constructor?.name?.includes('Decimal')) return true;
  return false;
}

function norm(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  if (v && typeof v === 'object') {
    if ((v as any)?.constructor?.name?.includes('Decimal')) return String(v);
    try { return JSON.stringify(v); } catch { return String(v); }
  }
  return String(v ?? null);
}

function fieldValue(key: string, v: unknown) {
  if (isSecretKey(key)) return v === null || v === undefined || v === '' ? null : REDACTED;
  return redact(v);
}

/** A relation pulled in by `include` (object/array of objects with an id) rather than a column. */
function isRelation(v: unknown): boolean {
  if (!v || typeof v !== 'object' || v instanceof Date || isScalar(v)) return false;
  const first = Array.isArray(v) ? v[0] : v;
  return !!first && typeof first === 'object' && 'id' in (first as object);
}

/**
 * Field-level diff between the row before and after an update. Only columns present
 * in `before` (a full row) are compared; Json columns are compared by value.
 */
export function diffRows(before: any, after: any): { field: string; from?: unknown; to?: unknown }[] {
  const out: { field: string; from?: unknown; to?: unknown }[] = [];
  if (!before || !after || typeof after !== 'object') return out;
  for (const key of Object.keys(after)) {
    if (IGNORED_FIELDS.has(key) || !Object.prototype.hasOwnProperty.call(before, key)) continue;
    const a = after[key];
    const b = before[key];
    if (norm(a) === norm(b)) continue;
    out.push({ field: key, from: fieldValue(key, b ?? null), to: fieldValue(key, a ?? null) });
    if (out.length >= MAX_FIELDS) break;
  }
  return out;
}

/** Fields written by an update when the previous row is unknown. */
function dataFields(data: any): { field: string; to?: unknown }[] {
  if (!data || typeof data !== 'object') return [];
  return Object.keys(data)
    .filter((k) => !IGNORED_FIELDS.has(k) && !isRelation(data[k]) && !(data[k] && typeof data[k] === 'object' && ('connect' in data[k] || 'create' in data[k] || 'disconnect' in data[k])))
    .slice(0, MAX_FIELDS)
    .map((k) => ({ field: k, to: fieldValue(k, data[k]) }));
}

/** Non-empty column values of a row (creates / deletes). */
function snapshot(row: any): { field: string; from?: unknown; to?: unknown }[] {
  if (!row || typeof row !== 'object') return [];
  const out: { field: string; to?: unknown }[] = [];
  for (const key of Object.keys(row)) {
    if (IGNORED_FIELDS.has(key)) continue;
    const v = row[key];
    if (v === null || v === undefined || v === '' || isRelation(v)) continue;
    out.push({ field: key, to: fieldValue(key, v) });
    if (out.length >= MAX_FIELDS) break;
  }
  return out;
}

function push(change: AuditChange) {
  const ctx = getAuditContext();
  if (!ctx || ctx.done) return;
  if (ctx.changes.length >= MAX_CHANGES_PER_REQUEST) {
    const last = ctx.changes[ctx.changes.length - 1];
    if (last?.op === 'more') last.count = (last.count || 0) + 1;
    else ctx.changes.push({ model: '…', op: 'more', count: 1 });
    return;
  }
  ctx.changes.push(change);
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(null); });
  });
}

type QueryParams = { model?: string; operation: string; args: any; query: (args: any) => Promise<any> };

/**
 * `$allOperations` hook. `base` is the un-extended client, used for the "before" read
 * so the read itself is never audited.
 */
export function auditQueryHook(base: () => any) {
  return async function auditOperation({ model, operation, args, query }: QueryParams): Promise<any> {
    if (!WRITE_OPS.has(operation) || !shouldAuditModel(model) || process.env.AUDIT_DIFFS === 'off') return query(args);
    const ctx = getAuditContext();
    if (!ctx || ctx.done || ctx.skip) return query(args);

    let before: any = null;
    let manyBefore: any[] | null = null;
    try {
      const delegate = base()[lcFirst(model!)];
      if ((operation === 'update' || operation === 'upsert') && args?.where) {
        before = await withTimeout(delegate.findUnique({ where: args.where }), BEFORE_TIMEOUT_MS);
      } else if (operation === 'deleteMany') {
        manyBefore = await withTimeout(delegate.findMany({ where: args?.where, take: 20 }), BEFORE_TIMEOUT_MS);
      }
    } catch { /* never block the write */ }

    const result = await query(args);

    try {
      const m = model!;
      switch (operation) {
        case 'create':
          push({ model: m, op: 'create', id: result?.id ?? null, label: recordLabel(result), fields: snapshot(result) });
          break;
        case 'update': {
          const fields = before ? diffRows(before, result) : dataFields(args?.data);
          if (!fields.length) break; // no-op update
          push({ model: m, op: 'update', id: result?.id ?? before?.id ?? null, label: recordLabel(result) || recordLabel(before), fields });
          break;
        }
        case 'upsert':
          push(before
            ? { model: m, op: 'update', id: result?.id ?? null, label: recordLabel(result), fields: diffRows(before, result) }
            : { model: m, op: 'create', id: result?.id ?? null, label: recordLabel(result), fields: snapshot(result) });
          break;
        case 'delete':
          push({ model: m, op: 'delete', id: result?.id ?? null, label: recordLabel(result), fields: snapshot(result) });
          break;
        case 'deleteMany':
          if (!result?.count) break;
          push({
            model: m, op: 'deleteMany', count: result.count, where: redact(args?.where),
            fields: (manyBefore || []).map((r) => ({ field: String(r?.id ?? ''), from: recordLabel(r) || r?.id })),
          });
          break;
        case 'updateMany':
        case 'updateManyAndReturn': {
          const count = Array.isArray(result) ? result.length : result?.count;
          if (!count) break;
          push({
            model: m, op: 'updateMany', count, where: redact(args?.where),
            fields: dataFields(args?.data),
          });
          break;
        }
        case 'createMany':
        case 'createManyAndReturn': {
          const count = Array.isArray(result) ? result.length : result?.count;
          if (count) push({ model: m, op: 'createMany', count });
          break;
        }
      }
    } catch { /* recording must never affect the query */ }
    return result;
  };
}
