/**
 * The posting engine. Every business document (invoice, payment, expense …) owns at
 * most one POSTED JournalEntry identified by (sourceType, sourceId). `syncSourceEntry`
 * keeps it in step with the document: when the computed lines change, the old entry is
 * voided and a new one posted, so history is never edited in place.
 */
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { HttpError } from '../http';
import { advisoryLock, dayStr, inTx, round2, type Db } from './db';
import { getAccountingSettings } from './settings';

export type SourceType =
  | 'MANUAL' | 'INVOICE' | 'PAYMENT' | 'CREDIT_NOTE' | 'EXPENSE' | 'EXPENSE_PAYMENT'
  | 'PAYROLL' | 'PAYROLL_PAYMENT' | 'BANK' | 'OPENING' | 'REVERSAL';

export const SOURCE_TYPES: SourceType[] = [
  'MANUAL', 'INVOICE', 'PAYMENT', 'CREDIT_NOTE', 'EXPENSE', 'EXPENSE_PAYMENT',
  'PAYROLL', 'PAYROLL_PAYMENT', 'BANK', 'OPENING', 'REVERSAL',
];

export interface LineInput {
  accountId: string;
  debit?: number;
  credit?: number;
  description?: string | null;
  clientId?: string | null;
  employeeId?: string | null;
  vendor?: string | null;
}

export interface EntryInput {
  date: Date;
  memo?: string | null;
  reference?: string | null;
  lines: LineInput[];
}

interface NormLine {
  accountId: string; debit: number; credit: number;
  description: string | null; clientId: string | null; employeeId: string | null; vendor: string | null;
}

/** Rounds, nets and drops zero lines; throws 400 when debits ≠ credits. */
export function normaliseLines(lines: LineInput[]): NormLine[] {
  const out: NormLine[] = [];
  for (const l of lines) {
    if (!l.accountId) throw new HttpError(400, 'Every journal line needs an account');
    let net = round2((Number(l.debit) || 0) - (Number(l.credit) || 0));
    if (Math.abs(net) < 0.005) continue;
    out.push({
      accountId: l.accountId,
      debit: net > 0 ? net : 0,
      credit: net < 0 ? round2(-net) : 0,
      description: l.description || null,
      clientId: l.clientId || null,
      employeeId: l.employeeId || null,
      vendor: l.vendor || null,
    });
    net = 0;
  }
  const dr = round2(out.reduce((s, l) => s + l.debit, 0));
  const cr = round2(out.reduce((s, l) => s + l.credit, 0));
  if (Math.abs(dr - cr) >= 0.005) {
    throw new HttpError(400, `Journal entry is not balanced: debits ${dr.toFixed(2)} ≠ credits ${cr.toFixed(2)}`);
  }
  return out;
}

const lineKey = (l: NormLine) =>
  [l.accountId, l.debit.toFixed(2), l.credit.toFixed(2), l.clientId || '', l.employeeId || '', l.vendor || '', l.description || ''].join('|');

function signature(date: Date, memo: string | null | undefined, reference: string | null | undefined, lines: NormLine[]) {
  return [dayStr(date), memo || '', reference || '', ...lines.map(lineKey).sort()].join('\n');
}

/** 409 when `date` falls on/before the lock date. */
export async function assertUnlocked(date: Date, db: Db = prisma, what = 'This change') {
  const { lockDate } = await getAccountingSettings(db);
  if (lockDate && dayStr(date) <= lockDate) {
    throw new HttpError(409, `${what} affects ${dayStr(date)}, which is on or before the accounting lock date (${lockDate}). Change the lock date in Accounting settings first.`);
  }
}

/** Next "JV-2026-00001" for the year of `date` (serialised with an advisory lock). */
async function nextEntryNo(tx: Prisma.TransactionClient, date: Date): Promise<string> {
  const year = date.getUTCFullYear();
  await advisoryLock(tx, `journal-entry-no-${year}`);
  const prefix = `JV-${year}-`;
  const last = await tx.journalEntry.findFirst({ where: { entryNo: { startsWith: prefix } }, orderBy: { entryNo: 'desc' }, select: { entryNo: true } });
  const seq = (last ? parseInt(last.entryNo.slice(prefix.length), 10) || 0 : 0) + 1;
  return `${prefix}${String(seq).padStart(5, '0')}`;
}

async function createEntry(
  tx: Prisma.TransactionClient,
  sourceType: SourceType,
  sourceId: string | null,
  entry: { date: Date; memo?: string | null; reference?: string | null },
  lines: NormLine[],
  createdBy?: string | null,
) {
  const entryNo = await nextEntryNo(tx, entry.date);
  return tx.journalEntry.create({
    data: {
      entryNo,
      date: entry.date,
      memo: entry.memo || null,
      reference: entry.reference || null,
      sourceType,
      sourceId,
      status: 'POSTED',
      totalAmount: round2(lines.reduce((s, l) => s + l.debit, 0)),
      createdBy: createdBy || null,
      lines: { create: lines },
    },
    include: { lines: true },
  });
}

export interface SyncOptions {
  db?: Db;
  userId?: string | null;
  /** Skip the lock-date check (ledger rebuild by a super admin). */
  ignoreLock?: boolean;
}

/**
 * Makes the ledger match a source document. `entry` null (or with no non-zero lines)
 * voids the current entry. Returns the POSTED entry (or null).
 */
export async function syncSourceEntry(
  sourceType: SourceType,
  sourceId: string,
  entry: EntryInput | null,
  opts: SyncOptions = {},
) {
  const db = opts.db || prisma;
  const lines = entry ? normaliseLines(entry.lines) : [];
  const want = entry && lines.length ? entry : null;

  return inTx(db, async (tx) => {
    const current = await tx.journalEntry.findMany({
      where: { sourceType, sourceId, status: 'POSTED' },
      include: { lines: true },
      orderBy: { createdAt: 'asc' },
    });

    if (want && current.length === 1) {
      const cur = current[0];
      const curLines: NormLine[] = cur.lines.map((l) => ({
        accountId: l.accountId, debit: round2(l.debit), credit: round2(l.credit),
        description: l.description, clientId: l.clientId, employeeId: l.employeeId, vendor: l.vendor,
      }));
      if (signature(cur.date, cur.memo, cur.reference, curLines) === signature(want.date, want.memo, want.reference, lines)) {
        return cur; // already in sync
      }
    }
    if (!want && !current.length) return null;

    if (!opts.ignoreLock) {
      for (const c of current) await assertUnlocked(c.date, tx, 'This change');
      if (want) await assertUnlocked(want.date, tx, 'This posting');
    }

    if (current.length) {
      await tx.journalEntry.updateMany({
        where: { id: { in: current.map((c) => c.id) } },
        data: { status: 'VOID', voidedAt: new Date(), voidReason: want ? 'Superseded by a change to the source document' : 'Source document removed or no longer posted' },
      });
    }
    if (!want) return null;
    return createEntry(tx, sourceType, sourceId, want, lines, opts.userId);
  });
}

/** Posts a stand-alone (manual) entry. */
export async function postManualEntry(entry: EntryInput, userId?: string | null, db: Db = prisma) {
  const lines = normaliseLines(entry.lines);
  if (lines.length < 2) throw new HttpError(400, 'A journal entry needs at least two non-zero lines');
  await assertUnlocked(entry.date, db, 'This entry');
  return inTx(db, (tx) => createEntry(tx, 'MANUAL', null, entry, lines, userId));
}

/** Voids a manual/reversal entry. */
export async function voidEntry(id: string, reason: string | null, db: Db = prisma) {
  const e = await db.journalEntry.findUnique({ where: { id } });
  if (!e) throw new HttpError(404, 'Journal entry not found');
  if (e.status === 'VOID') throw new HttpError(400, 'Entry is already void');
  if (e.sourceType !== 'MANUAL' && e.sourceType !== 'REVERSAL') {
    throw new HttpError(400, 'This entry was posted from a document; change or delete the document instead');
  }
  if (e.sourceType === 'MANUAL') {
    const reversed = await db.journalEntry.count({ where: { sourceType: 'REVERSAL', sourceId: e.id, status: 'POSTED' } });
    if (reversed) throw new HttpError(400, 'This entry has been reversed; void the reversal entry first');
  }
  await assertUnlocked(e.date, db, 'Voiding this entry');
  return db.journalEntry.update({ where: { id }, data: { status: 'VOID', voidedAt: new Date(), voidReason: reason || 'Voided' } });
}

/** Posts a mirror-image REVERSAL entry of a manual entry on `date`. */
export async function reverseEntry(id: string, date: Date, userId?: string | null, db: Db = prisma) {
  const e = await db.journalEntry.findUnique({ where: { id }, include: { lines: true } });
  if (!e) throw new HttpError(404, 'Journal entry not found');
  if (e.status === 'VOID') throw new HttpError(400, 'A void entry cannot be reversed');
  if (e.sourceType !== 'MANUAL') throw new HttpError(400, 'Only manual entries can be reversed');
  const already = await db.journalEntry.count({ where: { sourceType: 'REVERSAL', sourceId: e.id, status: 'POSTED' } });
  if (already) throw new HttpError(400, 'This entry has already been reversed');
  await assertUnlocked(date, db, 'The reversal');
  const lines = normaliseLines(e.lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit })));
  return inTx(db, (tx) => createEntry(tx, 'REVERSAL', e.id, { date, memo: `Reversal of ${e.entryNo}${e.memo ? ` — ${e.memo}` : ''}`, reference: e.entryNo }, lines, userId));
}
