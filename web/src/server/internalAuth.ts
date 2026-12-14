/**
 * In-process requests made on behalf of an already-authenticated staff user.
 *
 * The AI assistant reuses existing controllers (global search, dashboard overview,
 * deal/task/interview creation…) instead of duplicating their validation and
 * permission checks. It does that by building a NextRequest in memory and
 * registering it here against the staff user's id; `requireStaff` (src/server/auth.ts)
 * accepts such a request as that user — re-loading the user from the database and
 * re-checking `isActive` and every `requirePermission` exactly as for a real request.
 *
 * Security: registration is by object identity in a WeakMap that only server code can
 * reach. A request that arrives over HTTP is never in the map, so nothing a client
 * sends can claim an identity this way, and no token is minted.
 */
import { NextRequest } from 'next/server';

const INTERNAL = new WeakMap<NextRequest, string>();
const ORIGIN = 'http://internal.local';

/** Staff user id an in-process request was created for, if any. */
export function internalStaffId(req: NextRequest): string | undefined {
  return INTERNAL.get(req);
}

/** A request to `path` (e.g. `/api/deals`) that controllers treat as made by `userId`. */
export function staffRequest(
  userId: string,
  path: string,
  opts: { method?: string; body?: unknown; query?: Record<string, string | number | undefined | null> } = {},
): NextRequest {
  const url = new URL(path, ORIGIN);
  for (const [k, v] of Object.entries(opts.query || {})) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  const method = opts.method || (opts.body === undefined ? 'GET' : 'POST');
  const req = new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(opts.body !== undefined && { body: JSON.stringify(opts.body) }),
  });
  INTERNAL.set(req, userId);
  return req;
}

/**
 * Calls a controller as `userId` and returns its parsed JSON body, throwing an Error
 * carrying the controller's `{ error }` message (and `.status`) on a non-2xx response.
 */
export async function callAsStaff<P = Record<string, string>>(
  userId: string,
  controller: (req: NextRequest, ctx: { params: P }) => Promise<Response>,
  path: string,
  opts: { method?: string; body?: unknown; query?: Record<string, string | number | undefined | null>; params?: P } = {},
): Promise<any> {
  const res = await controller(staffRequest(userId, path, opts), { params: (opts.params || {}) as P });
  let data: any = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const err: any = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.extra = data;
    throw err;
  }
  return data;
}
