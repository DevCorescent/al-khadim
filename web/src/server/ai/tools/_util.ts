/**
 * Small helpers shared by the AI tool files: row caps, date formatting and
 * name → record resolution (the model refers to records by name/number; it
 * never sees or invents database ids).
 */
import { prisma } from '@/lib/prisma';
import { ToolError } from './_registry';

export const MAX_ROWS = 100;

/** YYYY-MM-DD in Gulf time (stored day columns are UTC midnight, which maps to the same day). */
export const day = (d?: Date | string | null) => (d ? new Date(new Date(d).getTime() + 4 * 3_600_000).toISOString().slice(0, 10) : '—');
export const round = (n: number, dp = 2) => Math.round((Number(n) || 0) * 10 ** dp) / 10 ** dp;
export const capNote = (shown: number, total: number) => (total > shown ? ` (showing ${shown} of ${total} — refine the question to narrow it down)` : '');
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const fullName = (e: { firstName?: string | null; lastName?: string | null }) => `${e.firstName || ''} ${e.lastName || ''}`.trim();

/** Company timezone: Asia/Dubai (UTC+4, no DST). */
export const TZ = 'Asia/Dubai';
const DUBAI_OFFSET_MS = 4 * 3_600_000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DT = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?$/;

function parseArgDate(value: unknown, field: string, endOfDay: boolean): Date | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const s = String(value).trim();
  // A plain calendar date means that whole day in Gulf time (not UTC midnight).
  // Date-time without an offset means Gulf time too (not the server's timezone).
  const d = DATE_ONLY.test(s)
    ? new Date(`${s}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}+04:00`)
    : LOCAL_DT.test(s) ? new Date(`${s.replace(' ', 'T')}+04:00`) : new Date(s);
  if (Number.isNaN(d.getTime()) || (DATE_ONLY.test(s) && dubaiKey(d) !== s)) {
    throw new ToolError(`${field} must be a valid date in YYYY-MM-DD format (got "${s.slice(0, 40)}")`);
  }
  const y = d.getUTCFullYear();
  if (y < 2000 || y > 2100) throw new ToolError(`${field} must be between 2000 and 2100 (got "${s.slice(0, 40)}")`);
  return d;
}

/** Parses a date argument as the START of that day in Gulf time; throws a model-readable error when invalid. */
export function argDate(value: unknown, field: string): Date | undefined {
  return parseArgDate(value, field, false);
}

/** Parses a date argument as the END of that day in Gulf time (for inclusive "to" bounds). */
export function argDateEnd(value: unknown, field: string): Date | undefined {
  return parseArgDate(value, field, true);
}

/** YYYY-MM-DD of an instant in Gulf time. */
export function dubaiKey(d: Date = new Date()): string {
  return new Date(d.getTime() + DUBAI_OFFSET_MS).toISOString().slice(0, 10);
}

/** {year, month (1-12)} of an instant in Gulf time. */
export function dubaiYM(d: Date = new Date()) {
  const k = dubaiKey(d);
  return { year: Number(k.slice(0, 4)), month: Number(k.slice(5, 7)) };
}

/** Start of a Gulf-time calendar month (month 1-12; overflow allowed). */
export function dubaiMonthStart(year: number, month: number): Date {
  return new Date(Date.UTC(year, month - 1, 1) - DUBAI_OFFSET_MS);
}

/**
 * Validated [from, to] range from fromDate/toDate args (to inclusive, end of day),
 * with defaults. Throws a clear error when from is after to.
 */
export function dateRange(args: any, defaults: { from: Date; to: Date }, names = { from: 'fromDate', to: 'toDate' }) {
  const from = argDate(args[names.from], names.from) || defaults.from;
  const to = argDateEnd(args[names.to], names.to) || defaults.to;
  if (from > to) throw new ToolError(`${names.from} (${dubaiKey(from)}) is after ${names.to} (${dubaiKey(to)}) — swap them or fix the period`);
  return { from, to, label: `${dubaiKey(from)} to ${dubaiKey(to)}` };
}

/** Current Gulf-time calendar year as a range. */
export function thisYear() {
  const { year } = dubaiYM();
  return { from: dubaiMonthStart(year, 1), to: new Date(dubaiMonthStart(year + 1, 1).getTime() - 1) };
}

/** Current Gulf-time calendar month as a range. */
export function thisMonth() {
  const { year, month } = dubaiYM();
  return { from: dubaiMonthStart(year, month), to: new Date(dubaiMonthStart(year, month + 1).getTime() - 1) };
}

const clip = (s: unknown, n = 120) => String(s ?? '').trim().slice(0, n);

function ambiguous(kind: string, list: string[]): never {
  throw new ToolError(`More than one ${kind} matches — ask the user which one: ${list.slice(0, 8).join('; ')}`);
}

/** Client by exact/partial company name. */
export async function resolveClient(name: unknown) {
  const q = clip(name);
  if (!q) throw new ToolError('A client name is required');
  const exact = await prisma.client.findMany({ where: { companyName: { equals: q, mode: 'insensitive' } }, select: { id: true, companyName: true }, take: 2 });
  if (exact.length === 1) return exact[0];
  const rows = await prisma.client.findMany({ where: { companyName: { contains: q, mode: 'insensitive' } }, select: { id: true, companyName: true }, take: 9 });
  if (!rows.length) throw new ToolError(`No client matches "${q}"`);
  if (rows.length > 1) ambiguous('client', rows.map((r) => r.companyName));
  return rows[0];
}

/** Employee by employee code, email or name. */
export async function resolveEmployee(name: unknown) {
  const q = clip(name);
  if (!q) throw new ToolError('An employee name or ID is required');
  const select = { id: true, employeeId: true, firstName: true, lastName: true, email: true };
  const byCode = await prisma.employee.findFirst({ where: { OR: [{ employeeId: { equals: q, mode: 'insensitive' } }, { email: { equals: q, mode: 'insensitive' } }] }, select });
  if (byCode) return byCode;
  const tokens = q.split(/\s+/).filter(Boolean).slice(0, 4);
  const rows = await prisma.employee.findMany({
    where: { AND: tokens.map((t) => ({ OR: [{ firstName: { contains: t, mode: 'insensitive' as const } }, { lastName: { contains: t, mode: 'insensitive' as const } }] })) },
    select, take: 9,
  });
  if (!rows.length) throw new ToolError(`No employee matches "${q}"`);
  if (rows.length > 1) ambiguous('employee', rows.map((r) => `${fullName(r)} (${r.employeeId})`));
  return rows[0];
}

/** Candidate by CV id, email or name. */
export async function resolveCandidate(name: unknown) {
  const q = clip(name);
  if (!q) throw new ToolError('A candidate name, email or CV ID is required');
  const select = { id: true, cvId: true, firstName: true, lastName: true, email: true };
  const byCode = await prisma.candidate.findFirst({ where: { OR: [{ cvId: { equals: q, mode: 'insensitive' } }, { email: { equals: q, mode: 'insensitive' } }] }, select });
  if (byCode) return byCode;
  const tokens = q.split(/\s+/).filter(Boolean).slice(0, 4);
  const rows = await prisma.candidate.findMany({
    where: { AND: tokens.map((t) => ({ OR: [{ firstName: { contains: t, mode: 'insensitive' as const } }, { lastName: { contains: t, mode: 'insensitive' as const } }] })) },
    select, take: 9,
  });
  if (!rows.length) throw new ToolError(`No candidate matches "${q}"`);
  if (rows.length > 1) ambiguous('candidate', rows.map((r) => `${fullName(r)} <${r.email}>`));
  return rows[0];
}

/** Job order by title (optionally narrowed by client name). */
export async function resolveJob(title: unknown, clientName?: unknown) {
  const q = clip(title);
  if (!q) throw new ToolError('A job title is required');
  const where: any = { title: { contains: q, mode: 'insensitive' } };
  if (clip(clientName)) where.client = { companyName: { contains: clip(clientName), mode: 'insensitive' } };
  const rows = await prisma.job.findMany({ where, select: { id: true, title: true, status: true, client: { select: { companyName: true } } }, take: 9, orderBy: { createdAt: 'desc' } });
  if (!rows.length) throw new ToolError(`No job order matches "${q}"`);
  const exact = rows.filter((r) => r.title.toLowerCase() === q.toLowerCase());
  if (exact.length === 1) return exact[0];
  if (rows.length > 1) ambiguous('job order', rows.map((r) => `${r.title} — ${r.client?.companyName || ''} (${r.status})`));
  return rows[0];
}

/** Staff user by name or email (for task assignment). */
export async function resolveStaff(name: unknown) {
  const q = clip(name);
  if (!q) throw new ToolError('A staff member name is required');
  const rows = await prisma.user.findMany({
    where: { isActive: true, OR: [{ name: { contains: q, mode: 'insensitive' } }, { email: { equals: q, mode: 'insensitive' } }] },
    select: { id: true, name: true, email: true }, take: 9,
  });
  if (!rows.length) throw new ToolError(`No active staff member matches "${q}"`);
  const exact = rows.filter((r) => r.name.toLowerCase() === q.toLowerCase());
  if (exact.length === 1) return exact[0];
  if (rows.length > 1) ambiguous('staff member', rows.map((r) => `${r.name} <${r.email}>`));
  return rows[0];
}
