// CRM dashboard (/api/crm/dashboard) and lookups (/api/crm/users).
import { prisma } from '@/lib/prisma';
import { hasPermission, requirePermission } from '../permissions';
import { handler, json } from '../http';
import { ISSUED_INVOICE_WHERE, OPEN_DEAL_STAGES, OPEN_TASK_STATUSES, STALE_DAYS, invoiceBalance } from '../crm/constants';
import { todayBounds } from './followUps.controller';

const DAY = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* Active staff who can own deals / be assigned tasks (needs only clients:view, unlike /users). */
export const users = handler(async (req) => {
  await requirePermission(req, 'clients', 'view');
  const list = await prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, name: true, email: true, role: true, avatar: true },
    orderBy: { name: 'asc' },
  });
  return json(list);
});

export const dashboard = handler(async (req) => {
  const user = await requirePermission(req, 'clients', 'view');
  const revenue = await hasPermission(user, 'invoices', 'view') || await hasPermission(user, 'finance', 'view');
  const now = new Date();
  const yearAgo = new Date(now.getTime() - 365 * DAY);
  const { start: todayStart, end: todayEnd } = todayBounds(now);

  const [deals, lastActs, myTasks, myCounts, clientsByStage, newEnquiries] = await Promise.all([
    prisma.deal.findMany({
      select: {
        id: true, title: true, stage: true, value: true, probability: true, createdAt: true,
        expectedCloseDate: true, actualCloseDate: true, source: true, serviceLine: true, score: true,
        nextStep: true, nextStepAt: true, ownerId: true, owner: { select: { id: true, name: true } },
        client: { select: { id: true, companyName: true } },
      },
    }),
    prisma.activity.groupBy({ by: ['dealId'], where: { dealId: { not: null } }, _max: { createdAt: true } }),
    prisma.followUp.findMany({
      where: { assignedTo: user.id, status: { in: OPEN_TASK_STATUSES }, dueDate: { lt: todayEnd } },
      orderBy: { dueDate: 'asc' },
      take: 12,
      include: { client: { select: { id: true, companyName: true } }, deal: { select: { id: true, title: true } } },
    }),
    Promise.all([
      prisma.followUp.count({ where: { assignedTo: user.id, status: { in: OPEN_TASK_STATUSES }, dueDate: { lt: now } } }),
      prisma.followUp.count({ where: { assignedTo: user.id, status: { in: OPEN_TASK_STATUSES }, dueDate: { gte: todayStart, lt: todayEnd } } }),
      prisma.followUp.count({ where: { assignedTo: user.id, status: { in: OPEN_TASK_STATUSES } } }),
    ]),
    prisma.client.groupBy({ by: ['lifecycleStage'], _count: true }),
    prisma.clientEnquiry.count({ where: { status: 'NEW' } }),
  ]);

  const open = deals.filter((d) => OPEN_DEAL_STAGES.includes(d.stage));
  const lastMap = new Map(lastActs.map((a) => [a.dealId, a._max.createdAt]));

  // Pipeline by stage
  const pipeline = ['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION'].map((stage) => {
    const s = open.filter((d) => d.stage === stage);
    return {
      stage, count: s.length,
      value: s.reduce((a, d) => a + d.value, 0),
      weighted: s.reduce((a, d) => a + (d.value * d.probability) / 100, 0),
    };
  });

  // Weighted forecast by expected close month, next 6 months (past-dated open deals count in this month).
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const forecast = Array.from({ length: 6 }, (_, i) => {
    const m = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + i, 1));
    return { key: `${m.getUTCFullYear()}-${m.getUTCMonth()}`, month: `${MONTHS[m.getUTCMonth()]} ${String(m.getUTCFullYear()).slice(2)}`, weighted: 0, value: 0, count: 0 };
  });
  let undatedValue = 0;
  for (const d of open) {
    if (!d.expectedCloseDate) { undatedValue += d.value; continue; }
    const c = d.expectedCloseDate < monthStart ? monthStart : d.expectedCloseDate;
    const b = forecast.find((f) => f.key === `${c.getUTCFullYear()}-${c.getUTCMonth()}`);
    if (!b) continue;
    b.weighted += (d.value * d.probability) / 100;
    b.value += d.value;
    b.count += 1;
  }

  // Win rate and sales cycle over the last 12 months
  const closed12 = deals.filter((d) => d.actualCloseDate && d.actualCloseDate >= yearAgo && (d.stage === 'WON' || d.stage === 'LOST'));
  const won12 = closed12.filter((d) => d.stage === 'WON');
  const winRate = closed12.length ? (won12.length / closed12.length) * 100 : 0;
  const cycle = won12.map((d) => (d.actualCloseDate!.getTime() - d.createdAt.getTime()) / DAY);
  const avgCycleDays = cycle.length ? cycle.reduce((a, n) => a + n, 0) / cycle.length : 0;
  const wonValue12 = won12.reduce((a, d) => a + d.value, 0);

  // Leaderboard by owner
  const owners = new Map<string, any>();
  for (const d of deals) {
    const key = d.ownerId || 'none';
    const o = owners.get(key) || { ownerId: d.ownerId, name: d.owner?.name || 'Unassigned', openCount: 0, openValue: 0, weighted: 0, wonCount: 0, wonValue: 0, lostCount: 0 };
    if (OPEN_DEAL_STAGES.includes(d.stage)) { o.openCount++; o.openValue += d.value; o.weighted += (d.value * d.probability) / 100; }
    if (d.actualCloseDate && d.actualCloseDate >= yearAgo) {
      if (d.stage === 'WON') { o.wonCount++; o.wonValue += d.value; }
      if (d.stage === 'LOST') o.lostCount++;
    }
    owners.set(key, o);
  }
  const leaderboard = [...owners.values()]
    .map((o) => ({ ...o, winRate: o.wonCount + o.lostCount ? Math.round((o.wonCount / (o.wonCount + o.lostCount)) * 100) : null }))
    .sort((a, b) => b.wonValue - a.wonValue || b.weighted - a.weighted);

  const groupBy = (key: 'source' | 'serviceLine') => {
    const m = new Map<string, any>();
    for (const d of deals) {
      const k = d[key] || 'Not set';
      const g = m.get(k) || { name: k, openCount: 0, openValue: 0, wonCount: 0, wonValue: 0, total: 0 };
      g.total++;
      if (OPEN_DEAL_STAGES.includes(d.stage)) { g.openCount++; g.openValue += d.value; }
      if (d.stage === 'WON' && d.actualCloseDate && d.actualCloseDate >= yearAgo) { g.wonCount++; g.wonValue += d.value; }
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.openValue + b.wonValue - (a.openValue + a.wonValue));
  };

  // Stale open deals
  const stale = open
    .map((d) => ({ ...d, lastActivityAt: lastMap.get(d.id) || d.createdAt }))
    .filter((d) => now.getTime() - new Date(d.lastActivityAt).getTime() > STALE_DAYS * DAY)
    .sort((a, b) => new Date(a.lastActivityAt).getTime() - new Date(b.lastActivityAt).getTime())
    .slice(0, 10)
    .map((d) => ({
      id: d.id, title: d.title, stage: d.stage, value: d.value, client: d.client, owner: d.owner, score: d.score,
      lastActivityAt: d.lastActivityAt,
      daysIdle: Math.floor((now.getTime() - new Date(d.lastActivityAt).getTime()) / DAY),
    }));
  const staleCount = open.filter((d) => now.getTime() - new Date(lastMap.get(d.id) || d.createdAt).getTime() > STALE_DAYS * DAY).length;
  const overdueNextSteps = open.filter((d) => d.nextStepAt && d.nextStepAt < now).length;

  // Revenue side (finance permission only)
  let topClients: any[] | null = null;
  let receivables: any = null;
  if (revenue) {
    const [billed, openInvoices] = await Promise.all([
      prisma.invoice.groupBy({
        by: ['clientId'], where: { ...ISSUED_INVOICE_WHERE, issueDate: { gte: yearAgo } },
        _sum: { totalAmount: true }, _count: true,
        orderBy: { _sum: { totalAmount: 'desc' } }, take: 8,
      }),
      prisma.invoice.findMany({
        where: ISSUED_INVOICE_WHERE,
        select: { totalAmount: true, amountPaid: true, amountCredited: true, dueDate: true, clientId: true },
      }),
    ]);
    const names = await prisma.client.findMany({ where: { id: { in: billed.map((b) => b.clientId) } }, select: { id: true, companyName: true } });
    topClients = billed.map((b) => ({
      clientId: b.clientId,
      companyName: names.find((n) => n.id === b.clientId)?.companyName || '—',
      billed: b._sum.totalAmount || 0,
      invoices: b._count,
    }));
    let outstanding = 0, overdue = 0, overdue30 = 0;
    const debtors = new Set<string>();
    for (const i of openInvoices) {
      const bal = invoiceBalance(i);
      if (bal <= 0.005) continue;
      outstanding += bal;
      debtors.add(i.clientId);
      if (i.dueDate && i.dueDate < now) {
        overdue += bal;
        if (now.getTime() - i.dueDate.getTime() > 30 * DAY) overdue30 += bal;
      }
    }
    receivables = { outstanding, overdue, overdue30, debtors: debtors.size };
  }

  return json({
    kpis: {
      openValue: open.reduce((a, d) => a + d.value, 0),
      weightedForecast: open.reduce((a, d) => a + (d.value * d.probability) / 100, 0),
      openCount: open.length,
      winRate: Number(winRate.toFixed(1)),
      avgCycleDays: Number(avgCycleDays.toFixed(1)),
      wonValue12, wonCount12: won12.length, closedCount12: closed12.length,
      staleCount, overdueNextSteps, newEnquiries,
    },
    pipeline,
    forecast: forecast.map(({ key, ...f }) => f),
    undatedValue,
    leaderboard,
    bySource: groupBy('source'),
    byServiceLine: groupBy('serviceLine'),
    myTasks: {
      overdue: myCounts[0], dueToday: myCounts[1], open: myCounts[2],
      items: myTasks,
    },
    stale,
    clientsByLifecycle: clientsByStage.map((c) => ({ stage: c.lifecycleStage, count: c._count })),
    topClients,
    receivables,
  });
});
