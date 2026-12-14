/** The business runs on Gulf Standard Time (UTC+4, no DST): analytics days are Dubai days. */
export const DUBAI_OFFSET_MS = 4 * 3600_000;

/** YYYY-MM-DD of `d` in Dubai. */
export function dubaiDay(d: Date): string {
  return new Date(d.getTime() + DUBAI_OFFSET_MS).toISOString().slice(0, 10);
}

/** UTC instant at which the Dubai day `day` (YYYY-MM-DD) starts. */
export function dubaiDayStart(day: string): Date {
  return new Date(new Date(`${day}T00:00:00Z`).getTime() - DUBAI_OFFSET_MS);
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000);
}

export const RETENTION_MONTHS = Math.max(1, Number(process.env.ANALYTICS_RETENTION_MONTHS) || 13);

/** First Dubai day still held as raw events. */
export function retentionCutoffDay(now = new Date()): string {
  const d = new Date(now.getTime() + DUBAI_OFFSET_MS);
  d.setUTCMonth(d.getUTCMonth() - RETENTION_MONTHS);
  return d.toISOString().slice(0, 10);
}
