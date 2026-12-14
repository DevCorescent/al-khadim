/**
 * Admin API for the suppression (do-not-email) list. Permission module: `emails`.
 */
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { body, handler, json, query } from '../http';
import { pagination } from '../validate';
import { SUPPRESSION_REASONS, SUPPRESSION_SCOPES, suppress } from '../automation/suppression';
import { normEmail } from '../automation/links';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* GET /emails/suppressions?search=&reason=&page=&limit= */
export const list = handler(async (req) => {
  await requirePermission(req, 'emails', 'view');
  const q = query(req);
  const { page, limit, skip } = pagination(q, { defaultLimit: 25, maxLimit: 200 });
  const where: any = {};
  if (q.search) where.email = { contains: String(q.search).trim().toLowerCase() };
  if (q.reason && SUPPRESSION_REASONS.includes(q.reason)) where.reason = q.reason;
  if (q.scope && SUPPRESSION_SCOPES.includes(q.scope)) where.scope = q.scope;
  const [data, total, byReason] = await Promise.all([
    prisma.emailSuppression.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: limit }),
    prisma.emailSuppression.count({ where }),
    (prisma.emailSuppression.groupBy as any)({ by: ['reason'], _count: true }) as Promise<any[]>,
  ]);
  return json({ data, total, page, limit, byReason: Object.fromEntries(byReason.map((r) => [r.reason, r._count])) });
});

/* POST /emails/suppressions { email, reason?, scope? } */
export const add = handler(async (req) => {
  const user = await requirePermission(req, 'emails', 'edit');
  const { email, reason = 'MANUAL', scope = 'marketing' } = (await body(req)) || {};
  const e = normEmail(String(email || ''));
  if (!EMAIL_RE.test(e)) return json({ error: 'Enter a valid email address' }, 400);
  const row = await suppress(e, { reason, scope, source: `admin:${user.id}` });
  return json(row, 201);
});

/* DELETE /emails/suppressions/:id */
export const remove = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'emails', 'delete');
  await prisma.emailSuppression.delete({ where: { id: params.id } }).catch(() => null);
  return json({ message: 'Removed from the suppression list' });
});

/**
 * POST /emails/suppressions/import { csv | emails[], reason?, scope? }
 * Accepts CSV text (any column containing an email address is picked up) or a
 * plain list. Existing entries are left untouched.
 */
export const importList = handler(async (req) => {
  const user = await requirePermission(req, 'emails', 'edit');
  const b = (await body(req)) || {};
  const reason = SUPPRESSION_REASONS.includes(b.reason) ? b.reason : 'MANUAL';
  const scope = SUPPRESSION_SCOPES.includes(b.scope) ? b.scope : 'marketing';
  const raw: string = Array.isArray(b.emails) ? b.emails.join('\n') : String(b.csv || '');
  const found = [...new Set((raw.match(/[^\s,;"'<>]+@[^\s,;"'<>]+\.[^\s,;"'<>]+/g) || []).map(normEmail).filter((e) => EMAIL_RE.test(e)))];
  if (!found.length) return json({ error: 'No email addresses found' }, 400);
  if (found.length > 50_000) return json({ error: 'At most 50,000 addresses per import' }, 400);
  let added = 0;
  for (let i = 0; i < found.length; i += 1000) {
    const res = await prisma.emailSuppression.createMany({
      data: found.slice(i, i + 1000).map((email) => ({ email, reason, scope, source: `import:${user.id}` })),
      skipDuplicates: true,
    });
    added += res.count;
  }
  return json({ found: found.length, added, skipped: found.length - added });
});
