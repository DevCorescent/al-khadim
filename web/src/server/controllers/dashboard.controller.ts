// Ported from api/src/routes/dashboard.js
import { prisma } from '@/lib/prisma';
import { hasPermission, requirePermission } from '../permissions';
import { handler, json } from '../http';

export const stats = handler(async (req) => {
  const user = await requirePermission(req, 'dashboard', 'view');
  // Revenue figures are finance data: only for roles that can see invoices or finance
  // (same rule as the reports overview).
  const canSeeRevenue = await hasPermission(user, 'invoices', 'view') || await hasPermission(user, 'finance', 'view');
  const now       = new Date();
  const yearStart = new Date(now.getFullYear(), 0, 1);
  const monthStart= new Date(now.getFullYear(), now.getMonth(), 1);
  const nextYearStart = new Date(now.getFullYear() + 1, 0, 1);

  const [
    totalCandidates,
    totalClients,
    totalJobs,
    totalEmployees,
    openJobs,
    activeEmployees,
    pendingFollowUps,
    newCandidatesThisMonth,
    pendingLeaves,
    expiringDocs,
    recentCandidates,
    recentClients,
    candidatesByStatus,
    jobsByStatus,
    // Revenue
    invoicesThisYear,
    draftInvoices,
    overdueInvoices,
  ] = await Promise.all([
    prisma.candidate.count(),
    prisma.client.count(),
    prisma.job.count(),
    prisma.employee.count(),
    prisma.job.count({ where: { status: 'OPEN' } }),
    prisma.employee.count({ where: { status: 'ACTIVE' } }),
    prisma.followUp.count({ where: { isCompleted: false } }),
    prisma.candidate.count({ where: { createdAt: { gte: monthStart } } }),
    prisma.leave.count({ where: { status: 'PENDING' } }),
    prisma.document.count({
      where: { expiryDate: { lte: new Date(Date.now() + 30*24*60*60*1000), gte: now } },
    }),
    prisma.candidate.findMany({
      orderBy: { createdAt: 'desc' }, take: 5,
      select: { id: true, firstName: true, lastName: true, status: true, createdAt: true },
    }),
    prisma.client.findMany({
      orderBy: { createdAt: 'desc' }, take: 5,
      select: { id: true, companyName: true, contactPerson: true, createdAt: true },
    }),
    (prisma.candidate.groupBy as any)({ by: ['status'], _count: { status: true } }),
    (prisma.job.groupBy as any)({ by: ['status'], _count: { status: true } }),
    // All invoices this year for revenue calc
    canSeeRevenue ? prisma.invoice.findMany({
      where: { docType: 'INVOICE', status: { notIn: ['DRAFT', 'CANCELLED'] }, issueDate: { gte: yearStart, lt: nextYearStart } },
      select: { totalAmount: true, amountPaid: true, amountCredited: true, status: true, issueDate: true },
    }) : Promise.resolve([] as { totalAmount: number; amountPaid: number; amountCredited: number; status: string; issueDate: Date }[]),
    canSeeRevenue ? prisma.invoice.count({ where: { docType: 'INVOICE', status: 'DRAFT' } }) : Promise.resolve(0),
    canSeeRevenue ? prisma.invoice.count({ where: { docType: 'INVOICE', status: 'OVERDUE' } }) : Promise.resolve(0),
  ]);

  // Revenue aggregates
  const totalRevenue   = invoicesThisYear.reduce((s, i) => s + i.totalAmount, 0);
  // Payment-aware: part payments count as paid, the remainder (after credit notes) as pending.
  const paidRevenue    = invoicesThisYear.reduce((s, i) => s + (i.amountPaid || 0), 0);
  const pendingRevenue = invoicesThisYear.reduce((s, i) => s + Math.max(0, i.totalAmount - (i.amountPaid || 0) - (i.amountCredited || 0)), 0);

  // Monthly revenue for chart (Jan–Dec)
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const monthlyRevenue = months.map((m, idx) => {
    const docs = invoicesThisYear.filter(i => new Date(i.issueDate).getMonth() === idx);
    return {
      month: m,
      invoiced: docs.reduce((s, i) => s + i.totalAmount, 0),
      paid:     docs.reduce((s, i) => s + (i.amountPaid || 0), 0),
    };
  });

  return json({
    kpis: {
      totalCandidates, totalClients, totalJobs, totalEmployees,
      openJobs, activeEmployees, pendingFollowUps, newCandidatesThisMonth,
      pendingLeaves, expiringDocs,
      totalRevenue, paidRevenue, pendingRevenue, overdueInvoices, draftInvoices,
    },
    recentActivity: { recentCandidates, recentClients },
    charts: { candidatesByStatus, jobsByStatus, monthlyRevenue },
  });
});
