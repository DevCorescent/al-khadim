// Global search across every record type the signed-in staff user may view.
//
// Security: each entity is queried only when the user holds that module's `view`
// permission (custom roles included); nothing is returned for the rest, so search can't
// reveal what a role isn't allowed to open.
//
// Matching: the query is split into tokens; a record matches when EVERY token appears in at
// least one of its searchable fields (AND of ORs), which keeps multi-word queries precise
// ("ahmed dubai" → Ahmed who is in Dubai, not every Ahmed and everyone in Dubai). Results are
// then ranked in JS: exact > starts-with > word-start > contains, weighted by field importance.
import { prisma } from '@/lib/prisma';
import { hasPermission } from '../permissions';
import { requireStaff } from '../auth';
import { handler, json, query } from '../http';

type Hit = {
  id: string; type: string; title: string; subtitle?: string; meta?: string; badge?: string;
  href: string; score: number; at?: string;
};

type FieldSpec = [field: string, weight: number];

const MAX_Q = 80;
const norm = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
const digits = (s: string) => s.replace(/\D/g, '');

function tokensOf(q: string): string[] {
  return Array.from(new Set(norm(q).split(/[\s,]+/).map(t => t.trim()).filter(Boolean))).slice(0, 6);
}

/** Prisma where: every token must hit at least one field. */
function whereAll(tokens: string[], fields: string[], extra: any = {}): any {
  return {
    ...extra,
    AND: tokens.map(t => ({ OR: fields.map(f => nested(f, { contains: t, mode: 'insensitive' })) })),
  };
}
/** "client.companyName" → { client: { companyName: cond } } */
function nested(path: string, cond: any): any {
  const parts = path.split('.');
  return parts.reduceRight((acc: any, key) => ({ [key]: acc }), cond);
}

function scoreRecord(q: string, tokens: string[], values: [string, number][]): number {
  const full = norm(q).trim();
  let score = 0;
  for (const [raw, w] of values) {
    const v = norm(raw);
    if (!v) continue;
    if (v === full) score += 100 * w;
    else if (v.startsWith(full)) score += 60 * w;
    else if (v.includes(full)) score += 35 * w;
    for (const t of tokens) {
      if (v === t) score += 20 * w;
      else if (v.startsWith(t)) score += 12 * w;
      else if (new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(v)) score += 8 * w;
      else if (v.includes(t)) score += 4 * w;
    }
  }
  return score;
}

const fmtDate = (d?: Date | null) => d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const humanise = (s?: string | null) => s ? s.toLowerCase().replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()) : '';

export const search = handler(async (req) => {
  // Any signed-in staff user may search; what they get back is filtered per module below.
  const user = await requireStaff(req);
  const params = query(req);
  const q = String(params.q ?? '').slice(0, MAX_Q).trim();
  const only = typeof params.type === 'string' && params.type ? params.type : null;
  const per = only ? 20 : 5;
  if (q.length < 2) return json({ q, groups: [], total: 0 });

  const tokens = tokensOf(q);
  const qDigits = digits(q);
  const can = async (m: string) => hasPermission(user, m, 'view');
  const [cCand, cJobs, cCli, cEnq, cInv, cFin, cEmp, cDocs, cInt, cEmails, cPages, cUsers, cPay] = await Promise.all([
    can('candidates'), can('jobs'), can('clients'), can('enquiries'), can('invoices'), can('finance'), can('employees'),
    can('documents'), can('interviews'), can('emails'), can('pages'), can('users'), can('payroll'),
  ]);

  type Source = { type: string; label: string; allowed: boolean; run: () => Promise<Hit[]> };
  const want = (t: string) => !only || only === t;
  const take = per * 3; // over-fetch, then rank and trim

  // Phone / ID searches: also match the digits-only form against phone fields.
  const phoneOr = (fields: string[]) => qDigits.length >= 5 ? fields.map(f => ({ [f]: { contains: qDigits } })) : [];

  const sources: Source[] = [
    {
      type: 'candidates', label: 'Candidates', allowed: cCand,
      run: async () => {
        const F: FieldSpec[] = [['firstName', 3], ['lastName', 3], ['email', 2], ['phone', 2], ['cvId', 3], ['passportNo', 3], ['nationality', 1], ['currentLocation', 1], ['headline', 1]];
        const rows = await prisma.candidate.findMany({
          where: { OR: [whereAll(tokens, F.map(f => f[0])), ...phoneOr(['phone'])] }, take,
          select: { id: true, firstName: true, lastName: true, email: true, phone: true, cvId: true, passportNo: true, nationality: true, currentLocation: true, headline: true, status: true, skills: true, createdAt: true },
        });
        return rows.map(r => ({
          id: r.id, type: 'candidates', title: `${r.firstName} ${r.lastName}`,
          subtitle: [r.headline, r.nationality, r.currentLocation].filter(Boolean).join(' · ') || r.email,
          meta: [r.cvId, r.email].filter(Boolean).join(' · '), badge: humanise(r.status),
          href: `/admin/candidates/${r.id}`, at: r.createdAt.toISOString(),
          score: scoreRecord(q, tokens, [[`${r.firstName} ${r.lastName}`, 3], [r.email, 2], [r.phone, 2], [r.cvId ?? '', 3], [r.passportNo ?? '', 3], [r.nationality ?? '', 1], [r.currentLocation ?? '', 1], [r.headline ?? '', 1], [r.skills.join(' '), 1]]),
        }));
      },
    },
    {
      type: 'jobs', label: 'Job orders', allowed: cJobs,
      run: async () => {
        const rows = await prisma.job.findMany({
          where: whereAll(tokens, ['title', 'location', 'client.companyName', 'jobType']), take,
          select: { id: true, title: true, location: true, status: true, positionsCount: true, filledCount: true, client: { select: { companyName: true } }, createdAt: true },
        });
        return rows.map(r => ({
          id: r.id, type: 'jobs', title: r.title, subtitle: [r.client?.companyName, r.location].filter(Boolean).join(' · '),
          meta: `${r.filledCount}/${r.positionsCount} filled`, badge: humanise(r.status), href: `/admin/jobs/${r.id}`, at: r.createdAt.toISOString(),
          score: scoreRecord(q, tokens, [[r.title, 3], [r.client?.companyName ?? '', 2], [r.location ?? '', 1]]),
        }));
      },
    },
    {
      type: 'clients', label: 'Clients', allowed: cCli,
      run: async () => {
        const rows = await prisma.client.findMany({
          where: { OR: [whereAll(tokens, ['companyName', 'contactPerson', 'email', 'phone', 'city', 'trn', 'industry', 'website']), ...phoneOr(['phone'])] }, take,
          select: { id: true, companyName: true, contactPerson: true, email: true, phone: true, city: true, trn: true, status: true, lifecycleStage: true, createdAt: true },
        });
        return rows.map(r => ({
          id: r.id, type: 'clients', title: r.companyName, subtitle: [r.contactPerson, r.city].filter(Boolean).join(' · '),
          meta: [r.email, r.trn ? `TRN ${r.trn}` : ''].filter(Boolean).join(' · '), badge: humanise(r.lifecycleStage || r.status),
          href: `/admin/crm/clients/${r.id}`, at: r.createdAt.toISOString(),
          score: scoreRecord(q, tokens, [[r.companyName, 4], [r.contactPerson, 2], [r.email, 2], [r.phone, 2], [r.trn ?? '', 3], [r.city ?? '', 1]]),
        }));
      },
    },
    {
      type: 'contacts', label: 'Client contacts', allowed: cCli,
      run: async () => {
        const rows = await prisma.clientContact.findMany({
          where: { OR: [whereAll(tokens, ['name', 'email', 'phone', 'mobile', 'designation', 'client.companyName']), ...phoneOr(['phone', 'mobile'])] }, take,
          select: { id: true, name: true, email: true, phone: true, designation: true, clientId: true, client: { select: { companyName: true } }, createdAt: true },
        });
        return rows.map(r => ({
          id: r.id, type: 'contacts', title: r.name, subtitle: [r.designation, r.client?.companyName].filter(Boolean).join(' · '),
          meta: [r.email, r.phone].filter(Boolean).join(' · '), href: `/admin/crm/clients/${r.clientId}`, at: r.createdAt.toISOString(),
          score: scoreRecord(q, tokens, [[r.name, 3], [r.email ?? '', 2], [r.phone ?? '', 2], [r.client?.companyName ?? '', 1]]),
        }));
      },
    },
    {
      type: 'deals', label: 'Deals', allowed: cCli,
      run: async () => {
        const rows = await prisma.deal.findMany({
          where: whereAll(tokens, ['title', 'client.companyName', 'source']), take,
          select: { id: true, title: true, stage: true, value: true, currency: true, client: { select: { companyName: true } }, updatedAt: true },
        });
        return rows.map(r => ({
          id: r.id, type: 'deals', title: r.title, subtitle: r.client?.companyName ?? '',
          meta: `${r.currency} ${Math.round(r.value).toLocaleString('en-US')}`, badge: humanise(r.stage),
          href: `/admin/crm/deals/${r.id}`, at: r.updatedAt.toISOString(),
          score: scoreRecord(q, tokens, [[r.title, 3], [r.client?.companyName ?? '', 2]]),
        }));
      },
    },
    {
      type: 'tasks', label: 'Tasks', allowed: cCli,
      run: async () => {
        const rows = await prisma.followUp.findMany({
          where: whereAll(tokens, ['subject', 'notes', 'client.companyName']), take, orderBy: { dueDate: 'desc' },
          select: { id: true, subject: true, dueDate: true, status: true, isCompleted: true, client: { select: { companyName: true } } },
        });
        return rows.map(r => ({
          id: r.id, type: 'tasks', title: r.subject, subtitle: r.client?.companyName ?? '', meta: `Due ${fmtDate(r.dueDate)}`,
          badge: r.isCompleted ? 'Done' : humanise(r.status), href: '/admin/crm/tasks', at: r.dueDate.toISOString(),
          score: scoreRecord(q, tokens, [[r.subject, 3], [r.client?.companyName ?? '', 1]]),
        }));
      },
    },
    {
      type: 'enquiries', label: 'Enquiries', allowed: cEnq,
      run: async () => {
        const rows = await prisma.clientEnquiry.findMany({
          where: { OR: [whereAll(tokens, ['companyName', 'contactName', 'email', 'phone', 'service']), ...phoneOr(['phone'])] }, take,
          select: { id: true, companyName: true, contactName: true, email: true, service: true, status: true, createdAt: true },
        });
        return rows.map(r => ({
          id: r.id, type: 'enquiries', title: r.companyName, subtitle: [r.contactName, r.service].filter(Boolean).join(' · '),
          meta: r.email, badge: humanise(r.status), href: '/admin/crm/enquiries', at: r.createdAt.toISOString(),
          score: scoreRecord(q, tokens, [[r.companyName, 3], [r.contactName, 2], [r.email, 2]]),
        }));
      },
    },
    {
      type: 'invoices', label: 'Invoices & quotes', allowed: cInv,
      run: async () => {
        const rows = await prisma.invoice.findMany({
          where: whereAll(tokens, ['invoiceNo', 'billingName', 'client.companyName', 'subject']), take, orderBy: { issueDate: 'desc' },
          select: { id: true, invoiceNo: true, docType: true, status: true, totalAmount: true, currency: true, issueDate: true, client: { select: { companyName: true } } },
        });
        return rows.map(r => ({
          id: r.id, type: 'invoices', title: r.invoiceNo, subtitle: r.client?.companyName ?? '',
          meta: `${r.currency} ${r.totalAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })} · ${fmtDate(r.issueDate)}`,
          badge: r.docType === 'INVOICE' ? humanise(r.status) : humanise(r.docType),
          href: `/admin/crm/invoices/${r.id}`, at: r.issueDate.toISOString(),
          score: scoreRecord(q, tokens, [[r.invoiceNo, 5], [r.client?.companyName ?? '', 2]]),
        }));
      },
    },
    {
      type: 'expenses', label: 'Expenses', allowed: cFin,
      run: async () => {
        const rows = await prisma.expense.findMany({
          where: whereAll(tokens, ['expenseNo', 'vendor', 'description', 'paymentRef']), take, orderBy: { date: 'desc' },
          select: { id: true, expenseNo: true, vendor: true, description: true, totalAmount: true, currency: true, status: true, date: true },
        });
        return rows.map(r => ({
          id: r.id, type: 'expenses', title: r.vendor ? `${r.vendor} · ${r.expenseNo}` : r.expenseNo, subtitle: r.description,
          meta: `${r.currency} ${r.totalAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })} · ${fmtDate(r.date)}`, badge: humanise(r.status),
          href: `/admin/finance/expenses/${r.id}`, at: r.date.toISOString(),
          score: scoreRecord(q, tokens, [[r.expenseNo, 5], [r.vendor ?? '', 3], [r.description, 1]]),
        }));
      },
    },
    {
      type: 'employees', label: 'Employees', allowed: cEmp,
      run: async () => {
        const F = ['firstName', 'lastName', 'employeeId', 'email', 'personalEmail', 'phone', 'passportNo', 'emiratesId', 'visaNo', 'labourCardNo', 'designation', 'department', 'nationality'];
        const rows = await prisma.employee.findMany({
          where: { OR: [whereAll(tokens, F), ...phoneOr(['phone'])] }, take,
          select: { id: true, firstName: true, lastName: true, employeeId: true, email: true, phone: true, passportNo: true, emiratesId: true, designation: true, department: true, status: true, joiningDate: true },
        });
        return rows.map(r => ({
          id: r.id, type: 'employees', title: `${r.firstName} ${r.lastName}`, subtitle: [r.designation, r.department].filter(Boolean).join(' · '),
          meta: [r.employeeId, r.email].filter(Boolean).join(' · '), badge: humanise(r.status),
          href: `/admin/employees/${r.id}`, at: r.joiningDate.toISOString(),
          score: scoreRecord(q, tokens, [[`${r.firstName} ${r.lastName}`, 3], [r.employeeId, 5], [r.email, 2], [r.phone, 2], [r.passportNo ?? '', 4], [r.emiratesId ?? '', 4], [r.designation, 1]]),
        }));
      },
    },
    {
      type: 'documents', label: 'Documents', allowed: cDocs,
      run: async () => {
        const rows = await prisma.document.findMany({
          where: whereAll(tokens, ['title', 'documentNo', 'issuingAuthority', 'employee.firstName', 'employee.lastName', 'candidate.firstName', 'candidate.lastName']),
          take, orderBy: { createdAt: 'desc' },
          select: {
            id: true, title: true, type: true, documentNo: true, expiryDate: true, status: true, createdAt: true,
            employee: { select: { id: true, firstName: true, lastName: true } }, candidate: { select: { id: true, firstName: true, lastName: true } },
          },
        });
        return rows.map(r => {
          const owner = r.employee ? `${r.employee.firstName} ${r.employee.lastName}` : r.candidate ? `${r.candidate.firstName} ${r.candidate.lastName}` : '';
          const expired = r.expiryDate && r.expiryDate < new Date();
          return {
            id: r.id, type: 'documents', title: r.title, subtitle: [humanise(r.type), owner].filter(Boolean).join(' · '),
            meta: [r.documentNo, r.expiryDate ? `${expired ? 'Expired' : 'Expires'} ${fmtDate(r.expiryDate)}` : ''].filter(Boolean).join(' · '),
            badge: expired ? 'Expired' : humanise(r.status),
            href: r.employee ? `/admin/employees/${r.employee.id}` : r.candidate ? `/admin/candidates/${r.candidate.id}` : '/admin/documents',
            at: r.createdAt.toISOString(),
            score: scoreRecord(q, tokens, [[r.title, 3], [r.documentNo ?? '', 5], [owner, 2]]),
          };
        });
      },
    },
    {
      type: 'interviews', label: 'Interviews', allowed: cInt,
      run: async () => {
        const rows = await prisma.interview.findMany({
          where: whereAll(tokens, ['candidate.firstName', 'candidate.lastName', 'job.title', 'job.client.companyName']), take, orderBy: { scheduledAt: 'desc' },
          select: { id: true, scheduledAt: true, status: true, mode: true, candidate: { select: { id: true, firstName: true, lastName: true } }, job: { select: { title: true, client: { select: { companyName: true } } } } },
        });
        return rows.map(r => ({
          id: r.id, type: 'interviews', title: `${r.candidate.firstName} ${r.candidate.lastName} — ${r.job.title}`,
          subtitle: r.job.client?.companyName ?? '', meta: new Date(r.scheduledAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dubai' }),
          badge: humanise(r.status), href: `/admin/candidates/${r.candidate.id}`, at: r.scheduledAt.toISOString(),
          score: scoreRecord(q, tokens, [[`${r.candidate.firstName} ${r.candidate.lastName}`, 3], [r.job.title, 2]]),
        }));
      },
    },
    {
      type: 'payroll', label: 'Payroll', allowed: cPay,
      run: async () => {
        const rows = await prisma.payroll.findMany({
          where: whereAll(tokens, ['employee.firstName', 'employee.lastName', 'employee.employeeId']), take: per, orderBy: [{ year: 'desc' }, { month: 'desc' }],
          select: { id: true, month: true, year: true, netSalary: true, status: true, employee: { select: { firstName: true, lastName: true, employeeId: true } } },
        }).catch(() => [] as any[]);
        return rows.map((r: any) => ({
          id: r.id, type: 'payroll', title: `${r.employee.firstName} ${r.employee.lastName} · ${String(r.month).padStart(2, '0')}/${r.year}`,
          subtitle: r.employee.employeeId, meta: `Net ${Math.round(r.netSalary).toLocaleString('en-US')}`, badge: humanise(r.status),
          href: '/admin/payroll', score: scoreRecord(q, tokens, [[`${r.employee.firstName} ${r.employee.lastName}`, 2], [r.employee.employeeId, 3]]) - 5,
        }));
      },
    },
    {
      type: 'campaigns', label: 'Email campaigns', allowed: cEmails,
      run: async () => {
        const rows = await prisma.emailCampaign.findMany({
          where: whereAll(tokens, ['name', 'subject']), take, orderBy: { createdAt: 'desc' },
          select: { id: true, name: true, subject: true, status: true, sentCount: true, createdAt: true },
        });
        return rows.map(r => ({
          id: r.id, type: 'campaigns', title: r.name, subtitle: r.subject, meta: `${r.sentCount} sent`, badge: humanise(r.status),
          href: `/admin/emails/campaigns/${r.id}`, at: r.createdAt.toISOString(),
          score: scoreRecord(q, tokens, [[r.name, 3], [r.subject, 2]]),
        }));
      },
    },
    {
      type: 'pages', label: 'Website pages', allowed: cPages,
      run: async () => {
        const rows = await prisma.page.findMany({
          where: whereAll(tokens, ['title', 'slug']), take,
          select: { id: true, title: true, slug: true, status: true, updatedAt: true },
        });
        return rows.map(r => ({
          id: r.id, type: 'pages', title: r.title, subtitle: `/${r.slug}`, badge: humanise(r.status),
          href: `/admin/pages/${r.id}/edit`, at: r.updatedAt.toISOString(),
          score: scoreRecord(q, tokens, [[r.title, 3], [r.slug, 2]]),
        }));
      },
    },
    {
      type: 'users', label: 'Staff users', allowed: cUsers,
      run: async () => {
        const rows = await prisma.user.findMany({
          where: whereAll(tokens, ['name', 'email', 'department']), take,
          select: { id: true, name: true, email: true, role: true, customRole: true, isActive: true },
        });
        return rows.map(r => ({
          id: r.id, type: 'users', title: r.name, subtitle: r.email, badge: r.isActive ? humanise(r.customRole || r.role) : 'Inactive',
          href: '/admin/users', score: scoreRecord(q, tokens, [[r.name, 3], [r.email, 2]]),
        }));
      },
    },
  ];

  const enabled = sources.filter(s => s.allowed && want(s.type));
  const results = await Promise.all(enabled.map(async s => {
    try {
      const hits = (await s.run()).filter(h => h.score > 0).sort((a, b) => b.score - a.score);
      return { type: s.type, label: s.label, total: hits.length, items: hits.slice(0, per) };
    } catch (err: any) {
      console.error(`[search] ${s.type} failed:`, err?.message);
      return { type: s.type, label: s.label, total: 0, items: [] as Hit[] };
    }
  }));

  // Groups ordered by their best hit, so the most relevant type comes first.
  const groups = results.filter(g => g.items.length)
    .sort((a, b) => (b.items[0]?.score ?? 0) - (a.items[0]?.score ?? 0));
  return json({
    q, groups,
    total: groups.reduce((s, g) => s + g.items.length, 0),
    // Types this user may search — drives the filter chips in the UI.
    scopes: sources.filter(s => s.allowed).map(s => ({ type: s.type, label: s.label })),
  });
});
