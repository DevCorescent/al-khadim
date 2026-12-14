// Performance reviews (1–5 overall rating + per-criterion scores).
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { HttpError, body, handler, json } from '../http';
import { pickFields, toDate, toNumber } from '../validate';
import { diffFields, logEmployee, staffActor } from '../hr/employeeLog';
import { humanize } from '../hr/employees';

export const REVIEW_CRITERIA = ['punctuality', 'quality', 'productivity', 'teamwork', 'safety', 'attendance', 'communication'];
const REVIEW_STATUSES = ['DRAFT', 'SHARED', 'ACKNOWLEDGED'];
const FIELDS = ['periodLabel', 'reviewDate', 'reviewerName', 'rating', 'scores', 'strengths', 'improvements', 'goals', 'clientFeedback', 'status'];
const LABELS: Record<string, string> = {
  periodLabel: 'Period', reviewDate: 'Review date', reviewerName: 'Reviewer', rating: 'Overall rating', status: 'Status',
  strengths: 'Strengths', improvements: 'Improvements', goals: 'Goals', clientFeedback: 'Client feedback',
};

function reviewData(input: any, isCreate: boolean) {
  const data: any = pickFields(input || {}, FIELDS);
  if (isCreate || data.periodLabel !== undefined) {
    if (!data.periodLabel || !String(data.periodLabel).trim()) throw new HttpError(400, 'Review period is required');
    data.periodLabel = String(data.periodLabel).trim();
  }
  if (data.reviewDate !== undefined || isCreate) data.reviewDate = toDate(data.reviewDate, 'reviewDate') || new Date();
  if (data.scores !== undefined) {
    const raw = typeof data.scores === 'string' ? JSON.parse(data.scores || '{}') : data.scores || {};
    const scores: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw)) {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 1 && n <= 5) scores[k.slice(0, 40)] = Math.round(n * 2) / 2;
    }
    data.scores = scores;
  }
  if (data.rating !== undefined || isCreate) {
    let r = toNumber(data.rating, 'rating');
    if (r === undefined && data.scores && Object.keys(data.scores).length) {
      const vals = Object.values(data.scores) as number[];
      r = vals.reduce((s, v) => s + v, 0) / vals.length;
    }
    if (r === undefined || r < 1 || r > 5) throw new HttpError(400, 'Overall rating must be between 1 and 5');
    data.rating = Math.round(r * 10) / 10;
  }
  if (data.status !== undefined && !REVIEW_STATUSES.includes(data.status)) throw new HttpError(400, 'Invalid status');
  for (const f of ['reviewerName', 'strengths', 'improvements', 'goals', 'clientFeedback']) if (data[f] === '') data[f] = null;
  return data;
}

/** GET /api/employees/:id/reviews */
export const listForEmployee = handler<{ id: string }>(async (req, { params }) => {
  await requirePermission(req, 'employees', 'view');
  return json(await prisma.performanceReview.findMany({ where: { employeeId: params.id }, orderBy: { reviewDate: 'desc' } }));
});

/** POST /api/employees/:id/reviews */
export const create = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'edit');
  if (!(await prisma.employee.findUnique({ where: { id: params.id }, select: { id: true } }))) throw new HttpError(404, 'Employee not found');
  const data = reviewData(await body(req), true);
  const row = await prisma.performanceReview.create({
    data: { ...data, employeeId: params.id, reviewerId: user.id, reviewerName: data.reviewerName || user.name },
  });
  await logEmployee({
    employeeId: params.id, category: 'REVIEW', action: 'created',
    title: `Performance review ${row.periodLabel} — ${row.rating}/5`,
    details: row.status !== 'DRAFT' ? humanize(row.status) : 'Draft',
    ref: { type: 'PerformanceReview', id: row.id }, actor: staffActor(user),
  });
  return json(row, 201);
});

/** PUT /api/hr/reviews/:id */
export const update = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'edit');
  const existing = await prisma.performanceReview.findUnique({ where: { id: params.id } });
  if (!existing) throw new HttpError(404, 'Review not found');
  const data = reviewData(await body(req), false);
  const row = await prisma.performanceReview.update({ where: { id: params.id }, data });
  const changes = diffFields(existing, data, LABELS);
  if (data.scores && JSON.stringify(existing.scores || {}) !== JSON.stringify(data.scores)) {
    changes.push({ field: 'scores', label: 'Scores', from: existing.scores ? JSON.stringify(existing.scores) : null, to: JSON.stringify(data.scores) });
  }
  if (changes.length) {
    await logEmployee({
      employeeId: row.employeeId, category: 'REVIEW', action: 'updated',
      title: `Performance review ${row.periodLabel} updated`, changes, ref: { type: 'PerformanceReview', id: row.id }, actor: staffActor(user),
    });
  }
  return json(row);
});

/** DELETE /api/hr/reviews/:id */
export const remove = handler<{ id: string }>(async (req, { params }) => {
  const user = await requirePermission(req, 'employees', 'delete', ['employees', 'edit']);
  const existing = await prisma.performanceReview.findUnique({ where: { id: params.id } });
  if (!existing) throw new HttpError(404, 'Review not found');
  await prisma.performanceReview.delete({ where: { id: params.id } });
  await logEmployee({
    employeeId: existing.employeeId, category: 'REVIEW', action: 'deleted',
    title: `Performance review ${existing.periodLabel} deleted`, actor: staffActor(user),
  });
  return json({ message: 'Review deleted' });
});
