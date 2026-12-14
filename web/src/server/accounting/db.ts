/**
 * Small database helpers shared by the accounting module.
 */
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { HttpError } from '../http';

/** The root client or an interactive-transaction client. */
export type Db = typeof prisma | Prisma.TransactionClient;

/** Interactive transactions do several round-trips; allow for a slow database. */
export const TX_OPTIONS = { maxWait: 10_000, timeout: 60_000 };

/** Runs `fn` in a transaction, or directly when `db` already is one. */
export async function inTx<T>(db: Db, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  if ('$transaction' in db && typeof (db as any).$transaction === 'function') {
    // Always pass a fresh copy: Prisma 7 writes `newTxId` into the options object of a
    // nested `tx.$transaction(fn, options)` call, and a shared constant polluted that way
    // makes every later transaction in the process fail with P2028
    // ("A start cannot be executed on a committed transaction").
    return (db as typeof prisma).$transaction(fn, { ...TX_OPTIONS });
  }
  return fn(db as Prisma.TransactionClient);
}

/** Round to 2 decimals (money). */
export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100 + Number.EPSILON * 100) / 100;
}

/** UTC calendar day "YYYY-MM-DD" of a date. */
export function dayStr(d: Date | string): string {
  return new Date(d).toISOString().slice(0, 10);
}

/** Parses "YYYY-MM-DD" (or any date string) as UTC midnight of that day. */
export function parseDay(v: any, field = 'date'): Date | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const s = String(v);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00.000Z`) : new Date(s);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `${field} must be a valid date`);
  return d;
}

/** UTC midnight of the day after `d` (exclusive upper bound for "up to and including d"). */
export function nextDay(d: Date): Date {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  x.setUTCDate(x.getUTCDate() + 1);
  return x;
}

export function startOfDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** A stable 32-bit key for pg_advisory_xact_lock. */
export function lockKey(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (Math.imul(31, h) + name.charCodeAt(i)) | 0;
  return h;
}

/** Serialises number generation for `name` until the surrounding transaction ends. */
export async function advisoryLock(tx: Prisma.TransactionClient, name: string) {
  await tx.$queryRawUnsafe(`SELECT pg_advisory_xact_lock(${lockKey(name)}::bigint)::text AS ok`);
}

/** Money "5,250.00". */
export function fmtMoney(n: number): string {
  return (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** "8 Jan 2027". */
export function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return '';
  return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
