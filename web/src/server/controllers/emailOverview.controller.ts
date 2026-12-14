/**
 * GET /api/emails/overview — KPIs for the Email hub landing page.
 * Permission module: `emails` (view).
 */
import { prisma } from '@/lib/prisma';
import { requirePermission } from '../permissions';
import { handler, json } from '../http';

const DAY = 86_400_000;

export const overview = handler(async (req) => {
  await requirePermission(req, 'emails', 'view');
  const since = new Date(Date.now() - 30 * DAY);
  const sentWhere = { status: 'SENT', sentAt: { gte: since } };
  const trackedWhere = { ...sentWhere, trackingToken: { not: null } };

  const [sent, failed, pending, tracked, opened, clicked, activeAutomations, totalAutomations, suppressed, campaignsSent, recentCampaigns, sentRows] = await Promise.all([
    prisma.scheduledEmail.count({ where: sentWhere }),
    prisma.scheduledEmail.count({ where: { status: 'FAILED', updatedAt: { gte: since } } }),
    prisma.scheduledEmail.count({ where: { status: 'PENDING' } }),
    prisma.scheduledEmail.count({ where: trackedWhere }),
    prisma.scheduledEmail.count({ where: { ...trackedWhere, openedAt: { not: null } } }),
    prisma.scheduledEmail.count({ where: { ...trackedWhere, clickedAt: { not: null } } }),
    prisma.emailAutomation.count({ where: { isActive: true } }),
    prisma.emailAutomation.count(),
    prisma.emailSuppression.count(),
    prisma.emailCampaign.count({ where: { status: { in: ['SENT', 'SENDING'] }, updatedAt: { gte: since } } }),
    prisma.emailCampaign.findMany({
      where: { status: { in: ['SENT', 'SENDING', 'SCHEDULED'] } },
      orderBy: { updatedAt: 'desc' }, take: 5,
      select: { id: true, name: true, status: true, totalRecipients: true, sentCount: true, sentAt: true, scheduledAt: true },
    }),
    prisma.scheduledEmail.findMany({ where: sentWhere, select: { sentAt: true, kind: true } }),
  ]);

  const series: { date: string; transactional: number; marketing: number }[] = [];
  const index = new Map<string, number>();
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() - i * DAY).toISOString().slice(0, 10);
    index.set(d, series.length);
    series.push({ date: d, transactional: 0, marketing: 0 });
  }
  for (const r of sentRows) {
    const i = r.sentAt ? index.get(r.sentAt.toISOString().slice(0, 10)) : undefined;
    if (i !== undefined) series[i][r.kind === 'marketing' ? 'marketing' : 'transactional']++;
  }

  // Opens/clicks per recent campaign, for the hub's table.
  const campaignIds = recentCampaigns.map((c) => c.id);
  const [opens, clicks] = await Promise.all([
    (prisma.scheduledEmail.groupBy as any)({ by: ['campaignId'], where: { campaignId: { in: campaignIds }, openedAt: { not: null } }, _count: true }) as Promise<any[]>,
    (prisma.scheduledEmail.groupBy as any)({ by: ['campaignId'], where: { campaignId: { in: campaignIds }, clickedAt: { not: null } }, _count: true }) as Promise<any[]>,
  ]);
  const o = Object.fromEntries(opens.map((g) => [g.campaignId, g._count]));
  const c = Object.fromEntries(clicks.map((g) => [g.campaignId, g._count]));
  const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 0);

  return json({
    sent, failed, pending,
    tracked, opened, clicked,
    openRate: pct(opened, tracked),
    clickRate: pct(clicked, tracked),
    activeAutomations, totalAutomations, suppressed, campaignsSent,
    series,
    recentCampaigns: recentCampaigns.map((rc) => ({
      ...rc, uniqueOpens: o[rc.id] || 0, uniqueClicks: c[rc.id] || 0,
      openRate: pct(o[rc.id] || 0, rc.sentCount), clickRate: pct(c[rc.id] || 0, rc.sentCount),
    })),
  });
});
