// Dashboard overview: one permission-aware payload feeding the customisable widget dashboard.
// Every section is computed only when the signed-in user may see the underlying module, and
// is returned as `null` otherwise (the client hides widgets whose section is null).
import { prisma } from '@/lib/prisma';
import { hasPermission, requirePermission } from '../permissions';
import { handler, json } from '../http';
import { dayDate, todayKey } from '../hr/timeUtil';

const DAY = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const OPEN_STAGES = ['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION'] as const;
const FUNNEL = ['NEW', 'SCREENING', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'INTERVIEWED', 'OFFERED', 'JOINED'] as const;

const sum = <T>(rows: T[], f: (r: T) => number) => rows.reduce((s, r) => s + (Number(f(r)) || 0), 0);
const monthKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}`;

/** The last `n` calendar months, oldest first, with their start/end. */
function lastMonths(n: number, now = new Date()) {
  return Array.from({ length: n }, (_, i) => {
    const start = new Date(now.getFullYear(), now.getMonth() - (n - 1 - i), 1);
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
    return { key: monthKey(start), label: `${MONTHS[start.getMonth()]}${start.getMonth() === 0 || i === 0 ? ` ${String(start.getFullYear()).slice(2)}` : ''}`, start, end };
  });
}

type Attention = { key: string; label: string; detail: string; count: number; href: string; tone: 'critical' | 'warning' | 'info' };

export const overview = handler(async (req) => {
  const user = await requirePermission(req, 'dashboard', 'view');
  const can = async (module: string) => hasPermission(user, module, 'view');
  const [cInv, cFin, cCli, cEnq, cCand, cJobs, cInt, cEmp, cAtt, cLeave, cDocs] = await Promise.all([
    can('invoices'), can('finance'), can('clients'), can('enquiries'), can('candidates'), can('jobs'),
    can('interviews'), can('employees'), can('attendance'), can('leave'), can('documents'),
  ]);
  const seeRevenue = cInv || cFin;

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const yearStart = new Date(now.getFullYear(), 0, 1);
  const months12 = lastMonths(12, now);
  const months6 = months12.slice(6);
  const attention: Attention[] = [];

  // ── Finance ────────────────────────────────────────────────────────────────
  const financeP = seeRevenue ? (async () => {
    const [invoices, open, expenses, payments] = await Promise.all([
      prisma.invoice.findMany({
        where: { docType: 'INVOICE', status: { notIn: ['DRAFT', 'CANCELLED'] }, issueDate: { gte: months12[0].start } },
        select: { totalAmount: true, amountPaid: true, amountCredited: true, issueDate: true },
      }),
      prisma.invoice.findMany({
        where: { docType: 'INVOICE', status: { notIn: ['DRAFT', 'CANCELLED', 'PAID'] } },
        select: { totalAmount: true, amountPaid: true, amountCredited: true, dueDate: true, issueDate: true },
      }),
      cFin ? prisma.expense.findMany({
        where: { status: { in: ['APPROVED', 'PAID'] }, date: { gte: months12[0].start } },
        select: { totalAmount: true, date: true },
      }) : Promise.resolve([] as { totalAmount: number; date: Date }[]),
      prisma.invoicePayment.findMany({
        where: { date: { gte: months12[0].start } }, select: { amount: true, date: true },
      }).catch(() => [] as { amount: number; date: Date }[]),
    ]);

    const series = months12.map(m => {
      const inMonth = <T extends Record<string, any>>(rows: T[], field: keyof T) =>
        rows.filter(r => { const d = new Date(r[field]); return d >= m.start && d < m.end; });
      return {
        month: m.label,
        invoiced: Math.round(sum(inMonth(invoices, 'issueDate'), i => i.totalAmount)),
        collected: Math.round(sum(inMonth(payments, 'date'), p => p.amount)),
        expenses: cFin ? Math.round(sum(inMonth(expenses, 'date'), e => e.totalAmount)) : null,
      };
    });

    const balance = (i: { totalAmount: number; amountPaid: number; amountCredited: number }) =>
      Math.max(0, i.totalAmount - (i.amountPaid || 0) - (i.amountCredited || 0));
    const aging = { current: 0, d30: 0, d60: 0, d90: 0, d90plus: 0 };
    let overdueAmount = 0, overdueCount = 0;
    for (const inv of open) {
      const bal = balance(inv);
      if (bal <= 0.005) continue;
      const due = inv.dueDate ?? inv.issueDate;
      const late = Math.floor((now.getTime() - new Date(due).getTime()) / DAY);
      if (late <= 0) aging.current += bal;
      else {
        overdueAmount += bal; overdueCount++;
        if (late <= 30) aging.d30 += bal; else if (late <= 60) aging.d60 += bal; else if (late <= 90) aging.d90 += bal; else aging.d90plus += bal;
      }
    }
    const ytd = invoices.filter(i => i.issueDate >= yearStart);
    const ytdInvoiced = sum(ytd, i => i.totalAmount);
    const ytdCollected = sum(payments.filter(p => p.date >= yearStart), p => p.amount);
    const cur = series[11], prev = series[10];
    if (overdueCount) attention.push({ key: 'overdue', label: 'Overdue invoices', detail: 'Past their due date', count: overdueCount, href: '/admin/finance/ar-aging', tone: 'critical' });

    return {
      mtdInvoiced: cur.invoiced, lastMonthInvoiced: prev.invoiced,
      mtdCollected: cur.collected, lastMonthCollected: prev.collected,
      mtdExpenses: cur.expenses, lastMonthExpenses: prev.expenses,
      ytdInvoiced: Math.round(ytdInvoiced), ytdCollected: Math.round(ytdCollected),
      outstanding: Math.round(sum(open, balance)),
      overdueAmount: Math.round(overdueAmount), overdueCount,
      collectionRate: ytdInvoiced > 0 ? Math.round((ytdCollected / ytdInvoiced) * 100) : null,
      aging: Object.fromEntries(Object.entries(aging).map(([k, v]) => [k, Math.round(v)])),
      series,
    };
  })() : null;

  // ── CRM / pipeline ─────────────────────────────────────────────────────────
  const crmP = cCli ? (async () => {
    const since90 = new Date(now.getTime() - 90 * DAY);
    const [deals, closed, wonMonth, clientsTotal, clientsMonth, enquiries7, openEnquiries] = await Promise.all([
      prisma.deal.findMany({ where: { stage: { in: [...OPEN_STAGES] } }, select: { stage: true, value: true, probability: true, expectedCloseDate: true } }),
      prisma.deal.groupBy({ by: ['stage'], where: { stage: { in: ['WON', 'LOST'] }, updatedAt: { gte: since90 } }, _count: { _all: true } }),
      prisma.deal.aggregate({ where: { stage: 'WON', OR: [{ actualCloseDate: { gte: monthStart } }, { actualCloseDate: null, updatedAt: { gte: monthStart } }] }, _sum: { value: true }, _count: { _all: true } }),
      prisma.client.count(),
      prisma.client.count({ where: { createdAt: { gte: monthStart } } }),
      cEnq ? prisma.clientEnquiry.count({ where: { createdAt: { gte: new Date(now.getTime() - 7 * DAY) } } }) : Promise.resolve(null),
      cEnq ? prisma.clientEnquiry.count({ where: { status: 'NEW' } }) : Promise.resolve(null),
    ]);
    const won = closed.find(c => c.stage === 'WON')?._count._all ?? 0;
    const lost = closed.find(c => c.stage === 'LOST')?._count._all ?? 0;
    const stalled = deals.filter(d => d.expectedCloseDate && d.expectedCloseDate < now).length;
    if (stalled) attention.push({ key: 'stalled', label: 'Deals past close date', detail: 'Update stage or date', count: stalled, href: '/admin/crm/deals', tone: 'warning' });
    if (openEnquiries) attention.push({ key: 'enquiries', label: 'New enquiries', detail: 'Not yet contacted', count: openEnquiries, href: '/admin/crm/enquiries', tone: 'info' });
    return {
      stages: OPEN_STAGES.map(stage => {
        const rows = deals.filter(d => d.stage === stage);
        return { stage, count: rows.length, value: Math.round(sum(rows, d => d.value)) };
      }),
      pipelineValue: Math.round(sum(deals, d => d.value)),
      weightedValue: Math.round(sum(deals, d => d.value * (d.probability || 0) / 100)),
      openDeals: deals.length,
      wonThisMonth: Math.round(wonMonth._sum.value || 0), wonCountThisMonth: wonMonth._count._all,
      winRate: won + lost ? Math.round((won / (won + lost)) * 100) : null,
      clientsTotal, clientsMonth, enquiries7, openEnquiries,
    };
  })() : null;

  // ── Recruitment ────────────────────────────────────────────────────────────
  const recruitmentP = (cCand || cJobs || cInt) ? (async () => {
    const [byStatus, created, jobs, upcoming, interviewsToday] = await Promise.all([
      cCand ? prisma.candidate.groupBy({ by: ['status'], _count: { _all: true } }) : Promise.resolve([]),
      // One COUNT per month instead of loading every candidate created in the last 6 months.
      cCand ? Promise.all(months6.map(m => prisma.candidate.count({ where: { createdAt: { gte: m.start, lt: m.end } } }))) : Promise.resolve([] as number[]),
      cJobs ? prisma.job.findMany({ where: { status: 'OPEN' }, select: { positionsCount: true, filledCount: true, deadline: true } }) : Promise.resolve(null),
      cInt ? prisma.interview.findMany({
        where: { scheduledAt: { gte: now, lt: new Date(now.getTime() + 7 * DAY) }, status: { notIn: ['CANCELLED', 'COMPLETED'] } },
        orderBy: { scheduledAt: 'asc' }, take: 6,
        select: { id: true, scheduledAt: true, mode: true, candidate: { select: { id: true, firstName: true, lastName: true } }, job: { select: { title: true } } },
      }) : Promise.resolve(null),
      cInt ? prisma.interview.count({ where: { scheduledAt: { gte: dayDate(todayKey()), lt: new Date(dayDate(todayKey()).getTime() + DAY) } } }) : Promise.resolve(null),
    ]);
    const count = (s: string) => (byStatus as any[]).find(r => r.status === s)?._count._all ?? 0;
    const trend = months6.map((m, i) => ({ month: m.label, value: (created as number[])[i] ?? 0 }));
    const closingSoon = jobs ? jobs.filter(j => j.deadline && j.deadline >= now && j.deadline < new Date(now.getTime() + 7 * DAY)).length : 0;
    if (closingSoon) attention.push({ key: 'jobs-deadline', label: 'Job orders closing this week', detail: 'Deadline within 7 days', count: closingSoon, href: '/admin/jobs', tone: 'info' });
    return {
      funnel: cCand ? FUNNEL.map(s => ({ stage: s, count: count(s) })) : null,
      totalCandidates: cCand ? sum(byStatus as any[], r => r._count._all) : null,
      newThisMonth: cCand ? trend[5].value : null, newLastMonth: cCand ? trend[4].value : null,
      trend: cCand ? trend : null,
      openJobs: jobs ? jobs.length : null,
      openPositions: jobs ? sum(jobs as { positionsCount: number; filledCount: number }[], j => Math.max(0, j.positionsCount - j.filledCount)) : null,
      upcomingInterviews: upcoming, interviewsToday,
    };
  })() : null;

  // ── Workforce ──────────────────────────────────────────────────────────────
  const workforceP = (cEmp || cAtt || cLeave || cDocs) ? (async () => {
    const today = dayDate(todayKey());
    const in30 = new Date(now.getTime() + 30 * DAY);
    const [active, attendance, onLeaveToday, pendingLeaves, timesheets, expiring, expired, joiners] = await Promise.all([
      cEmp ? prisma.employee.count({ where: { status: { in: ['ACTIVE', 'ON_LEAVE'] } } }) : Promise.resolve(null),
      cAtt ? prisma.attendance.findMany({ where: { date: today }, select: { status: true, lateMinutes: true, checkIn: true } }) : Promise.resolve(null),
      cLeave ? prisma.leave.count({ where: { status: 'APPROVED', startDate: { lte: today }, endDate: { gte: today } } }) : Promise.resolve(null),
      cLeave ? prisma.leave.count({ where: { status: 'PENDING' } }) : Promise.resolve(null),
      cAtt ? prisma.timesheet.count({ where: { status: { in: ['SUBMITTED', 'CLIENT_APPROVED'] } } }) : Promise.resolve(null),
      cDocs || cEmp ? prisma.document.count({ where: { employeeId: { not: null }, status: { not: 'SUPERSEDED' }, expiryDate: { gte: now, lte: in30 } } }) : Promise.resolve(null),
      cDocs || cEmp ? prisma.document.count({ where: { employeeId: { not: null }, status: { not: 'SUPERSEDED' }, expiryDate: { lt: now }, employee: { status: { in: ['ACTIVE', 'ON_LEAVE'] } } } }) : Promise.resolve(null),
      cEmp ? prisma.employee.count({ where: { joiningDate: { gte: monthStart } } }).catch(() => null) : Promise.resolve(null),
    ]);
    const present = attendance ? attendance.filter(a => ['PRESENT', 'LATE', 'HALF_DAY', 'WFH'].includes(a.status) || (a.checkIn && a.status !== 'ABSENT')).length : null;
    const late = attendance ? attendance.filter(a => a.status === 'LATE' || a.lateMinutes > 0).length : null;
    const absent = attendance ? attendance.filter(a => a.status === 'ABSENT').length : null;
    const notMarked = active != null && attendance ? Math.max(0, active - attendance.length - (onLeaveToday ?? 0)) : null;
    if (expired) attention.push({ key: 'docs-expired', label: 'Expired staff documents', detail: 'Active employees', count: expired, href: '/admin/hr/compliance', tone: 'critical' });
    if (pendingLeaves) attention.push({ key: 'leaves', label: 'Leave requests', detail: 'Awaiting decision', count: pendingLeaves, href: '/admin/leave', tone: 'warning' });
    if (timesheets) attention.push({ key: 'timesheets', label: 'Timesheets to approve', detail: 'Submitted or client-approved', count: timesheets, href: '/admin/timesheets', tone: 'warning' });
    if (expiring) attention.push({ key: 'docs-expiring', label: 'Documents expiring', detail: 'Within 30 days', count: expiring, href: '/admin/hr/compliance', tone: 'info' });
    return { active, present, late, absent, onLeaveToday, notMarked, pendingLeaves, timesheets, expiring, expired, joiners };
  })() : null;

  // ── Tasks (follow-ups) ─────────────────────────────────────────────────────
  const tasksP = (cCli || cCand) ? (async () => {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const tomorrow = new Date(today.getTime() + DAY);
    const open = { isCompleted: false, status: { notIn: ['DONE', 'CANCELLED'] } };
    const [overdue, dueToday, mine] = await Promise.all([
      prisma.followUp.count({ where: { ...open, dueDate: { lt: today } } }),
      prisma.followUp.count({ where: { ...open, dueDate: { gte: today, lt: tomorrow } } }),
      prisma.followUp.findMany({
        where: { ...open, OR: [{ assignedTo: user.id }, { assignedTo: null }] },
        orderBy: { dueDate: 'asc' }, take: 6,
        select: { id: true, subject: true, dueDate: true, priority: true, type: true, client: { select: { companyName: true } }, candidate: { select: { firstName: true, lastName: true } } },
      }),
    ]);
    if (overdue) attention.push({ key: 'tasks', label: 'Overdue tasks', detail: 'Follow-ups past due', count: overdue, href: '/admin/crm/tasks', tone: 'critical' });
    return { overdue, dueToday, mine };
  })() : null;

  // The sections above are independent, so their queries run concurrently.
  const [finance, crm, recruitment, workforce, tasks] = await Promise.all([financeP, crmP, recruitmentP, workforceP, tasksP]);

  if (user.role === 'SUPER_ADMIN') {
    const pending = await prisma.candidateProfileChange.count({ where: { status: 'PENDING' } }).catch(() => 0);
    if (pending) attention.push({ key: 'profile-changes', label: 'Profile changes to review', detail: 'Candidate edits', count: pending, href: '/admin/profile-changes', tone: 'info' });
  }

  // ── Activity feed ──────────────────────────────────────────────────────────
  const [candAct, cliAct, invAct, empAct] = await Promise.all([
    cCand ? prisma.candidate.findMany({ orderBy: { createdAt: 'desc' }, take: 6, select: { id: true, firstName: true, lastName: true, createdAt: true, status: true } }) : [],
    cCli ? prisma.client.findMany({ orderBy: { createdAt: 'desc' }, take: 4, select: { id: true, companyName: true, createdAt: true } }) : [],
    seeRevenue ? prisma.invoicePayment.findMany({ orderBy: { date: 'desc' }, take: 5, select: { id: true, amount: true, date: true, invoice: { select: { id: true, invoiceNo: true, client: { select: { companyName: true } } } } } }).catch(() => []) : [],
    cEmp ? prisma.employeeLog.findMany({ orderBy: { createdAt: 'desc' }, take: 6, select: { id: true, title: true, category: true, createdAt: true, actorName: true, employee: { select: { id: true, firstName: true, lastName: true } } } }).catch(() => []) : [],
  ]);
  const activity = [
    ...candAct.map(c => ({ id: 'c' + c.id, kind: 'candidate', title: `${c.firstName} ${c.lastName}`, detail: 'New candidate registered', at: c.createdAt, href: `/admin/candidates/${c.id}` })),
    ...cliAct.map(c => ({ id: 'k' + c.id, kind: 'client', title: c.companyName, detail: 'Client added', at: c.createdAt, href: `/admin/crm/clients/${c.id}` })),
    ...(invAct as any[]).map(p => ({ id: 'p' + p.id, kind: 'payment', title: `Payment received · ${p.invoice?.invoiceNo ?? ''}`, detail: p.invoice?.client?.companyName ?? '', amount: p.amount, at: p.date, href: p.invoice ? `/admin/crm/invoices/${p.invoice.id}` : '/admin/crm/invoices' })),
    ...(empAct as any[]).map(l => ({ id: 'e' + l.id, kind: 'employee', title: l.title, detail: `${l.employee?.firstName ?? ''} ${l.employee?.lastName ?? ''}`.trim() + (l.actorName ? ` · by ${l.actorName}` : ''), at: l.createdAt, href: l.employee ? `/admin/employees/${l.employee.id}` : '/admin/employees' })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 12);

  const toneRank = { critical: 0, warning: 1, info: 2 } as const;
  attention.sort((a, b) => toneRank[a.tone] - toneRank[b.tone] || b.count - a.count);

  return json({ generatedAt: now, finance, crm, recruitment, workforce, tasks, attention, activity });
});
