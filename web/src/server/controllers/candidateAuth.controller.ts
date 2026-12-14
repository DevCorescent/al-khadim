// Ported from api/src/routes/candidateAuth.js
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import path from 'path';
import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireCandidate } from '../auth';
import { body, handler, json, query } from '../http';
import { rateLimit } from '../rateLimit';
import { parseUpload } from '../upload';
import { fileResponse, wantsInline } from '../utils/fileResponse';
import { extractCv } from '../utils/cvExtract';
import { isValidYouTubeUrl } from '../utils/youtube';
import { sendTemplatedMail } from '../utils/templateRenderer';
import { normalizeEmail, redeemTicket } from '../utils/otp';
import { pagination, pickFields } from '../validate';
import { type ChangeSet, discardStagedFiles, notifyAdminsOfRequest } from '../utils/profileChanges';
import { withLocalCopy } from '../storage';
import { consumeRefreshToken, issueRefreshToken, newSessionId, revokeAllSessions, revokeCurrentSession } from '../sessions';

const limiter = rateLimit({ name: 'candidate-auth', windowMs: 15 * 60 * 1000, max: 20 });
/** Public sign-up with CV upload: 10 per IP per hour. */
const registerLimiter = rateLimit({
  name: 'candidate-register', windowMs: 60 * 60 * 1000, max: 10,
  message: 'Too many registration attempts from your network. Please try again in an hour.',
});
/** Public CV parsing is CPU-heavy: 20 per IP per 15 minutes. */
const parseCvLimiter = rateLimit({
  name: 'candidate-parse-cv', windowMs: 15 * 60 * 1000, max: 20,
  message: 'Too many CV uploads from your network. Please wait a few minutes and try again.',
});

/** Text fields a candidate may submit when registering (src/app/candidate/register/page.tsx). */
const REGISTRATION_TEXT_FIELDS = [
  'firstName', 'lastName', 'email', 'phone', 'nationality', 'currentLocation',
  'education', 'summary', 'headline', 'linkedIn',
] as const;

/** Text fields a candidate may edit on their own profile (src/app/candidate/profile/page.tsx). */
const PROFILE_TEXT_FIELDS = [
  'firstName', 'lastName', 'phone', 'nationality', 'currentLocation', 'visaStatus',
  'headline', 'summary', 'education', 'linkedIn', 'portfolio', 'currency',
] as const;

const toList = (v: any): string[] =>
  (Array.isArray(v) ? v : String(v).split(',')).map((s: any) => String(s).trim()).filter(Boolean);

/** Access + refresh token for a new session (one refresh_tokens row per login — src/server/sessions.ts). */
async function generateTokens(req: NextRequest, candidateId: string, rotate?: { familyId: string; replaces: string | null }) {
  const sid = newSessionId();
  const access = jwt.sign(
    { candidateId, type: 'candidate', sid },
    process.env.JWT_SECRET!,
    { expiresIn: '15m' },
  );
  const { refreshToken: refresh } = await issueRefreshToken({
    type: 'candidate', principalId: candidateId, payload: { candidateId, type: 'candidate' }, expiresIn: '30d', req, sessionId: sid, ...rotate,
  });
  return { access, refresh };
}

/* ── Parse CV (public – no auth needed) ── */
export const parseCv = handler(async (req) => {
  parseCvLimiter(req);
  const { file } = await parseUpload(req, ['cv']);
  if (!file) return json({ error: 'No CV file uploaded' }, 400);
  try {
    const parsed = await withLocalCopy(file.path, extractCv);
    return json({ parsed, cvPath: file.path });
  } catch (err: any) {
    console.error('CV parse error:', err);
    return json({ error: 'Failed to parse CV', detail: err.message }, 500);
  }
});

/* ── Register (public) ── */
export const register = handler(async (req) => {
  registerLimiter(req);
  const { body: reqBody, files } = await parseUpload(req, ['cv', 'photo']);
  try {
    const { password, skills, languages, experience, parsedData, emailVerificationTicket } = reqBody;
    // Only the profile fields the registration form collects — never status, notes,
    // convertedTo, cvPath/photo (set from the uploads below) etc.
    const rest: any = pickFields(reqBody, REGISTRATION_TEXT_FIELDS);
    for (const k of Object.keys(rest)) rest[k] = Array.isArray(rest[k]) ? rest[k].join(', ') : String(rest[k]);
    rest.email = normalizeEmail(rest.email);

    if (!rest.firstName || !rest.lastName || !rest.email || !rest.phone) {
      return json({ error: 'First name, last name, email and phone are required' }, 400);
    }
    if (typeof password !== 'string' || password.length < 8) {
      return json({ error: 'Password must be at least 8 characters' }, 400);
    }

    const otp = await redeemTicket(emailVerificationTicket, rest.email, 'CANDIDATE_REGISTRATION');

    // Check if email already registered
    const existing = await prisma.candidateRegistration.findFirst({ where: { email: rest.email } });
    if (existing) return json({ error: 'An application with this email already exists.' }, 409);

    const existingCandidate = await prisma.candidate.findUnique({ where: { email: rest.email } });
    if (existingCandidate) return json({ error: 'A candidate profile already exists for this email. Please log in.' }, 409);

    const hashedPassword = await bcrypt.hash(password, 12);

    // Safely parse parsedData if sent as string
    let parsedDataJson = null;
    if (parsedData) {
      try { parsedDataJson = typeof parsedData === 'string' ? JSON.parse(parsedData) : parsedData; } catch {}
    }

    const data: any = {
      ...rest,
      password: hashedPassword,
      experience: experience ? String(Array.isArray(experience) ? experience[0] : experience) : null,
      skills: Array.isArray(skills) ? skills.join(', ') : (skills || null),
      languages: Array.isArray(languages) ? languages.join(', ') : (languages || null),
      parsedData: parsedDataJson ?? undefined, // a literal null is rejected for Json columns
    };
    if (files?.cv)    data.cvPath = files.cv[0].path;
    if (files?.photo) data.photo  = files.photo[0].path;

    const [reg] = await prisma.$transaction([
      prisma.candidateRegistration.create({ data }),
      prisma.otpCode.update({ where: { id: otp.id }, data: { ticketUsedAt: new Date() } }),
    ]);
    return json({ message: 'Application submitted! You will be notified once approved.', id: reg.id }, 201);
  } catch (err: any) {
    console.error(err);
    if (err.code === 'P2002') return json({ error: 'An application with this email already exists.' }, 409);
    return json({ error: err.message }, err.status || 400);
  }
});

/* ── Login (public) ── */
export const login = handler(async (req) => {
  limiter(req);
  const { email, password } = await body(req);
  if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
    return json({ error: 'Email and password required' }, 400);
  }

  try {
    const account = await prisma.candidateAccount.findFirst({
      where: { candidate: { email: email.toLowerCase().trim() } },
      include: { candidate: true },
    });

    if (!account || !account.isActive) {
      return json({ error: 'Invalid credentials or account not yet approved.' }, 401);
    }

    const valid = await bcrypt.compare(password, account.password);
    if (!valid) return json({ error: 'Invalid credentials' }, 401);

    const { access, refresh } = await generateTokens(req, account.candidateId);
    await prisma.candidateAccount.update({
      where: { id: account.id },
      data: { lastLogin: new Date() },
    });

    return json({
      accessToken: access,
      refreshToken: refresh,
      candidate: {
        id: account.candidate.id,
        firstName: account.candidate.firstName,
        lastName: account.candidate.lastName,
        email: account.candidate.email,
        photo: account.candidate.photo,
        headline: account.candidate.headline,
        isPublic: account.candidate.isPublic,
      },
    });
  } catch (err) {
    console.error(err);
    return json({ error: 'Server error' }, 500);
  }
});

/* ── Reset password via a verified OTP ticket (public) ── */
export const resetPassword = handler(async (req) => {
  limiter(req);
  try {
    const { email, ticket, password } = await body(req);
    if (!email || !ticket || !password) {
      return json({ error: 'Email, ticket and new password are required' }, 400);
    }
    if (typeof password !== 'string' || password.length < 8) {
      return json({ error: 'Password must be at least 8 characters' }, 400);
    }

    const normalized = normalizeEmail(email);
    const otp = await redeemTicket(ticket, normalized, 'CANDIDATE_PASSWORD_RESET');

    const account = await prisma.candidateAccount.findFirst({ where: { candidate: { email: normalized } } });
    if (!account) return json({ error: 'No candidate portal account found for this email.' }, 404);

    const hashedPassword = await bcrypt.hash(password, 12);
    await prisma.$transaction([
      prisma.candidateAccount.update({ where: { id: account.id }, data: { password: hashedPassword, refreshToken: null } }),
      prisma.otpCode.update({ where: { id: otp.id }, data: { ticketUsedAt: new Date() } }),
    ]);
    await revokeAllSessions('candidate', account.candidateId, 'password_reset');

    return json({ message: 'Password updated. You can now log in.' });
  } catch (err: any) {
    return json({ error: err.message }, err.status || 400);
  }
});

/* ── Refresh token ── */
export const refresh = handler(async (req) => {
  const { refreshToken } = await body(req);
  if (!refreshToken) return json({ error: 'Refresh token required' }, 401);

  try {
    const decoded: any = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET!);
    if (decoded.type !== 'candidate') return json({ error: 'Invalid token type' }, 401);

    const account = await prisma.candidateAccount.findUnique({
      where: { candidateId: decoded.candidateId },
    });
    if (!account || !account.isActive) {
      return json({ error: 'Invalid refresh token' }, 401);
    }
    const session = await consumeRefreshToken('candidate', account.candidateId, String(refreshToken), account.refreshToken);
    if (!session) return json({ error: 'Invalid refresh token' }, 401);
    if (session.legacy) await prisma.candidateAccount.update({ where: { id: account.id }, data: { refreshToken: null } });

    const { access, refresh } = await generateTokens(req, account.candidateId, session);
    return json({ accessToken: access, refreshToken: refresh });
  } catch {
    return json({ error: 'Invalid refresh token' }, 401);
  }
});

/* ── Get my profile ── */
export const me = handler(async (req) => {
  const { candidate: me } = await requireCandidate(req);
  const candidate = await prisma.candidate.findUnique({
    where: { id: me.id },
    include: {
      applications: {
        include: { job: { include: { client: { select: { companyName: true } } } } },
        orderBy: { appliedAt: 'desc' },
      },
      interviews: {
        include: { job: true },
        orderBy: { scheduledAt: 'desc' },
      },
      documents: true,
    },
  });
  return json(candidate);
});

/* ── Update my profile ── */
export const updateMe = handler(async (req) => {
  const { candidate } = await requireCandidate(req);
  const { body: reqBody, files } = await parseUpload(req, ['cv', 'photo']);
  try {
    const { skills, languages, currentSalary, expectedSalary, experience, introVideoUrl } = reqBody;
    // Allow-list: a candidate must not be able to change their email, status,
    // visibility (isPublic), cvId, notes, category/industry etc.
    const data: any = pickFields(reqBody, PROFILE_TEXT_FIELDS);
    for (const k of Object.keys(data)) {
      data[k] = Array.isArray(data[k]) ? String(data[k][0]) : String(data[k]);
    }
    for (const k of ['firstName', 'lastName', 'phone', 'currency']) {
      if (data[k] !== undefined && !data[k].trim()) return json({ error: `${k} cannot be empty` }, 400);
    }

    if (files?.cv)    data.cvPath = files.cv[0].path;
    if (files?.photo) data.photo  = files.photo[0].path;
    // An empty value (sent when the candidate clears a field) clears it.
    if (skills !== undefined)    data.skills    = toList(skills);
    if (languages !== undefined) data.languages = toList(languages);
    for (const [key, raw] of [['currentSalary', currentSalary], ['expectedSalary', expectedSalary]] as const) {
      if (raw === undefined) continue;
      if (raw === '') { data[key] = null; continue; }
      const n = parseFloat(raw);
      if (!Number.isFinite(n) || n < 0) return json({ error: `${key} must be a number` }, 400);
      data[key] = n;
    }
    if (experience === '') data.experience = null;
    else if (experience !== undefined) {
      const n = parseInt(experience, 10);
      if (!Number.isFinite(n) || n < 0) return json({ error: 'experience must be a number' }, 400);
      data.experience = n;
    }
    if (introVideoUrl !== undefined) {
      if (introVideoUrl && !isValidYouTubeUrl(introVideoUrl)) {
        return json({ error: 'Please enter a valid YouTube video URL' }, 400);
      }
      data.introVideoUrl = introVideoUrl || null;
    }

    // Diff every submitted column against the live profile; unchanged values are dropped.
    const before: any = candidate;
    const changes: ChangeSet = {};
    for (const [field, newVal] of Object.entries(data)) {
      const oldVal = before[field] ?? null;
      if (JSON.stringify(oldVal) !== JSON.stringify(newVal ?? null)) changes[field] = { old: oldVal, new: newVal };
    }

    if (!Object.keys(changes).length) {
      await discardStagedFiles(changes);
      return json({ message: 'No changes to submit.' });
    }

    // Nothing goes live yet: the edit waits for a Super Admin (profileChanges.controller).
    const rawReason = Array.isArray(reqBody.reason) ? reqBody.reason[0] : reqBody.reason;
    const reason = typeof rawReason === 'string' ? rawReason.trim() : '';
    if (reason.length < 3) {
      await discardStagedFiles(changes);
      return json({ error: 'Please tell us why you are making this change.' }, 400);
    }
    if (reason.length > 1000) {
      await discardStagedFiles(changes);
      return json({ error: 'Reason must be 1000 characters or fewer.' }, 400);
    }

    const pending = await prisma.candidateProfileChange.findFirst({
      where: { candidateId: candidate.id, status: 'PENDING' }, select: { id: true },
    });
    if (pending) {
      await discardStagedFiles(changes);
      return json({ error: 'You already have changes awaiting approval. Withdraw them first to submit new ones.' }, 409);
    }

    const request = await prisma.candidateProfileChange.create({
      data: { candidateId: candidate.id, changes, reason },
    });
    notifyAdminsOfRequest(before, changes, reason)
      .catch((e: any) => console.error('[candidateAuth] approval request email failed:', e.message));

    return json({ message: 'Your changes have been sent for approval.', request }, 202);
  } catch (err: any) {
    return json({ error: err.message }, 400);
  }
});

/* ── My profile change requests (newest first) ── */
export const myProfileChanges = handler(async (req) => {
  const { candidate } = await requireCandidate(req);
  const requests = await prisma.candidateProfileChange.findMany({
    where: { candidateId: candidate.id },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: { id: true, changes: true, reason: true, status: true, reviewedAt: true, reviewNote: true, createdAt: true },
  });
  return json(requests);
});

/* ── Withdraw a pending request ── */
export const withdrawProfileChange = handler<{ id: string }>(async (req, { params }) => {
  const { candidate } = await requireCandidate(req);
  const request = await prisma.candidateProfileChange.findFirst({ where: { id: params.id, candidateId: candidate.id } });
  if (!request) return json({ error: 'Not found' }, 404);
  // Conditional update so a withdraw racing an approval can't both win.
  const { count } = await prisma.candidateProfileChange.updateMany({
    where: { id: request.id, status: 'PENDING' }, data: { status: 'WITHDRAWN' },
  });
  if (!count) return json({ error: 'This request has already been reviewed.' }, 409);
  await discardStagedFiles(request.changes as ChangeSet);
  return json({ message: 'Request withdrawn.' });
});

/* ── Get edit history ── */
export const editHistory = handler(async (req) => {
  const { candidate } = await requireCandidate(req);
  const history = await prisma.candidateEditHistory.findMany({
    where: { candidateId: candidate.id },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  return json(history);
});

/* ── Apply to a job as myself. The candidate always comes from the session, never the body. ── */
export const apply = handler(async (req) => {
  const { candidate } = await requireCandidate(req);
  const { jobId } = await body(req);
  if (!jobId || typeof jobId !== 'string') return json({ error: 'jobId is required' }, 400);

  // Same rule as the public job list (jobs.controller listPublic): only open, published jobs.
  // Unpublished jobs get the same 404 as missing ones so they aren't revealed.
  const job = await prisma.job.findUnique({ where: { id: jobId }, select: { status: true, isPublished: true } });
  if (!job || !job.isPublished) return json({ error: 'Job not found' }, 404);
  if (job.status !== 'OPEN') return json({ error: 'This job is no longer accepting applications' }, 400);

  try {
    const application = await prisma.candidateJob.create({
      data: { candidateId: candidate.id, jobId },
      include: { job: { include: { client: { select: { companyName: true } } } } },
    });
    return json(application, 201);
  } catch (err: any) {
    if (err?.code === 'P2002') return json({ error: 'You have already applied to this job' }, 409);
    throw err;
  }
});

/* ── Shared With: which companies my profile has been shared with ── */
export const shares = handler(async (req) => {
  const { candidate } = await requireCandidate(req);
  const rows = await prisma.profileShare.findMany({
    where: { candidateId: candidate.id, status: { not: 'WITHDRAWN' } },
    select: {
      id: true,
      sentAt: true,
      status: true,
      client: { select: { companyName: true } },
      job: { select: { title: true } },
    },
    orderBy: { sentAt: 'desc' },
  });
  return json(rows);
});

/* ── My industry tracking (read-only, only what admin made visible to me) ── */
export const tracking = handler(async (req) => {
  const { candidate } = await requireCandidate(req);
  const records = await prisma.candidateTracking.findMany({
    where: { candidateId: candidate.id, visibility: 'PUBLIC', visibleToCandidate: true },
    select: { id: true, industry: { select: { key: true, name: true, color: true } }, data: true, updatedAt: true },
    orderBy: { createdAt: 'asc' },
  });
  return json(records);
});

/* ── My requested documents ── */
export const documentRequests = handler(async (req) => {
  const { candidate } = await requireCandidate(req);
  const requests = await prisma.documentRequest.findMany({
    where: { candidateId: candidate.id },
    select: {
      id: true, title: true, description: true, status: true,
      fileSize: true, mimeType: true, requestedAt: true, uploadedAt: true,
      verifiedAt: true, rejectionReason: true,
    },
    orderBy: { requestedAt: 'desc' },
  });
  return json(requests);
});

/* ── Upload a document against a request ── */
export const uploadDocument = handler<{ id: string }>(async (req, { params }) => {
  const { candidate } = await requireCandidate(req);
  const { file } = await parseUpload(req, ['file']);
  try {
    if (!file) return json({ error: 'File is required' }, 400);
    const request = await prisma.documentRequest.findUnique({
      where: { id: params.id },
      include: { requestedByUser: { select: { email: true, name: true } } },
    });
    if (!request || request.candidateId !== candidate.id) return json({ error: 'Request not found' }, 404);
    if (!['REQUESTED', 'REJECTED'].includes(request.status)) {
      return json({ error: 'This document has already been uploaded' }, 400);
    }

    const updated = await prisma.documentRequest.update({
      where: { id: request.id },
      data: {
        filePath: file.path, fileSize: file.size, mimeType: file.mimetype,
        status: 'UPLOADED', uploadedAt: new Date(), rejectionReason: null,
      },
    });

    if (request.requestedByUser?.email) {
      sendTemplatedMail({
        templateSlug: 'document-uploaded-notify',
        to: request.requestedByUser.email,
        data: {
          candidateFullName: `${candidate.firstName} ${candidate.lastName}`,
          documentTitle: request.title,
        },
      }).catch((e) => console.error('document upload notify failed', e));
    }

    return json(updated);
  } catch (err: any) {
    return json({ error: err.message }, 400);
  }
});

/* ── Download my own uploaded document ── */
export const downloadDocument = handler<{ id: string }>(async (req, { params }) => {
  const { candidate } = await requireCandidate(req);
  const request = await prisma.documentRequest.findUnique({ where: { id: params.id } });
  if (!request || request.candidateId !== candidate.id || !request.filePath) {
    return json({ error: 'File not found' }, 404);
  }
  // The request title ("Passport copy") carries no extension, so fileResponse
  // appends the stored file's — otherwise the download has no type.
  return fileResponse(request.filePath, request.title, {
    inline: wantsInline(req),
    mimeType: request.mimeType,
  });
});

/* ── Change password ── */
export const changePassword = handler(async (req) => {
  const { candidateAccount } = await requireCandidate(req);
  const { currentPassword, newPassword } = await body(req);
  if (!currentPassword || !newPassword) return json({ error: 'Both passwords required' }, 400);
  if (String(newPassword).length < 8) return json({ error: 'Password must be at least 8 characters' }, 400);

  try {
    const valid = await bcrypt.compare(String(currentPassword), candidateAccount.password);
    if (!valid) return json({ error: 'Current password is incorrect' }, 400);

    const hashed = await bcrypt.hash(String(newPassword), 12);
    // Revoke the refresh token as the staff endpoint does, so a session opened
    // with the old password can't keep renewing itself for the next 30 days.
    await prisma.candidateAccount.update({
      where: { id: candidateAccount.id },
      data: { password: hashed, refreshToken: null },
    });
    await revokeAllSessions('candidate', candidateAccount.candidateId, 'password_changed');
    return json({ message: 'Password changed successfully' });
  } catch {
    return json({ error: 'Server error' }, 500);
  }
});

/* ── Logout ── */
export const logout = handler(async (req) => {
  const { candidateAccount } = await requireCandidate(req);
  const b = await body(req).catch(() => ({}));
  // Ends this session only; other devices stay signed in.
  const found = await revokeCurrentSession(req, 'candidate', candidateAccount.candidateId, b?.refreshToken);
  if (!found && candidateAccount.refreshToken) {
    await prisma.candidateAccount.update({ where: { id: candidateAccount.id }, data: { refreshToken: null } });
  }
  return json({ message: 'Logged out' });
});
