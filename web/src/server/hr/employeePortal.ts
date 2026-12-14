/**
 * Employee Self-Service (ESS) portal — accounts, invitations and tokens.
 *
 * Service API (admin controller + portal auth controller + tests):
 *   portalEmail(employee)                         → login email (work email, else personal email) or null
 *   portalStatus(employeeId)                      → { status: NOT_INVITED | INVITED | ACTIVE | DISABLED, … }
 *   inviteToPortal(employeeId, actor, { notify }) → creates/updates the EmployeeAccount, issues an
 *                                                   EMPLOYEE_ACTIVATION code (valid 7 days), emails the
 *                                                   activation link, emits EMPLOYEE_PORTAL_INVITE, logs
 *   setPortalAccess(employeeId, isActive, actor)  → enable / disable (disabling revokes the refresh token)
 *   findPortalAccount(email)                      → account + employee for a login email
 *   issueTokens(employeeId, req?, rotate?)        → { accessToken, refreshToken } (one session row per login)
 *   employeeActor(employee)                       → LogActor for self-service actions
 *
 * Tokens: JWT `{ employeeId, type: 'employee' }` (Employee row id), signed with the same
 * secrets and lifetimes as the candidate portal (access 15 m, refresh 30 d, rotated on use).
 * `requireEmployee` (src/server/auth.ts) checks the account is active, activated and the
 * employee has not exited.
 */
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { Employee } from '@/generated/prisma/client';
import { HttpError } from '../http';
import { escapeHtml } from '../validate';
import { sendMail, getTransport } from '../utils/mailer';
import { emailAssetBase } from '../utils/emailTheme';
import { normalizeEmail } from '../utils/otp';
import { emitAutomation } from '../automation/events';
import { EMPLOYEE_PORTAL_BLOCKED } from '../auth';
import { logEmployee, type LogActor } from './employeeLog';
import { issueRefreshToken, newSessionId, revokeAllSessions } from '../sessions';
import { fmtDay, fullName } from './employees';

export const INVITE_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;
const INVITE_COOLDOWN_MS = 60 * 1000;

export const employeeActor = (e: { id: string; firstName?: string | null; lastName?: string | null }): LogActor =>
  ({ type: 'EMPLOYEE', id: e.id, name: fullName(e) || null });

export function portalEmail(e: Pick<Employee, 'email' | 'personalEmail'>): string | null {
  const email = normalizeEmail(e.email) || normalizeEmail(e.personalEmail);
  return email || null;
}

export type PortalState = 'NOT_INVITED' | 'INVITED' | 'ACTIVE' | 'DISABLED';

export async function portalStatus(employeeId: string) {
  const emp = await prisma.employee.findUnique({ where: { id: employeeId }, include: { account: true } });
  if (!emp) throw new HttpError(404, 'Employee not found');
  const a = emp.account;
  let status: PortalState = 'NOT_INVITED';
  if (a) status = !a.isActive ? 'DISABLED' : a.activatedAt && a.password ? 'ACTIVE' : 'INVITED';
  return {
    status,
    email: portalEmail(emp),
    blocked: EMPLOYEE_PORTAL_BLOCKED.includes(emp.status),
    isActive: a?.isActive ?? false,
    invitedAt: a?.invitedAt ?? null,
    activatedAt: a?.activatedAt ?? null,
    lastLogin: a?.lastLogin ?? null,
  };
}

function inviteHtml(name: string, code: string, link: string, loginUrl: string) {
  return `
<h2 style="margin:0 0 12px">Welcome to the Al Khadim employee portal</h2>
<p>Hello ${escapeHtml(name)},</p>
<p>You have been invited to the Al Khadim Employee Self-Service portal. From your phone or computer you can clock in and out,
log your daily work, request leave, view your payslips and keep your documents up to date.</p>
<p>Your activation code is:</p>
<p style="font-size:28px;font-weight:700;letter-spacing:6px;margin:12px 0">${escapeHtml(code)}</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#102638;color:#ffffff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:600">Activate my account</a></p>
<p style="color:#666;font-size:13px">The code is valid for 7 days. After activating, sign in any time at <a href="${escapeHtml(loginUrl)}">${escapeHtml(loginUrl)}</a>.</p>
<p style="color:#666;font-size:13px">If you were not expecting this email, please contact HR.</p>`;
}

/**
 * Invite (or re-invite) an employee. `notify: false` skips the email and the automation
 * event (used by tests and when HR only wants the code).
 * Returns the portal status plus, outside production when SMTP is not configured,
 * the code itself so HR can pass it on (mirrors sendOtp's devCode).
 */
export async function inviteToPortal(employeeId: string, actor: LogActor | null, opts: { notify?: boolean } = {}) {
  const notify = opts.notify !== false;
  const emp = await prisma.employee.findUnique({ where: { id: employeeId }, include: { account: true } });
  if (!emp) throw new HttpError(404, 'Employee not found');
  if (EMPLOYEE_PORTAL_BLOCKED.includes(emp.status)) throw new HttpError(400, 'This employee has exited and cannot be invited to the portal');
  const email = portalEmail(emp);
  if (!email) throw new HttpError(400, 'Add a work or personal email address before inviting this employee');

  const recent = await prisma.otpCode.findFirst({ where: { email, purpose: 'EMPLOYEE_ACTIVATION' }, orderBy: { createdAt: 'desc' } });
  if (recent && Date.now() - recent.createdAt.getTime() < INVITE_COOLDOWN_MS) {
    const waitSec = Math.ceil((INVITE_COOLDOWN_MS - (Date.now() - recent.createdAt.getTime())) / 1000);
    throw new HttpError(429, `Please wait ${waitSec}s before sending another invitation`);
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const now = new Date();
  const resend = !!emp.account?.invitedAt;
  await prisma.$transaction([
    // Older unused activation codes stop working once a new one is issued.
    prisma.otpCode.updateMany({ where: { email, purpose: 'EMPLOYEE_ACTIVATION', consumedAt: null }, data: { consumedAt: now, ticketUsedAt: now } }),
    prisma.otpCode.create({ data: { email, purpose: 'EMPLOYEE_ACTIVATION', codeHash: await bcrypt.hash(code, 10), expiresAt: new Date(now.getTime() + INVITE_EXPIRY_MS) } }),
    prisma.employeeAccount.upsert({
      where: { employeeId },
      create: { employeeId, invitedAt: now, isActive: true },
      update: { invitedAt: now, isActive: true },
    }),
  ]);

  const name = fullName(emp);
  const base = emailAssetBase();
  const activationUrl = `${base}/employee/activate?email=${encodeURIComponent(email)}`;
  const loginUrl = `${base}/employee/login`;
  let emailed = false;
  if (notify) {
    try {
      await sendMail({ module: 'employees', to: email, subject: 'Your Al Khadim employee portal invitation', html: inviteHtml(name, code, activationUrl, loginUrl) });
      emailed = true;
    } catch (e: any) {
      console.error('[employeePortal] invite email failed:', e?.message || e);
    }
    void emitAutomation('EMPLOYEE_PORTAL_INVITE', { type: 'EMPLOYEE', id: emp.id, email, name }, {
      employeeName: name, firstName: emp.firstName, employeeCode: emp.employeeId, employeeId: emp.employeeId,
      designation: emp.designation, department: emp.department || '', joiningDate: fmtDay(emp.joiningDate),
      activationUrl, activationCode: code, loginUrl,
    }, { dedupeKey: `EMPLOYEE_PORTAL_INVITE:${emp.id}:${now.getTime()}` });
  }

  await logEmployee({
    employeeId, category: 'PORTAL', action: resend ? 're_invited' : 'invited',
    title: `${resend ? 'Portal invitation re-sent' : 'Invited to the employee portal'} (${email})`,
    details: notify ? (emailed ? 'Activation code emailed' : 'Activation email could not be sent') : 'Invitation created without email',
    ref: { type: 'EmployeeAccount', id: employeeId }, actor,
  });

  let devCode: string | undefined;
  if (process.env.NODE_ENV !== 'production') {
    const { configured } = await getTransport();
    if (!configured || !notify) devCode = code;
  }
  return { ...(await portalStatus(employeeId)), emailed, ...(devCode && { devCode }) };
}

export async function setPortalAccess(employeeId: string, isActive: boolean, actor: LogActor | null) {
  const account = await prisma.employeeAccount.findUnique({ where: { employeeId } });
  if (!account) throw new HttpError(400, 'This employee has not been invited to the portal yet');
  if (account.isActive !== isActive) {
    await prisma.employeeAccount.update({ where: { employeeId }, data: { isActive, ...(!isActive && { refreshToken: null }) } });
    if (!isActive) await revokeAllSessions('employee', employeeId, 'deactivated');
    await logEmployee({
      employeeId, category: 'PORTAL', action: isActive ? 'enabled' : 'disabled',
      title: isActive ? 'Portal access enabled' : 'Portal access disabled',
      ref: { type: 'EmployeeAccount', id: employeeId }, actor,
    });
  }
  return portalStatus(employeeId);
}

/** Account + employee for a login email (work email first, then personal email). */
export async function findPortalAccount(rawEmail: unknown) {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;
  const byWork = await prisma.employee.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, include: { account: true } });
  const emp = byWork?.account ? byWork : await prisma.employee.findFirst({
    where: { personalEmail: { equals: email, mode: 'insensitive' }, account: { isNot: null } },
    include: { account: true },
  }) ?? byWork;
  if (!emp || !emp.account || portalEmail(emp) !== email) return null;
  const { account, ...employee } = emp;
  return { account, employee };
}

/**
 * Access + refresh token for a new session. Each login is its own refresh_tokens row
 * (src/server/sessions.ts), so the employee can be signed in on several devices; pass
 * `rotate` when exchanging a refresh token to keep the same session family.
 */
export async function issueTokens(
  employeeId: string,
  req?: NextRequest | null,
  rotate?: { familyId: string; replaces: string | null },
) {
  const payload = { employeeId, type: 'employee' };
  const sid = newSessionId();
  const accessToken = jwt.sign({ ...payload, sid }, process.env.JWT_SECRET!, { expiresIn: '15m' });
  const { refreshToken } = await issueRefreshToken({
    type: 'employee', principalId: employeeId, payload, expiresIn: '30d', req, sessionId: sid, ...rotate,
  });
  return { accessToken, refreshToken };
}

/** Public-safe summary returned on login / activation. */
export function sessionEmployee(e: Employee) {
  return {
    id: e.id, employeeId: e.employeeId, firstName: e.firstName, lastName: e.lastName,
    email: e.email, designation: e.designation, department: e.department, photo: e.photo,
  };
}
