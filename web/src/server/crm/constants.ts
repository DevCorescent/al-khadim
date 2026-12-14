/** Shared CRM vocabularies (kept as plain strings in the schema). */

export const LIFECYCLE_STAGES = ['LEAD', 'PROSPECT', 'CUSTOMER', 'INACTIVE', 'CHURNED'] as const;
export const RATINGS = ['HOT', 'WARM', 'COLD'] as const;
export const FEE_TYPES = ['PERCENT_SALARY', 'FIXED', 'MONTHLY_RATE', 'PER_HEAD'] as const;

export const TASK_TYPES = ['CALL', 'EMAIL', 'MEETING', 'WHATSAPP', 'TASK', 'OTHER'] as const;
export const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export const TASK_STATUSES = ['OPEN', 'IN_PROGRESS', 'DONE', 'CANCELLED'] as const;
export const OPEN_TASK_STATUSES = ['OPEN', 'IN_PROGRESS'];

/** Task types whose completion counts as having contacted the client. */
export const CONTACT_TASK_TYPES = ['CALL', 'MEETING', 'EMAIL', 'WHATSAPP'];

/** Default probability (%) per deal stage. */
export const STAGE_PROBABILITY: Record<string, number> = {
  LEAD: 10, QUALIFIED: 25, PROPOSAL: 50, NEGOTIATION: 75, WON: 100, LOST: 0,
};
export const DEAL_STAGES = Object.keys(STAGE_PROBABILITY);
export const OPEN_DEAL_STAGES = ['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION'];

/** A deal with no activity for this many days is "stale". */
export const STALE_DAYS = 14;

export const WEB_URL = () =>
  (process.env.WEB_URL || process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/+$/, '');

/** Issued invoices (that count towards billed revenue and receivables). */
export const ISSUED_INVOICE_WHERE = { docType: 'INVOICE', status: { notIn: ['DRAFT', 'CANCELLED'] } };

export function invoiceBalance(i: { totalAmount: number; amountPaid?: number | null; amountCredited?: number | null }) {
  return Math.max(0, (i.totalAmount || 0) - (i.amountPaid || 0) - (i.amountCredited || 0));
}

/**
 * Next business day in the UAE (weekend Sat–Sun), at 10:00 Gulf time (06:00 UTC).
 */
export function nextBusinessDay(from = new Date()): Date {
  const d = new Date(from);
  d.setUTCDate(d.getUTCDate() + 1);
  while (d.getUTCDay() === 6 || d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCHours(6, 0, 0, 0);
  return d;
}
