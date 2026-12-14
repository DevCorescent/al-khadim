/**
 * Employee Self-Service portal — authentication.
 *
 * Staff side (requirePermission 'employees'):
 *   GET  /api/employees/[id]/portal-access          status (view)
 *   POST /api/employees/[id]/portal-access {isActive} enable / disable (edit)
 *   POST /api/employees/[id]/portal-invite           invite / resend (edit)
 *
 * Public (rate limited like the candidate portal):
 *   POST /api/employee-portal/auth/activate          { email, otp, password } → tokens
 *   POST /api/employee-portal/auth/login             { email, password }      → tokens
 *   POST /api/employee-portal/auth/refresh           { refreshToken }         → rotated tokens
 *   POST /api/employee-portal/auth/forgot-password   { email }                → always 200
 *   POST /api/employee-portal/auth/reset-password    { email, otp, password }
 * Authenticated:
 *   POST /api/employee-portal/auth/logout
 *   POST /api/employee-portal/auth/change-password   { currentPassword, newPassword }
 *
 * OTP codes go through src/server/utils/otp.ts (verifyOtp: expiry, 5 attempts; sendOtp:
 * 60 s cooldown, 5 per hour), the same rules as the candidate / company portals.
 */
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '@/lib/prisma';
import { EMPLOYEE_PORTAL_BLOCKED, requireEmployee } from '../auth';
import { requirePermission } from '../permissions';
import { HttpError, body, handler, json } from '../http';
import { rateLimit } from '../rateLimit';
import { consumeRefreshToken, revokeAllSessions, revokeCurrentSession } from '../sessions';
import { normalizeEmail, sendOtp, verifyOtp } from '../utils/otp';
import { logEmployee, staffActor } from '../hr/employeeLog';
import {
  employeeActor, findPortalAccount, inviteToPortal, issueTokens, portalStatus, sessionEmployee, setPortalAccess,
} from '../hr/employeePortal';

const limiter = rateLimit({ name: 'employee-auth', windowMs: 15 * 60 * 1000, max: 20 });
/** Password-reset code requests send an email: 8 per IP per 15 minutes (shared with /api/otp/send). */
const resetRequestLimiter = rateLimit({
  name: 'otp-send', windowMs: 15 * 60 * 1000, max: 8,
  message: 'Too many code requests from your network. Please wait a few minutes before asking for another code.',
});

function checkPassword(password: unknown, field = 'Password'): string {
  if (typeof password !== 'string' || password.length < 8) throw new HttpError(400, `${field} must be at least 8 characters`);
  if (password.length > 200) throw new HttpError(400, `${field} is too long`);
  return password;
}

/* ─── Staff side ─────────────────────────────────────────────── */

export const accessStatus = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'employees', 'view');
  return json(await portalStatus(params.id));
});

export const setAccess = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'edit');
  const { isActive } = await body(req);
  if (typeof isActive !== 'boolean') throw new HttpError(400, 'isActive must be true or false');
  return json(await setPortalAccess(params.id, isActive, staffActor(user)));
});

export const invite = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'edit');
  const result = await inviteToPortal(params.id, staffActor(user));
  return json({ message: result.emailed ? `Invitation sent to ${result.email}` : 'Invitation created', ...result });
});

/* ─── Public ─────────────────────────────────────────────────── */

export const activate = handler(async (req) => {
  limiter(req);
  const { email, otp, password } = await body(req);
  if (!email || !otp) throw new HttpError(400, 'Email and activation code are required');
  const pwd = checkPassword(password);
  const found = await findPortalAccount(email);
  if (!found || !found.account.invitedAt) throw new HttpError(400, 'No portal invitation found for this email. Please contact HR.');
  if (!found.account.isActive) throw new HttpError(403, 'Portal access for this account is disabled. Please contact HR.');
  if (EMPLOYEE_PORTAL_BLOCKED.includes(found.employee.status)) throw new HttpError(403, 'Portal access has ended for this account.');

  const normalized = normalizeEmail(email);
  await verifyOtp(normalized, String(otp).trim(), 'EMPLOYEE_ACTIVATION');
  const otpRow = await prisma.otpCode.findFirst({ where: { email: normalized, purpose: 'EMPLOYEE_ACTIVATION', ticketUsedAt: null, consumedAt: { not: null } }, orderBy: { consumedAt: 'desc' } });
  const now = new Date();
  await prisma.$transaction([
    prisma.employeeAccount.update({
      where: { id: found.account.id },
      data: { password: await bcrypt.hash(pwd, 12), activatedAt: found.account.activatedAt ?? now, lastLogin: now },
    }),
    ...(otpRow ? [prisma.otpCode.update({ where: { id: otpRow.id }, data: { ticketUsedAt: now } })] : []),
  ]);
  // Setting a password with a new code ends any session opened with the old one.
  await revokeAllSessions('employee', found.employee.id, 'password_set');
  const tokens = await issueTokens(found.employee.id, req);
  await logEmployee({
    employeeId: found.employee.id, category: 'PORTAL', action: 'activated',
    title: found.account.activatedAt ? 'Portal password set with a new invitation code' : 'Activated the employee portal account',
    actor: employeeActor(found.employee),
  });
  return json({ ...tokens, employee: sessionEmployee(found.employee) });
});

export const login = handler(async (req) => {
  limiter(req);
  const { email, password } = await body(req);
  if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
    throw new HttpError(400, 'Email and password required');
  }
  const found = await findPortalAccount(email);
  if (!found || !found.account.password) throw new HttpError(401, 'Invalid credentials or account not yet activated.');
  const valid = await bcrypt.compare(password, found.account.password);
  if (!valid) throw new HttpError(401, 'Invalid credentials');
  if (!found.account.isActive) throw new HttpError(403, 'Portal access for this account is disabled. Please contact HR.');
  if (EMPLOYEE_PORTAL_BLOCKED.includes(found.employee.status)) throw new HttpError(403, 'Portal access has ended for this account.');

  const tokens = await issueTokens(found.employee.id, req);
  await prisma.employeeAccount.update({ where: { id: found.account.id }, data: { lastLogin: new Date() } });
  await logEmployee({ employeeId: found.employee.id, category: 'PORTAL', action: 'login', title: 'Signed in to the employee portal', actor: employeeActor(found.employee) });
  return json({ ...tokens, employee: sessionEmployee(found.employee) });
});

export const refresh = handler(async (req) => {
  const { refreshToken } = await body(req);
  if (!refreshToken || typeof refreshToken !== 'string') return json({ error: 'Refresh token required' }, 401);
  let decoded: any;
  try {
    decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET!);
  } catch {
    return json({ error: 'Invalid refresh token' }, 401);
  }
  if (decoded.type !== 'employee') return json({ error: 'Invalid token type' }, 401);
  const account = await prisma.employeeAccount.findUnique({ where: { employeeId: decoded.employeeId }, include: { employee: { select: { status: true } } } });
  if (!account || !account.isActive || !account.password || EMPLOYEE_PORTAL_BLOCKED.includes(account.employee.status)) {
    return json({ error: 'Invalid refresh token' }, 401);
  }
  const session = await consumeRefreshToken('employee', account.employeeId, refreshToken, account.refreshToken);
  if (!session) return json({ error: 'Invalid refresh token' }, 401);
  if (session.legacy) await prisma.employeeAccount.update({ where: { id: account.id }, data: { refreshToken: null } });
  return json(await issueTokens(account.employeeId, req, session));
});

export const logout = handler(async (req) => {
  const { employee, employeeAccount } = await requireEmployee(req);
  const b = await body(req).catch(() => ({}));
  // Ends this session only; other devices stay signed in.
  const found = await revokeCurrentSession(req, 'employee', employee.id, b?.refreshToken);
  if (!found && employeeAccount.refreshToken) {
    await prisma.employeeAccount.update({ where: { employeeId: employee.id }, data: { refreshToken: null } });
  }
  return json({ message: 'Logged out' });
});

export const forgotPassword = handler(async (req) => {
  limiter(req);
  resetRequestLimiter(req);
  const { email } = await body(req);
  const generic = { message: 'If an active portal account exists for this email, a reset code has been sent.' };
  if (!email || typeof email !== 'string') return json(generic);
  try {
    const found = await findPortalAccount(email);
    if (found && found.account.isActive && found.account.password && !EMPLOYEE_PORTAL_BLOCKED.includes(found.employee.status)) {
      const result = await sendOtp(normalizeEmail(email), 'EMPLOYEE_PASSWORD_RESET');
      await logEmployee({ employeeId: found.employee.id, category: 'PORTAL', action: 'password_reset_requested', title: 'Requested a portal password reset code', actor: employeeActor(found.employee) });
      // Dev only (no SMTP): surface the code, as the candidate/company flows do.
      if (result.devCode) return json({ ...generic, devCode: result.devCode });
    }
  } catch (e: any) {
    // Always 200 — never reveal whether the account exists or hit a cooldown.
    console.warn('[employeePortal] forgot-password:', e?.message || e);
  }
  return json(generic);
});

export const resetPassword = handler(async (req) => {
  limiter(req);
  const { email, otp, password } = await body(req);
  if (!email || !otp) throw new HttpError(400, 'Email and reset code are required');
  const pwd = checkPassword(password);
  const normalized = normalizeEmail(email);
  await verifyOtp(normalized, String(otp).trim(), 'EMPLOYEE_PASSWORD_RESET');
  const found = await findPortalAccount(normalized);
  if (!found || !found.account.isActive || EMPLOYEE_PORTAL_BLOCKED.includes(found.employee.status)) {
    throw new HttpError(400, 'This reset code is no longer valid. Please contact HR.');
  }
  const otpRow = await prisma.otpCode.findFirst({ where: { email: normalized, purpose: 'EMPLOYEE_PASSWORD_RESET', ticketUsedAt: null, consumedAt: { not: null } }, orderBy: { consumedAt: 'desc' } });
  const now = new Date();
  await prisma.$transaction([
    prisma.employeeAccount.update({ where: { id: found.account.id }, data: { password: await bcrypt.hash(pwd, 12), refreshToken: null, activatedAt: found.account.activatedAt ?? now } }),
    ...(otpRow ? [prisma.otpCode.update({ where: { id: otpRow.id }, data: { ticketUsedAt: now } })] : []),
  ]);
  await revokeAllSessions('employee', found.employee.id, 'password_reset');
  await logEmployee({ employeeId: found.employee.id, category: 'PORTAL', action: 'password_reset', title: 'Reset the portal password with an emailed code', actor: employeeActor(found.employee) });
  return json({ message: 'Password updated. You can now sign in.' });
});

export const changePassword = handler(async (req) => {
  const { employee, employeeAccount } = await requireEmployee(req);
  const { currentPassword, newPassword } = await body(req);
  if (typeof currentPassword !== 'string' || !(await bcrypt.compare(currentPassword, employeeAccount.password!))) {
    throw new HttpError(400, 'Current password is incorrect');
  }
  const pwd = checkPassword(newPassword, 'New password');
  if (pwd === currentPassword) throw new HttpError(400, 'The new password must be different');
  await prisma.employeeAccount.update({ where: { id: employeeAccount.id }, data: { password: await bcrypt.hash(pwd, 12), refreshToken: null } });
  // Every session (this one included) ends; this device gets a fresh one in the response.
  await revokeAllSessions('employee', employee.id, 'password_changed');
  const tokens = await issueTokens(employee.id, req);
  await logEmployee({ employeeId: employee.id, category: 'PORTAL', action: 'password_changed', title: 'Changed the portal password', actor: employeeActor(employee) });
  return json({ message: 'Password changed', ...tokens });
});
