/**
 * Deal score and client lead score (both 0–100).
 *
 * Deal score (open deals; WON = 100, LOST = 0):
 *   stage probability            up to 35
 *   value vs median open deal    up to 15
 *   recency of last activity     up to 20
 *   future next step             10 (5 with no date)
 *   contact on the deal          10 if decision maker, else 5
 *   expected close in the future 5   (+5 more when within 30 days)
 *   overdue next step            −15
 *
 * Client lead score:
 *   engagement (activities, 90d) up to 25
 *   open deals                   up to 20
 *   billed revenue (12 months)   up to 25
 *   recency of last contact      up to 20
 *   rating HOT / WARM            10 / 5
 *
 * Scores are written with raw SQL so refreshing them never bumps `updatedAt`.
 */
import { prisma } from '@/lib/prisma';
import { ISSUED_INVOICE_WHERE, OPEN_DEAL_STAGES, STAGE_PROBABILITY } from './constants';

const DAY = 86_400_000;
const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

function median(values: number[]) {
  const v = values.filter((x) => x > 0).sort((a, b) => a - b);
  if (!v.length) return 0;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

export interface DealScoreInput {
  stage: string;
  probability?: number | null;
  value: number;
  createdAt: Date;
  expectedCloseDate?: Date | null;
  nextStep?: string | null;
  nextStepAt?: Date | null;
  contact?: { isDecisionMaker: boolean } | null;
}

export function computeDealScore(d: DealScoreInput, ctx: { medianValue: number; lastActivityAt?: Date | null; now?: Date }) {
  if (d.stage === 'WON') return 100;
  if (d.stage === 'LOST') return 0;
  const now = ctx.now || new Date();
  let s = 0;
  const prob = d.probability ?? STAGE_PROBABILITY[d.stage] ?? 10;
  s += (prob / 100) * 35;

  if (ctx.medianValue > 0) s += Math.min(15, (d.value / ctx.medianValue) * 7.5);
  else if (d.value > 0) s += 7.5;

  const last = ctx.lastActivityAt || d.createdAt;
  const days = (now.getTime() - new Date(last).getTime()) / DAY;
  s += days <= 3 ? 20 : days <= 7 ? 15 : days <= 14 ? 10 : days <= 30 ? 4 : 0;

  if (d.nextStepAt) {
    if (new Date(d.nextStepAt) >= now) s += 10;
    else s -= 15;
  } else if (d.nextStep) s += 5;

  if (d.contact) s += d.contact.isDecisionMaker ? 10 : 5;

  if (d.expectedCloseDate && new Date(d.expectedCloseDate) >= now) {
    s += 5;
    if (new Date(d.expectedCloseDate).getTime() - now.getTime() <= 30 * DAY) s += 5;
  }
  return clamp(s);
}

async function openMedian() {
  const open = await prisma.deal.findMany({ where: { stage: { in: OPEN_DEAL_STAGES as any } }, select: { value: true } });
  return median(open.map((d) => d.value));
}

/** Last activity date per deal. */
async function lastActivityByDeal(ids: string[]) {
  if (!ids.length) return new Map<string, Date>();
  const rows = await prisma.activity.groupBy({ by: ['dealId'], where: { dealId: { in: ids } }, _max: { createdAt: true } });
  return new Map(rows.filter((r) => r.dealId).map((r) => [r.dealId as string, r._max.createdAt as Date]));
}

/** Recomputes and stores the score of the given deals. Returns id → score. */
export async function refreshDealScores(ids: string[], medianValue?: number) {
  const out = new Map<string, number>();
  if (!ids.length) return out;
  const [deals, med, last] = await Promise.all([
    prisma.deal.findMany({
      where: { id: { in: ids } },
      select: {
        id: true, stage: true, probability: true, value: true, createdAt: true, expectedCloseDate: true,
        nextStep: true, nextStepAt: true, score: true, contact: { select: { isDecisionMaker: true } },
      },
    }),
    medianValue !== undefined ? Promise.resolve(medianValue) : openMedian(),
    lastActivityByDeal(ids),
  ]);
  for (const d of deals) {
    const score = computeDealScore(d, { medianValue: med, lastActivityAt: last.get(d.id) });
    out.set(d.id, score);
    if (score !== d.score) await prisma.$executeRaw`UPDATE deals SET score = ${score} WHERE id = ${d.id}`;
  }
  return out;
}

/** Fire-and-forget refresh of one deal (and its client's lead score). */
export function refreshDealScoreSoon(dealId: string, clientId?: string | null) {
  void (async () => {
    try {
      await refreshDealScores([dealId]);
      if (clientId) await refreshClientScores([clientId]);
    } catch (e: any) {
      console.error('[crm] score refresh failed', e?.message || e);
    }
  })();
}

export async function refreshClientScores(ids: string[]) {
  const out = new Map<string, number>();
  if (!ids.length) return out;
  const now = new Date();
  const since90 = new Date(now.getTime() - 90 * DAY);
  const since365 = new Date(now.getTime() - 365 * DAY);
  const [clients, acts, lastAct, openDeals, billed] = await Promise.all([
    prisma.client.findMany({ where: { id: { in: ids } }, select: { id: true, rating: true, lastContactedAt: true, leadScore: true } }),
    prisma.activity.groupBy({ by: ['clientId'], where: { clientId: { in: ids }, createdAt: { gte: since90 } }, _count: true }),
    prisma.activity.groupBy({ by: ['clientId'], where: { clientId: { in: ids }, type: { notIn: ['SYSTEM'] } }, _max: { createdAt: true } }),
    prisma.deal.groupBy({ by: ['clientId'], where: { clientId: { in: ids }, stage: { in: OPEN_DEAL_STAGES as any } }, _count: true, _sum: { value: true } }),
    prisma.invoice.groupBy({ by: ['clientId'], where: { clientId: { in: ids }, ...ISSUED_INVOICE_WHERE, issueDate: { gte: since365 } }, _sum: { totalAmount: true } }),
  ]);
  const actMap = new Map(acts.map((a) => [a.clientId, a._count]));
  const lastMap = new Map(lastAct.map((a) => [a.clientId, a._max.createdAt]));
  const dealMap = new Map(openDeals.map((d) => [d.clientId, d]));
  const billMap = new Map(billed.map((b) => [b.clientId, b._sum.totalAmount || 0]));

  for (const c of clients) {
    let s = 0;
    s += Math.min(25, (actMap.get(c.id) || 0) * 5);
    const od = dealMap.get(c.id);
    if (od) s += Math.min(20, od._count * 10);
    const rev = billMap.get(c.id) || 0;
    s += rev >= 200_000 ? 25 : rev >= 50_000 ? 20 : rev > 0 ? 12 : 0;
    const candidates = [c.lastContactedAt, lastMap.get(c.id)].filter(Boolean) as Date[];
    const last = candidates.length ? Math.max(...candidates.map((d) => new Date(d).getTime())) : 0;
    if (last) {
      const days = (now.getTime() - last) / DAY;
      s += days <= 7 ? 20 : days <= 30 ? 12 : days <= 90 ? 5 : 0;
    }
    if (c.rating === 'HOT') s += 10;
    else if (c.rating === 'WARM') s += 5;
    const score = clamp(s);
    out.set(c.id, score);
    if (score !== c.leadScore) await prisma.$executeRaw`UPDATE clients SET lead_score = ${score} WHERE id = ${c.id}`;
  }
  return out;
}

/* ── Rolling batches for the sweep ── */
const g = globalThis as unknown as { __crmDealCursor?: string; __crmClientCursor?: string };

export async function refreshDealScoreBatch(size = 150) {
  const batch = await prisma.deal.findMany({
    where: { stage: { in: OPEN_DEAL_STAGES as any }, ...(g.__crmDealCursor && { id: { gt: g.__crmDealCursor } }) },
    orderBy: { id: 'asc' }, take: size, select: { id: true },
  });
  g.__crmDealCursor = batch.length < size ? undefined : batch[batch.length - 1].id;
  await refreshDealScores(batch.map((d) => d.id));
  return batch.length;
}

export async function refreshClientScoreBatch(size = 150) {
  const batch = await prisma.client.findMany({
    where: g.__crmClientCursor ? { id: { gt: g.__crmClientCursor } } : {},
    orderBy: { id: 'asc' }, take: size, select: { id: true },
  });
  g.__crmClientCursor = batch.length < size ? undefined : batch[batch.length - 1].id;
  await refreshClientScores(batch.map((c) => c.id));
  return batch.length;
}
