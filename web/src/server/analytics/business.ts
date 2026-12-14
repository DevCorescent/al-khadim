/**
 * "Business analytics": summaries of existing ERP data for the same date range
 * as the website report — enquiries, applications, candidate registrations.
 */
import { prisma } from '@/lib/prisma';
import { addDays, dubaiDay, dubaiDayStart } from './time';
import { normalizeRange } from './report';

const safe = async <T,>(p: Promise<T>, fallback: T): Promise<T> => { try { return await p; } catch { return fallback; } };

function bucket(dates: Date[], from: string, to: string) {
  const m = new Map<string, number>();
  for (let d = from; d <= to; d = addDays(d, 1)) m.set(d, 0);
  for (const d of dates) {
    const k = dubaiDay(d);
    if (m.has(k)) m.set(k, (m.get(k) || 0) + 1);
  }
  return m;
}

export async function businessReport(fromQ?: string, toQ?: string) {
  const { from, to, prevFrom, prevTo } = normalizeRange(fromQ, toQ);
  const gte = dubaiDayStart(from), lt = dubaiDayStart(addDays(to, 1));
  const pGte = dubaiDayStart(prevFrom), pLt = dubaiDayStart(addDays(prevTo, 1));
  const inRange = { gte, lt };

  const [enquiries, prevEnquiries, applications, prevApplications, registrations, prevRegistrations, accounts, candidates, openJobs] = await Promise.all([
    safe(prisma.clientEnquiry.findMany({ where: { createdAt: inRange }, select: { createdAt: true, service: true, status: true, clientId: true } }), [] as any[]),
    safe(prisma.clientEnquiry.count({ where: { createdAt: { gte: pGte, lt: pLt } } }), 0),
    safe(prisma.candidateJob.findMany({ where: { appliedAt: inRange }, select: { appliedAt: true, jobId: true, status: true } }), [] as any[]),
    safe(prisma.candidateJob.count({ where: { appliedAt: { gte: pGte, lt: pLt } } }), 0),
    safe(prisma.candidateRegistration.findMany({ where: { createdAt: inRange }, select: { createdAt: true, status: true } }), [] as any[]),
    safe(prisma.candidateRegistration.count({ where: { createdAt: { gte: pGte, lt: pLt } } }), 0),
    safe(prisma.candidateAccount.findMany({ where: { createdAt: inRange }, select: { createdAt: true } }), [] as any[]),
    safe(prisma.candidate.groupBy({ by: ['source'], where: { createdAt: inRange }, _count: { _all: true } }), [] as any[]),
    safe(prisma.job.count({ where: { status: 'OPEN', isPublished: true } }), 0),
  ]);

  const enqByDay = bucket(enquiries.map((e: any) => e.createdAt), from, to);
  const appByDay = bucket(applications.map((a: any) => a.appliedAt), from, to);
  const regByDay = bucket(registrations.map((r: any) => r.createdAt), from, to);
  const accByDay = bucket(accounts.map((a: any) => a.createdAt), from, to);
  const series = [...enqByDay.keys()].map(day => ({
    day,
    enquiries: enqByDay.get(day) || 0,
    applications: appByDay.get(day) || 0,
    registrations: (regByDay.get(day) || 0) + (accByDay.get(day) || 0),
  }));

  const count = <T,>(items: T[], key: (x: T) => string) => {
    const m = new Map<string, number>();
    for (const it of items) { const k = key(it) || '(not set)'; m.set(k, (m.get(k) || 0) + 1); }
    return [...m.entries()].map(([key, value]) => ({ key, value })).sort((a, b) => b.value - a.value);
  };

  const perJob = count(applications, (a: any) => a.jobId).slice(0, 10);
  const jobs = perJob.length
    ? await safe(prisma.job.findMany({ where: { id: { in: perJob.map(j => j.key) } }, select: { id: true, title: true, status: true, client: { select: { companyName: true } } } }), [] as any[])
    : [];
  const jobById = new Map(jobs.map((j: any) => [j.id, j]));

  return {
    range: { from, to },
    kpis: {
      enquiries: enquiries.length, prevEnquiries,
      applications: applications.length, prevApplications,
      registrations: registrations.length + accounts.length, prevRegistrations,
      convertedEnquiries: enquiries.filter((e: any) => e.clientId || e.status === 'CONVERTED').length,
      openJobs,
    },
    series,
    enquiriesByService: count(enquiries, (e: any) => (e.service || '').trim()).slice(0, 10),
    enquiriesByStatus: count(enquiries, (e: any) => e.status),
    applicationsByJob: perJob.map(j => {
      const job: any = jobById.get(j.key);
      return { key: j.key, label: job ? `${job.title}${job.client?.companyName ? ` · ${job.client.companyName}` : ''}` : 'Deleted job', value: j.value, status: job?.status || null };
    }),
    applicationsByStatus: count(applications, (a: any) => a.status),
    registrationsBySource: [
      { key: 'Website CV registration', value: registrations.length },
      { key: 'Candidate portal sign-up', value: accounts.length },
    ],
    candidatesBySource: candidates.map((c: any) => ({ key: c.source || '(not set)', value: c._count._all })).sort((a: any, b: any) => b.value - a.value).slice(0, 10),
  };
}
