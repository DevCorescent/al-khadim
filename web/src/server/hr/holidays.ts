/**
 * Public holidays — a simple list kept in SiteConfig `hr.holidays`:
 *   [{ date: 'YYYY-MM-DD', name: 'National Day' }, …]
 *
 * Used by leave day counting (holidays inside a leave are not deducted), the
 * attendance register / monthly grid (HOLIDAY) and payroll overtime (work on a
 * holiday is paid at the rest-day rate).
 *
 *   getHolidays(year?)            → Holiday[] (sorted)
 *   holidaySet(fromKey, toKey)    → Map<dayKey, name>
 *   saveHolidays(list, userId)    → Holiday[]
 */
import { prisma } from '@/lib/prisma';
import { HttpError } from '../http';
import { DAY_RE } from './timeUtil';

export const HOLIDAYS_KEY = 'hr.holidays';

export interface Holiday { date: string; name: string }

/** Fixed-date UAE public holidays (Islamic holidays move each year — add them in the UI). */
const FIXED: { md: string; name: string }[] = [
  { md: '01-01', name: "New Year's Day" },
  { md: '12-01', name: 'Commemoration Day' },
  { md: '12-02', name: 'National Day' },
  { md: '12-03', name: 'National Day holiday' },
];

let cache: { at: number; list: Holiday[] } | null = null;

function clean(raw: unknown): Holiday[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Holiday[] = [];
  for (const h of raw) {
    const date = String((h as any)?.date || '').slice(0, 10);
    const name = String((h as any)?.name || '').trim().slice(0, 100) || 'Public holiday';
    if (!DAY_RE.test(date) || seen.has(date)) continue;
    seen.add(date);
    out.push({ date, name });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export async function getHolidays(year?: number): Promise<Holiday[]> {
  if (!cache || Date.now() - cache.at > 60_000) {
    const row = await prisma.siteConfig.findUnique({ where: { key: HOLIDAYS_KEY } });
    cache = { at: Date.now(), list: clean(row?.value) };
  }
  return year ? cache.list.filter((h) => h.date.startsWith(String(year))) : cache.list;
}

export async function holidaySet(fromKey: string, toKey: string): Promise<Map<string, string>> {
  const list = await getHolidays();
  return new Map(list.filter((h) => h.date >= fromKey && h.date <= toKey).map((h) => [h.date, h.name]));
}

export async function saveHolidays(list: unknown, userId?: string | null): Promise<Holiday[]> {
  if (!Array.isArray(list)) throw new HttpError(400, 'holidays must be a list of { date, name }');
  if (list.length > 500) throw new HttpError(400, 'Too many holidays');
  const value = clean(list);
  await prisma.siteConfig.upsert({
    where: { key: HOLIDAYS_KEY },
    update: { value: value as any, updatedBy: userId ?? null },
    create: { key: HOLIDAYS_KEY, value: value as any, updatedBy: userId ?? null },
  });
  cache = null;
  return value;
}

/** Seeds the fixed-date holidays for the given years when the list doesn't exist yet. */
export async function seedHolidays(years: number[]): Promise<boolean> {
  const row = await prisma.siteConfig.findUnique({ where: { key: HOLIDAYS_KEY } });
  if (row) return false;
  const list = years.flatMap((y) => FIXED.map((f) => ({ date: `${y}-${f.md}`, name: f.name })));
  await saveHolidays(list);
  return true;
}
