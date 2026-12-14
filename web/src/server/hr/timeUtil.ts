/**
 * Date/time helpers for time & attendance.
 *
 * Conventions (used by every HR time module and the portal):
 *  - A calendar day is a "day key" `YYYY-MM-DD` in UAE local time.
 *  - Day columns (Attendance.date, Leave.startDate/endDate, Timesheet.periodStart/
 *    periodEnd, TimesheetEntry.date) are stored as UTC midnight of that day key.
 *  - Clock times (checkIn/checkOut) are real instants. "HH:MM" inputs are read as
 *    UAE local time on the given day. UAE has no DST, so a fixed offset is exact;
 *    override with HR_TZ_OFFSET_MINUTES for another deployment.
 */
import { HttpError } from '../http';

export const TZ_OFFSET_MIN = Number(process.env.HR_TZ_OFFSET_MINUTES ?? 240);
const OFFSET_MS = TZ_OFFSET_MIN * 60_000;
export const DAY_MS = 86_400_000;

export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const HM_RE = /^(\d{1,2}):(\d{2})(?::\d{2})?$/;

/** Day key of an instant in UAE local time. */
export function dayKeyOf(instant: Date = new Date()): string {
  return new Date(instant.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

/** Day key of a stored day column (UTC midnight). */
export function keyOfStored(d: Date | string): string {
  return new Date(d).toISOString().slice(0, 10);
}

/** Stored-day Date (UTC midnight) for a day key. */
export function dayDate(key: string): Date {
  return new Date(`${key}T00:00:00.000Z`);
}

export function todayKey(): string {
  return dayKeyOf(new Date());
}

export function addDays(key: string, n: number): string {
  return new Date(dayDate(key).getTime() + n * DAY_MS).toISOString().slice(0, 10);
}

/** 0=Sun … 6=Sat for a day key. */
export function weekdayOf(key: string): number {
  return dayDate(key).getUTCDay();
}

/** Inclusive list of day keys. */
export function daysBetween(fromKey: string, toKey: string, max = 400): string[] {
  const out: string[] = [];
  for (let k = fromKey; k <= toKey && out.length < max; k = addDays(k, 1)) out.push(k);
  return out;
}

/** Parses a day input (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY or an ISO timestamp) to a day key. */
export function parseDayKey(value: unknown, field = 'date'): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new HttpError(400, `${field} must be a valid date`);
    return keyOfStored(value);
  }
  const s = String(value ?? '').trim();
  if (!s) throw new HttpError(400, `${field} is required`);
  if (DAY_RE.test(s)) {
    if (Number.isNaN(dayDate(s).getTime())) throw new HttpError(400, `${field} must be a valid date`);
    return s;
  }
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) {
    const key = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (Number.isNaN(dayDate(key).getTime()) || keyOfStored(dayDate(key)) !== key) throw new HttpError(400, `${field} must be a valid date`);
    return key;
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `${field} must be a valid date`);
  // A bare date-time string without a zone is a local time; one with a zone is an instant.
  return /T\d/.test(s) ? dayKeyOf(d) : keyOfStored(d);
}

/** "HH:MM" → minutes after midnight. */
export function hmToMinutes(hm: string): number {
  const m = String(hm).trim().match(HM_RE);
  if (!m) throw new HttpError(400, `Invalid time "${hm}" (use HH:MM)`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) throw new HttpError(400, `Invalid time "${hm}"`);
  return h * 60 + min;
}

/** Instant for a UAE local "HH:MM" on a day key. */
export function atLocal(key: string, hm: string): Date {
  return new Date(dayDate(key).getTime() + hmToMinutes(hm) * 60_000 - OFFSET_MS);
}

/** UAE local "HH:MM" of an instant. */
export function localHM(instant: Date | string | null | undefined): string | null {
  if (!instant) return null;
  const d = new Date(new Date(instant).getTime() + OFFSET_MS);
  return d.toISOString().slice(11, 16);
}

/** Parses "8:05 PM" / "20:05" / "20:05:31" → "HH:MM". Returns null for blanks. */
export function normaliseHM(value: unknown): string | null {
  const s = String(value ?? '').trim();
  if (!s) return null;
  const ampm = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])$/);
  if (ampm) {
    let h = Number(ampm[1]) % 12;
    if (/p/i.test(ampm[3])) h += 12;
    return `${String(h).padStart(2, '0')}:${ampm[2]}`;
  }
  const m = s.match(HM_RE);
  if (!m) throw new HttpError(400, `Invalid time "${s}"`);
  hmToMinutes(s);
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

/**
 * Clock-time input for a day: "HH:MM" (UAE local on `key`), an ISO timestamp,
 * or null/'' (clears). `undefined` means "not sent".
 */
export function parseClock(value: unknown, key: string, field: string): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (value instanceof Date) return value;
  const s = String(value).trim();
  if (HM_RE.test(s) || /[AaPp][Mm]$/.test(s)) return atLocal(key, normaliseHM(s)!);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `${field} must be a time (HH:MM) or timestamp`);
  return d;
}

export const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** First and last day keys of a month (1-12). */
export function monthRange(year: number, month: number): { from: string; to: string } {
  const from = `${year}-${String(month).padStart(2, '0')}-01`;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from, to: `${year}-${String(month).padStart(2, '0')}-${String(last).padStart(2, '0')}` };
}

export function parseMonthYear(q: Record<string, any>) {
  const now = todayKey();
  const month = q.month !== undefined && q.month !== '' ? Number(q.month) : Number(now.slice(5, 7));
  const year = q.year !== undefined && q.year !== '' ? Number(q.year) : Number(now.slice(0, 4));
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new HttpError(400, 'month must be between 1 and 12');
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new HttpError(400, 'year is invalid');
  return { month, year };
}

export const fullName = (e: { firstName?: string | null; lastName?: string | null }) =>
  `${e.firstName || ''} ${e.lastName || ''}`.trim();

export function fmtDay(key: string | Date): string {
  const k = typeof key === 'string' ? key : keyOfStored(key);
  return dayDate(k).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** CSV cell escaping. */
export function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: unknown[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\n');
}

/** Minimal RFC-4180 CSV parser (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === ';' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}
