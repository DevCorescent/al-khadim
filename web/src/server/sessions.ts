/**
 * Login sessions (refresh tokens) for every kind of principal — staff users, company
 * portal users, candidates and employees — stored in `refresh_tokens`, so one account can
 * be signed in on several devices at once.
 *
 *   - Only the SHA-256 of a refresh token is stored, never the token itself.
 *   - Every refresh rotates: the presented row is revoked ("rotated") and a new row of the
 *     same family (one family = one login) is issued.
 *   - Presenting a rotated token again after REUSE_GRACE_MS is treated as theft: the whole
 *     family is revoked. Inside the grace window (two tabs refreshing at once) it is simply
 *     rejected, so a benign race does not end the session.
 *   - Logout revokes the current session only; password change / reset, deactivation and
 *     deletion revoke every session of the principal (`revokeAllSessions`).
 *   - At most MAX_ACTIVE_SESSIONS active sessions per principal; the oldest are revoked.
 *   - Access tokens carry `sid` (the session row id) so logout can find the session even
 *     when the client does not send its refresh token (the staff frontend doesn't).
 *
 * Token payloads and lifetimes are unchanged (the frontends never read them), plus `jti`
 * (makes every token unique even when two are signed in the same second) and `sid`.
 *
 * Sessions issued before this table existed live in the per-account `refreshToken`
 * columns; `consumeRefreshToken` accepts such a token once (when it still matches the
 * column) and moves it into this table, so deploying this does not log anyone out.
 */
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bearerToken } from './auth';
import { clientIp } from './http';

export type PrincipalType = 'staff' | 'client' | 'candidate' | 'employee';

export const MAX_ACTIVE_SESSIONS = 10;
const REUSE_GRACE_MS = 30_000;

export const hashToken = (raw: string) => crypto.createHash('sha256').update(raw).digest('hex');

/** Session id carried in an access token as `sid`. */
export function newSessionId(): string {
  return crypto.randomUUID();
}

interface IssueOptions {
  type: PrincipalType;
  principalId: string;
  /** JWT payload of the refresh token (type-specific: `{ id }`, `{ clientUserId, type }`…). */
  payload: Record<string, unknown>;
  /** jsonwebtoken expiresIn, e.g. '7d' / '30d'. */
  expiresIn: string;
  req?: NextRequest | null;
  /** Session id to use (so the caller can put the same `sid` in the access token). */
  sessionId?: string;
  /** Rotation: keep the family of the token being replaced. */
  familyId?: string;
  /** Rotation: the row being replaced (gets `replacedById`). */
  replaces?: string | null;
}

/** Signs a refresh token, stores its hash and enforces the session cap. Returns the raw token. */
export async function issueRefreshToken(o: IssueOptions): Promise<{ refreshToken: string; sessionId: string }> {
  const sessionId = o.sessionId || newSessionId();
  const refreshToken = jwt.sign(
    { ...o.payload, sid: sessionId, jti: crypto.randomBytes(12).toString('base64url') },
    process.env.JWT_REFRESH_SECRET!,
    { expiresIn: o.expiresIn as any },
  );
  const decoded = jwt.decode(refreshToken) as { exp?: number } | null;
  const expiresAt = new Date((decoded?.exp ?? Math.floor(Date.now() / 1000) + 30 * 86_400) * 1000);
  const now = new Date();
  await prisma.refreshToken.create({
    data: {
      id: sessionId,
      principalType: o.type,
      principalId: o.principalId,
      tokenHash: hashToken(refreshToken),
      familyId: o.familyId || sessionId,
      userAgent: o.req?.headers.get('user-agent')?.slice(0, 300) || null,
      ip: o.req ? clientIp(o.req).slice(0, 64) : null,
      createdAt: now,
      lastUsedAt: now,
      expiresAt,
    },
  });
  if (o.replaces) {
    await prisma.refreshToken.update({ where: { id: o.replaces }, data: { replacedById: sessionId } }).catch(() => null);
  }
  await enforceSessionCap(o.type, o.principalId);
  return { refreshToken, sessionId };
}

async function enforceSessionCap(type: PrincipalType, principalId: string) {
  const extra = await prisma.refreshToken.findMany({
    where: { principalType: type, principalId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
    skip: MAX_ACTIVE_SESSIONS,
    select: { id: true },
  });
  if (extra.length) {
    await prisma.refreshToken.updateMany({
      where: { id: { in: extra.map((r) => r.id) }, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: 'session_limit' },
    });
  }
}

/**
 * Validates a presented refresh token for `principalId` and revokes it (rotation).
 * The caller has already verified the JWT and checked the account is active.
 * Returns the family to continue (pass to `issueRefreshToken`), or null → 401.
 *
 * `legacyToken` is the account's old single `refreshToken` column; when the presented
 * token is not in the table but equals it, the session is migrated (`legacy: true` — the
 * caller should clear the column).
 */
export async function consumeRefreshToken(
  type: PrincipalType,
  principalId: string,
  raw: string,
  legacyToken?: string | null,
): Promise<{ familyId: string; replaces: string | null; legacy: boolean } | null> {
  const row = await prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(raw) } });
  if (!row) {
    if (legacyToken && legacyToken === raw) return { familyId: newSessionId(), replaces: null, legacy: true };
    return null;
  }
  if (row.principalType !== type || row.principalId !== principalId) return null;
  const now = Date.now();
  if (row.revokedAt) {
    if (row.revokedReason === 'rotated' && now - row.revokedAt.getTime() > REUSE_GRACE_MS) {
      // A token that was already exchanged is being replayed: assume it was stolen and
      // end every session descended from that login.
      await prisma.refreshToken.updateMany({
        where: { familyId: row.familyId, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: 'reuse_detected' },
      });
      console.warn(`[sessions] refresh token reuse detected for ${type} ${principalId}; session family revoked`);
    }
    return null;
  }
  if (row.expiresAt.getTime() <= now) return null;
  // Conditional update so two concurrent refreshes of the same token can't both win.
  const { count } = await prisma.refreshToken.updateMany({
    where: { id: row.id, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: 'rotated', lastUsedAt: new Date() },
  });
  if (!count) return null;
  return { familyId: row.familyId, replaces: row.id, legacy: false };
}

/** Revokes every active session of a principal (password change/reset, deactivation, deletion). */
export async function revokeAllSessions(type: PrincipalType, principalId: string | string[], reason = 'revoked'): Promise<number> {
  const ids = Array.isArray(principalId) ? principalId : [principalId];
  if (!ids.length) return 0;
  const { count } = await prisma.refreshToken.updateMany({
    where: { principalType: type, principalId: { in: ids }, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: reason },
  });
  return count;
}

/**
 * Logout: revokes the caller's current session — the refresh token in the body when one
 * is sent, else the `sid` of the access token. Returns false when neither identifies a
 * session (a token issued before sessions existed); the caller then clears the legacy column.
 */
export async function revokeCurrentSession(
  req: NextRequest,
  type: PrincipalType,
  principalId: string,
  refreshToken?: unknown,
): Promise<boolean> {
  const where: any[] = [];
  if (typeof refreshToken === 'string' && refreshToken) where.push({ tokenHash: hashToken(refreshToken) });
  const sid = sessionIdFromAccess(req);
  if (sid) where.push({ id: sid });
  if (!where.length) return false;
  const rows = await prisma.refreshToken.findMany({
    where: { principalType: type, principalId, OR: where },
    select: { id: true, familyId: true },
  });
  if (!rows.length) return false;
  // Revoke the whole family: the `sid` may name an already-rotated row of this login.
  await prisma.refreshToken.updateMany({
    where: { familyId: { in: rows.map((r) => r.familyId) }, principalType: type, principalId, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: 'logout' },
  });
  return true;
}

function sessionIdFromAccess(req: NextRequest): string | null {
  const token = bearerToken(req);
  if (!token) return null;
  const decoded = jwt.decode(token) as { sid?: unknown } | null;
  return typeof decoded?.sid === 'string' ? decoded.sid : null;
}

/** Deletes expired rows and rows revoked more than 30 days ago (kept that long for reuse detection). */
export async function cleanupRefreshTokens(): Promise<number> {
  const now = Date.now();
  const { count } = await prisma.refreshToken.deleteMany({
    where: {
      OR: [
        { expiresAt: { lt: new Date(now - 86_400_000) } },
        { revokedAt: { lt: new Date(now - 30 * 86_400_000) } },
      ],
    },
  });
  return count;
}
