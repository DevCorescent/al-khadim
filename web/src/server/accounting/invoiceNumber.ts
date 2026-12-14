/**
 * Invoice / proforma / quotation numbering (moved from invoices.controller so
 * recurring invoices share it).
 */
import { prisma } from '@/lib/prisma';
import { formatInvoiceNumber, invoiceNumberRegex } from '@/lib/invoiceDesign';

export const DOC_PREFIX: Record<string, string> = { INVOICE: 'INV', PROFORMA_INVOICE: 'PI', QUOTATION: 'QT' };

/**
 * Next free number for a doc type ("latest + 1"). `attempt` skips ahead when a
 * concurrent request grabbed the same number (see withUniqueRetry).
 */
export async function nextNumber(docType: string, attempt = 0, design?: any) {
  const prefix = DOC_PREFIX[docType] || 'INV';
  // A template's own pattern, e.g. "{SEQ:4}/{MM}/{FY}" → 0019/09/26-27.
  const pattern = typeof design?.numberFormat === 'string' && design.numberFormat.trim();
  if (pattern) {
    const now = new Date();
    const rows = await prisma.$queryRaw<{ seq: number | null }[]>`
      SELECT MAX((regexp_match("invoiceNo", ${invoiceNumberRegex(pattern, now, prefix)}))[1]::bigint)::int AS seq
      FROM invoices WHERE "invoiceNo" ~ ${invoiceNumberRegex(pattern, now, prefix)}`;
    const last = Number(rows[0]?.seq) || 0;
    const start = Math.max(1, Number(design.numberStart) || 1);
    return formatInvoiceNumber(pattern, Math.max(last + 1, start) + attempt, now, prefix);
  }
  const yr     = new Date().getFullYear();
  const last   = await prisma.invoice.findFirst({
    where: { invoiceNo: { startsWith: `${prefix}-${yr}-` } },
    orderBy: { createdAt: 'desc' },
  });
  const seq = (last ? parseInt(last.invoiceNo.split('-').pop() || '0') || 0 : 0) + 1 + attempt;
  return `${prefix}-${yr}-${String(seq).padStart(4, '0')}`;
}

/** Retries `fn` when it hits a unique-constraint violation (two requests generated the same number). */
export async function withUniqueRetry<T>(fn: (attempt: number) => Promise<T>, attempts = 5): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (err: any) {
      if (err?.code !== 'P2002' || attempt >= attempts - 1) throw err;
    }
  }
}
