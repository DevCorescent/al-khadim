/**
 * Loads the record an automation event is about and turns it into merge
 * variables, so templates work even when the emitting module passed only an id.
 * Values passed by the caller always win over the ones loaded here.
 */
import { prisma } from '@/lib/prisma';
import { escapeHtml } from '../validate';
import { publicBase } from './links';
import type { AutomationSubject } from './events';

const TZ = 'Asia/Dubai';

export function fmtDate(d?: Date | string | null): string {
  if (!d) return '';
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ });
}

export function fmtLongDate(d?: Date | string | null): string {
  if (!d) return '';
  return new Date(d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ });
}

export function fmtTime(d?: Date | string | null): string {
  if (!d) return '';
  return new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
}

export function fmtMoney(amount?: number | null, currency = 'AED'): string {
  const n = Number(amount) || 0;
  return `${currency} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const firstWord = (v?: string | null) => String(v || '').trim().split(/\s+/)[0] || '';
const humanize = (v?: string | null) => String(v || '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

export interface Enriched {
  email?: string | null;
  name?: string | null;
  vars: Record<string, any>;
}

export function invoiceVars(inv: any) {
  const balance = Math.max(0, (inv.totalAmount || 0) - (inv.amountPaid || 0) - (inv.amountCredited || 0));
  return {
    invoiceNo: inv.invoiceNo,
    docType: inv.docType,
    companyName: inv.client?.companyName || inv.billingName || '',
    billingName: inv.billingName || inv.client?.companyName || '',
    currency: inv.currency,
    total: fmtMoney(inv.totalAmount, inv.currency),
    totalAmount: inv.totalAmount,
    amountPaid: fmtMoney(inv.amountPaid, inv.currency),
    balance: fmtMoney(balance, inv.currency),
    balanceAmount: balance,
    issueDate: fmtDate(inv.issueDate),
    dueDate: fmtDate(inv.dueDate),
    adminUrl: `${publicBase()}/admin/crm/invoices/${inv.id}`,
  };
}

export function interviewVars(iv: any) {
  const online = iv.mode === 'ONLINE';
  const when = `${fmtLongDate(iv.scheduledAt)} at ${fmtTime(iv.scheduledAt)} (UAE time)`;
  const where = online
    ? (iv.meetLink ? `Online — <a href="${escapeHtml(iv.meetLink)}">join the meeting</a>` : 'Online (the link will be shared with you)')
    : escapeHtml(iv.location || 'Our office — details to follow');
  return {
    jobTitle: iv.job?.title || '',
    companyName: iv.job?.client?.companyName || '',
    interviewDate: fmtLongDate(iv.scheduledAt),
    interviewTime: fmtTime(iv.scheduledAt),
    interviewMode: online ? 'Online' : 'In person',
    interviewType: iv.type,
    meetLink: iv.meetLink || '',
    location: iv.location || '',
    interviewDetailsHtml: `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;margin:6px 0 16px">
<tr><td style="padding:8px 12px;background:#F2F4F5;font-weight:700;width:110px">Position</td><td style="padding:8px 12px;background:#F2F4F5">${escapeHtml(iv.job?.title || '')}</td></tr>
<tr><td style="padding:8px 12px;font-weight:700">When</td><td style="padding:8px 12px">${escapeHtml(when)}</td></tr>
<tr><td style="padding:8px 12px;background:#F2F4F5;font-weight:700">Where</td><td style="padding:8px 12px;background:#F2F4F5">${where}</td></tr>
</table>`,
  };
}

export async function enrichSubject(subject: AutomationSubject): Promise<Enriched> {
  const base = publicBase();
  try {
    switch (subject.type) {
      case 'CANDIDATE': {
        const c = await prisma.candidate.findUnique({ where: { id: subject.id } });
        if (!c) {
          // Public registrations are not candidates yet.
          const reg = await prisma.candidateRegistration.findUnique({ where: { id: subject.id } }).catch(() => null);
          if (!reg) return { vars: {} };
          return {
            email: reg.email, name: `${reg.firstName} ${reg.lastName}`.trim(),
            vars: { firstName: reg.firstName, lastName: reg.lastName, phone: reg.phone, adminUrl: `${base}/admin/candidates/registrations` },
          };
        }
        return {
          email: c.email, name: `${c.firstName} ${c.lastName}`.trim(),
          vars: {
            firstName: c.firstName, lastName: c.lastName, phone: c.phone, cvId: c.cvId || '',
            status: c.status, statusLabel: humanize(c.status), adminUrl: `${base}/admin/candidates/${c.id}`,
          },
        };
      }
      case 'CLIENT': {
        const c = await prisma.client.findUnique({ where: { id: subject.id } });
        if (!c) return { vars: {} };
        return {
          email: c.email, name: c.contactPerson || c.companyName,
          vars: {
            firstName: firstWord(c.contactPerson), companyName: c.companyName, contactPerson: c.contactPerson,
            phone: c.phone, city: c.city || '', status: c.status,
            portalUrl: `${base}/company/login`, adminUrl: `${base}/admin/crm/clients/${c.id}`,
          },
        };
      }
      case 'CLIENT_USER': {
        const u = await prisma.clientUser.findUnique({ where: { id: subject.id }, include: { client: { select: { companyName: true } } } });
        if (!u) return { vars: {} };
        return { email: u.email, name: u.name, vars: { firstName: firstWord(u.name), companyName: u.client?.companyName || '', portalUrl: `${base}/company/login` } };
      }
      case 'EMPLOYEE': {
        const e = await prisma.employee.findUnique({
          where: { id: subject.id },
          include: { outsourcings: { where: { isActive: true }, orderBy: { startDate: 'desc' }, take: 1, include: { client: { select: { companyName: true } } } } },
        });
        if (!e) return { vars: {} };
        const a = e.outsourcings[0];
        return {
          email: e.email, name: `${e.firstName} ${e.lastName}`.trim(),
          vars: {
            firstName: e.firstName, lastName: e.lastName, employeeId: e.employeeId, employeeCode: e.employeeId, designation: e.designation,
            department: e.department || '', employeeName: `${e.firstName} ${e.lastName}`.trim(),
            clientName: a ? (a.client?.companyName || a.clientName) : '', siteLocation: a?.siteLocation || '',
            employmentType: humanize(e.employmentType), joiningDate: fmtDate(e.joiningDate),
            contractEnd: fmtDate(e.contractEnd), probationEnd: fmtDate(e.probationEnd),
            adminUrl: `${base}/admin/employees/${e.id}`,
          },
        };
      }
      case 'USER': {
        const u = await prisma.user.findUnique({ where: { id: subject.id } });
        if (!u) return { vars: {} };
        return { email: u.email, name: u.name, vars: { firstName: firstWord(u.name), role: u.customRole || u.role } };
      }
      case 'INVOICE': {
        const inv = await prisma.invoice.findUnique({ where: { id: subject.id }, include: { client: true } });
        if (!inv) return { vars: {} };
        let email = inv.billingEmail || null;
        if (!email) {
          const contact = await prisma.clientContact.findFirst({
            where: { clientId: inv.clientId, email: { not: null }, OR: [{ isBilling: true }, { isPrimary: true }] },
            orderBy: { isBilling: 'desc' },
          }).catch(() => null);
          email = contact?.email || inv.client?.email || null;
        }
        const name = inv.billingName || inv.client?.contactPerson || inv.client?.companyName;
        return { email, name, vars: { firstName: firstWord(inv.client?.contactPerson) || name, ...invoiceVars(inv) } };
      }
      case 'DEAL': {
        const d = await prisma.deal.findUnique({ where: { id: subject.id }, include: { client: true, owner: true } });
        if (!d) return { vars: {} };
        return {
          email: d.owner?.email || null, name: d.owner?.name || null,
          vars: {
            firstName: firstWord(d.owner?.name), dealTitle: d.title, stage: d.stage, value: fmtMoney(d.value, d.currency),
            companyName: d.client?.companyName || '', ownerName: d.owner?.name || '', lossReason: d.lossReason || '',
            adminUrl: `${base}/admin/crm/deals`,
          },
        };
      }
      case 'ENQUIRY': {
        const q = await prisma.clientEnquiry.findUnique({ where: { id: subject.id } });
        if (!q) return { vars: {} };
        return {
          email: q.email, name: q.contactName,
          vars: {
            firstName: firstWord(q.contactName), companyName: q.companyName, contactName: q.contactName,
            designation: q.designation || '', phone: q.phone, service: q.service || '', message: q.message || '',
            adminUrl: `${base}/admin/crm/enquiries`,
          },
        };
      }
      case 'INTERVIEW': {
        const iv = await prisma.interview.findUnique({ where: { id: subject.id }, include: { candidate: true, job: { include: { client: true } } } });
        if (!iv) return { vars: {} };
        return {
          email: iv.candidate?.email, name: `${iv.candidate?.firstName || ''} ${iv.candidate?.lastName || ''}`.trim(),
          vars: { firstName: iv.candidate?.firstName || '', ...interviewVars(iv), adminUrl: `${base}/admin/interviews` },
        };
      }
      case 'TASK': {
        const t = await prisma.followUp.findUnique({ where: { id: subject.id }, include: { user: true, client: true } });
        if (!t) return { vars: {} };
        return {
          email: t.user?.email || null, name: t.user?.name || null,
          vars: {
            firstName: firstWord(t.user?.name), taskTitle: t.subject, dueDate: fmtDate(t.dueDate), priority: t.priority,
            companyName: t.client?.companyName || '', assigneeName: t.user?.name || '', adminUrl: `${base}/admin/crm/follow-ups`,
          },
        };
      }
    }
  } catch (e: any) {
    console.error('[automation] enrich failed', subject.type, subject.id, e?.message);
  }
  return { vars: {} };
}
