/**
 * Auth guards for the three kinds of logged-in principal. Each one reads the
 * Bearer token, verifies it and loads the account, throwing an HttpError with
 * the same status and message the Express middleware used.
 *   - staff:     api/src/middleware/auth.js          (authenticate, authorize)
 *   - candidate: api/src/middleware/candidateAuth.js (authenticateCandidate)
 *   - client:    api/src/middleware/clientAuth.js    (authenticateClient, ...)
 */
import jwt from 'jsonwebtoken';
import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { UserRole } from '@/generated/prisma/client';
import { HttpError } from './http';
import { internalStaffId } from './internalAuth';
import { setAuditActor } from './audit/context';

export function bearerToken(req: NextRequest): string | undefined {
  return req.headers.get('authorization')?.split(' ')[1];
}

function verifyToken(req: NextRequest): any {
  const token = bearerToken(req);
  if (!token) throw new HttpError(401, 'Access token required');
  try {
    return jwt.verify(token, process.env.JWT_SECRET!);
  } catch (err: any) {
    if (err.name === 'TokenExpiredError') throw new HttpError(401, 'Token expired');
    throw new HttpError(401, 'Invalid token');
  }
}

// ── Staff user cache ────────────────────────────────────────────────────────
// Every admin API call authenticates, and many call `requireStaff` / `requirePermission`
// more than once per request. The user row is cached per request (WeakMap on the
// request object) and across requests for a few seconds. Writes that change a user's
// access (users.controller: update / toggleActive / remove / reset password,
// roles.controller) call `invalidateStaffCache`, so in a single-process deployment
// changes apply immediately; with several instances the worst case is STAFF_TTL_MS.
type StaffUser = NonNullable<Awaited<ReturnType<typeof prisma.user.findUnique>>>;
const STAFF_TTL_MS = 10_000;
// Kept on globalThis: route bundles each evaluate this module (dev and production), so a
// module-level Map would give every route its own cache and `invalidateStaffCache` called
// from the users/roles routes would never reach the cache used by other routes.
const globalForAuth = globalThis as unknown as { __akStaffCache?: Map<string, { at: number; user: Promise<StaffUser | null> }> };
const staffCache = globalForAuth.__akStaffCache ?? (globalForAuth.__akStaffCache = new Map());
const perRequest = new WeakMap<NextRequest, Promise<StaffUser | null>>();

function loadStaff(id: string): Promise<StaffUser | null> {
  const now = Date.now();
  const hit = staffCache.get(id);
  if (hit && now - hit.at < STAFF_TTL_MS) return hit.user;
  const user = prisma.user.findUnique({ where: { id } });
  staffCache.set(id, { at: now, user });
  // Don't keep a failed lookup around.
  user.catch(() => staffCache.delete(id));
  if (staffCache.size > 5_000) {
    staffCache.forEach((v, k) => { if (now - v.at >= STAFF_TTL_MS) staffCache.delete(k); });
  }
  return user;
}

/** Drop cached staff users (one id, or everyone) after a change to users/roles. */
export function invalidateStaffCache(id?: string) {
  if (id) staffCache.delete(id);
  else staffCache.clear();
}

/** Staff user (admin panel). Pass roles to also enforce `authorize(...roles)`. */
export async function requireStaff(req: NextRequest, ...roles: UserRole[]) {
  // In-process request made on behalf of an already-authenticated user (AI assistant
  // reusing a controller) — see src/server/internalAuth.ts. Never true for HTTP requests.
  const internalId = internalStaffId(req);
  const decoded = internalId ? { id: internalId } : verifyToken(req);
  // Candidate/company tokens carry `type` and no staff `id`.
  if (decoded.type || typeof decoded.id !== 'string') throw new HttpError(401, 'Invalid token type');
  let pending = perRequest.get(req);
  if (!pending) {
    pending = loadStaff(decoded.id);
    perRequest.set(req, pending);
  }
  const user = await pending;
  if (!user || !user.isActive) throw new HttpError(401, 'Invalid or inactive account');
  setAuditActor({ type: 'staff', id: user.id, userId: user.id, name: user.name, email: user.email, role: user.role });
  if (roles.length && !roles.includes(user.role)) throw new HttpError(403, 'Insufficient permissions');
  return user;
}

/** Candidate portal account. */
export async function requireCandidate(req: NextRequest) {
  const decoded = verifyToken(req);
  if (decoded.type !== 'candidate') throw new HttpError(401, 'Invalid token type');
  const account = await prisma.candidateAccount.findUnique({
    where: { candidateId: decoded.candidateId },
    include: { candidate: true },
  });
  if (!account || !account.isActive) throw new HttpError(401, 'Account not active or not found');
  const { candidate, ...candidateAccount } = account;
  setAuditActor({ type: 'candidate', id: candidate.id, name: `${candidate.firstName} ${candidate.lastName}`.trim(), email: candidate.email });
  return { candidate, candidateAccount };
}

/** Company portal user. */
export async function requireClient(req: NextRequest) {
  const decoded = verifyToken(req);
  if (decoded.type !== 'client') throw new HttpError(401, 'Invalid token type');
  const clientUser = await prisma.clientUser.findUnique({
    where: { id: decoded.clientUserId },
    include: { client: true },
  });
  if (!clientUser || !clientUser.isActive || !clientUser.client.isActive) {
    throw new HttpError(401, 'Account not active or not found');
  }
  setAuditActor({ type: 'client', id: clientUser.id, name: clientUser.name, email: clientUser.email, role: clientUser.role });
  return { clientUser, client: clientUser.client };
}

/** Company portal user whose company has been approved (`authenticateApprovedClient`). */
export async function requireApprovedClient(req: NextRequest) {
  const ctx = await requireClient(req);
  if (ctx.client.status !== 'APPROVED') {
    throw new HttpError(403, 'Your company account is pending approval', { status: ctx.client.status });
  }
  return ctx;
}

/** `authorizeCompanyAdmin`. */
export function assertCompanyAdmin(clientUser: { role: string }) {
  if (clientUser.role !== 'COMPANY_ADMIN') {
    throw new HttpError(403, 'Only a company admin can perform this action');
  }
}

/** Employee statuses that may not use the self-service portal (exited staff). */
export const EMPLOYEE_PORTAL_BLOCKED = ['TERMINATED', 'RESIGNED'];

/**
 * Employee Self-Service portal account. The token carries the Employee row id
 * (`employeeId`); every portal query is scoped to it.
 */
export async function requireEmployee(req: NextRequest) {
  const decoded = verifyToken(req);
  if (decoded.type !== 'employee' || typeof decoded.employeeId !== 'string') throw new HttpError(401, 'Invalid token type');
  const account = await prisma.employeeAccount.findUnique({
    where: { employeeId: decoded.employeeId },
    include: { employee: true },
  });
  if (!account || !account.isActive || !account.password) throw new HttpError(401, 'Account not active or not found');
  if (EMPLOYEE_PORTAL_BLOCKED.includes(account.employee.status)) throw new HttpError(401, 'Portal access has ended for this account');
  const { employee, ...employeeAccount } = account;
  setAuditActor({ type: 'employee', id: employee.id, name: `${employee.firstName} ${employee.lastName}`.trim(), email: employee.email });
  return { employee, employeeAccount };
}
