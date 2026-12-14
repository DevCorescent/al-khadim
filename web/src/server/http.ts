/**
 * Request/response helpers shared by every controller. They mirror the Express
 * conventions the frontend was built against: JSON bodies, `{ error }` payloads
 * on failure, and query strings exposed as a plain object.
 */
import { NextRequest, NextResponse } from 'next/server';
import { getAuditContext, newRequestId, runWithAuditContext, type AuditContext } from './audit/context';
import { isFileResponse, recordRequest, shouldAudit } from './audit/logger';
import { internalStaffId } from './internalAuth';

export class HttpError extends Error {
  constructor(public status: number, message: string, public extra?: Record<string, unknown>) {
    super(message);
  }
}

export type RouteContext<P = Record<string, string>> = { params: P };
export type Controller<P = Record<string, string>> = (req: NextRequest, ctx: RouteContext<P>) => Promise<Response>;

export function json(data: unknown, status = 200, headers?: HeadersInit) {
  return NextResponse.json(data, { status, headers });
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const MAX_AUDIT_BODY = 64 * 1024;

/** Request body text for the audit entry (JSON / urlencoded only, size-limited). Never rejects. */
function auditBody(req: NextRequest): Promise<string | null> {
  try {
    if (!MUTATING.has(req.method) || !req.body) return Promise.resolve(null);
    // Mailbox requests carry message bodies and mailbox passwords: audited without the body.
    if (req.nextUrl.pathname.startsWith('/api/mail/')) return Promise.resolve(null);
    const type = req.headers.get('content-type') || '';
    if (!/json|x-www-form-urlencoded/i.test(type)) return Promise.resolve(null);
    const len = Number(req.headers.get('content-length') || 0);
    if (len > MAX_AUDIT_BODY) return Promise.resolve(null);
    return req.clone().text().then((t) => (t.length > MAX_AUDIT_BODY ? null : t), () => null);
  } catch {
    return Promise.resolve(null);
  }
}

/**
 * Maps the Prisma errors a controller didn't handle itself to client errors instead of a 500.
 * Messages are generic: they never include SQL, column names or values.
 */
function mapPrismaError(err: any): { status: number; message: string } | null {
  const code: string | undefined = err?.code;
  if (code === 'P2025' || code === 'P2001' || code === 'P2018') return { status: 404, message: 'Record not found' };
  if (code === 'P2002') return { status: 409, message: 'A record with these details already exists' };
  if (code === 'P2003') return { status: 409, message: 'This record is linked to other records, or a linked record does not exist' };
  if (code === 'P2000') return { status: 400, message: 'A value is too long' };
  if (code === 'P2006' || code === 'P2007' || code === 'P2011' || code === 'P2012' || code === 'P2023') return { status: 400, message: 'Invalid request data' };
  if (err?.name === 'PrismaClientValidationError') return { status: 400, message: 'Invalid request data' };
  return null;
}

/**
 * Wraps a controller so thrown HttpErrors become `{ error }` responses and anything else a 500.
 *
 * Also the audit hook: every request runs in an audit context (src/server/audit/context.ts)
 * that records the actor (set by the auth guards) and the field-level changes made through
 * Prisma. Mutations (incl. failed ones), permission denials, 5xx errors and file
 * exports/downloads are then logged in the background — logging never delays or breaks
 * the response.
 */
export function handler<P = Record<string, string>>(fn: Controller<P>): Controller<P> {
  return async (req, ctx) => {
    const startedAt = Date.now();
    const parent = getAuditContext();
    const internalId = internalStaffId(req);
    const audit: AuditContext = {
      requestId: newRequestId(),
      source: internalId ? 'ai' : parent?.source === 'ai' ? 'ai' : parent?.source === 'system' ? 'system' : 'http',
      changes: [],
      parentRequestId: parent?.requestId,
    };
    const bodyText = auditBody(req);
    let thrownMessage: string | null = null;

    const res = await runWithAuditContext(audit, async () => {
      try {
        return await fn(req, ctx);
      } catch (err: any) {
        thrownMessage = err?.message || 'Internal server error';
        if (err instanceof HttpError) {
          const r = json({ error: err.message, ...err.extra }, err.status);
          if (err.status === 429 && typeof err.extra?.retryAfter === 'number') r.headers.set('Retry-After', String(err.extra.retryAfter));
          return r;
        }
        const mapped = mapPrismaError(err);
        if (mapped) return json({ error: mapped.message }, mapped.status);
        console.error(`[api] ${req.method} ${req.nextUrl.pathname}`, err);
        return json(
          {
            // Never leak internals (SQL, stack details) to clients in production.
            error: process.env.NODE_ENV === 'production' ? 'Internal server error' : err?.message || 'Internal server error',
            ...(process.env.NODE_ENV === 'development' && { stack: err?.stack }),
          },
          500,
        );
      }
    });

    audit.done = true;
    try {
      const pathname = req.nextUrl.pathname;
      if (shouldAudit(req.method, pathname, res, audit)) {
        const isJson = (res.headers.get('content-type') || '').includes('application/json');
        const wantBody = isJson && (res.status >= 400 || /\/(login|accept-invite\/[^/]+|activate|register)$/.test(pathname));
        void recordRequest({
          ctx: audit,
          method: req.method,
          pathname,
          search: req.nextUrl.search,
          status: res.status,
          startedAt,
          authHeader: req.headers.get('authorization'),
          ip: clientIp(req),
          userAgent: req.headers.get('user-agent'),
          isFile: req.method === 'GET' && isFileResponse(pathname, res),
          bodyText,
          responseClone: wantBody ? res.clone() : null,
          thrownMessage,
          internalStaffId: internalId ?? null,
        });
      }
    } catch { /* auditing must never affect the response */ }
    return res;
  };
}

/** Query string as an object, like Express `req.query` (repeated keys become arrays). */
export function query(req: NextRequest): Record<string, any> {
  const out: Record<string, any> = {};
  req.nextUrl.searchParams.forEach((value, key) => {
    const k = key.endsWith('[]') ? key.slice(0, -2) : key;
    if (k in out) out[k] = [].concat(out[k], value);
    else out[k] = key.endsWith('[]') ? [value] : value;
  });
  return out;
}

/**
 * Text fields of a form submission as an object. Like multer/body-parser, a
 * repeated key (or one ending in `[]`) becomes an array.
 */
export function formFields(form: FormData): Record<string, any> {
  const out: Record<string, any> = {};
  form.forEach((value, key) => {
    if (typeof value !== 'string') return;
    const k = key.endsWith('[]') ? key.slice(0, -2) : key;
    if (k in out) out[k] = [].concat(out[k], value);
    else out[k] = key.endsWith('[]') ? [value] : value;
  });
  return out;
}

/**
 * Request body like Express `req.body`: parsed JSON, or the text fields of a
 * form/multipart submission. Returns `{}` when there is no body.
 */
export async function body(req: NextRequest): Promise<any> {
  const type = req.headers.get('content-type') || '';
  if (type.includes('multipart/form-data') || type.includes('application/x-www-form-urlencoded')) {
    return formFields(await req.formData());
  }
  const text = await req.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

/**
 * Client IP for rate limiting, sessions and audit logs.
 *
 * X-Forwarded-For is only trusted when TRUST_PROXY is set (the app runs behind a reverse
 * proxy / load balancer that appends the client address). Then the address is taken
 * TRUST_PROXY_HOPS entries from the right (default 1 — the hop added by our own proxy),
 * so a client can't pick its rate-limit bucket by sending its own X-Forwarded-For.
 * Without TRUST_PROXY: X-Real-IP (set by nginx `proxy_set_header X-Real-IP $remote_addr`),
 * then the platform-provided address, else a constant (all such requests share a bucket).
 */
export function clientIp(req: NextRequest): string {
  const trust = process.env.TRUST_PROXY;
  if (trust && trust !== 'false' && trust !== '0') {
    const chain = (req.headers.get('x-forwarded-for') || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (chain.length) {
      const hops = Math.max(1, Math.floor(Number(process.env.TRUST_PROXY_HOPS) || 1));
      return chain[Math.max(0, chain.length - hops)];
    }
  }
  return req.headers.get('x-real-ip')?.trim() || req.ip || 'unknown';
}
