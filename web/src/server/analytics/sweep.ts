/**
 * Analytics housekeeping, run from the scheduler sweeps (at most every 6 h):
 *  1. roll up each completed Dubai day into analytics_daily (idempotent upserts)
 *  2. delete raw analytics_events older than the retention window
 *     (ANALYTICS_RETENTION_MONTHS, default 13) — only days already rolled up.
 * Silently does nothing until the analytics migration has been applied.
 */
import { randomUUID } from 'node:crypto';
import { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { analyticsAvailable, CONVERSIONS } from './report';
import { addDays, dubaiDay, dubaiDayStart, retentionCutoffDay } from './time';

const EVERY_MS = 6 * 3600_000;
const MAX_DAYS_PER_RUN = 60;
const g = globalThis as unknown as { __akAnalyticsSweepAt?: number };
const T = (d: Date) => Prisma.sql`${d.toISOString().replace('T', ' ').replace('Z', '')}::timestamp`;
const CONV_SQL = Prisma.join(CONVERSIONS.map(c => Prisma.sql`${c}`));

async function upsert(day: string, metric: string, rows: { dim: string; v: number }[]) {
  for (const r of rows) {
    await prisma.$executeRaw`
      INSERT INTO "analytics_daily" ("id","day","metric","dimension","value","created_at")
      VALUES (${randomUUID()}, ${day}::date, ${metric}, ${r.dim.slice(0, 300)}, ${r.v}, NOW())
      ON CONFLICT ("day","metric","dimension") DO UPDATE SET "value" = EXCLUDED."value"`;
  }
}

export async function rollupDay(day: string) {
  const start = T(dubaiDayStart(day)), end = T(dubaiDayStart(addDays(day, 1)));
  const range = Prisma.sql`"created_at" >= ${start} AND "created_at" < ${end}`;
  const [t] = await prisma.$queryRaw<any[]>`
    SELECT COUNT(*) FILTER (WHERE "type"='pageview') AS pageviews,
      COUNT(DISTINCT "visitor_id") FILTER (WHERE "type"='pageview') AS visitors,
      COUNT(DISTINCT "session_id") FILTER (WHERE "type"='pageview') AS sessions,
      COUNT(*) FILTER (WHERE "type"='event' AND "name" IN (${CONV_SQL})) AS conversions
    FROM "analytics_events" WHERE ${range}`;
  const [b] = await prisma.$queryRaw<any[]>`
    SELECT COUNT(*) AS bounces FROM (SELECT "session_id" FROM "analytics_events"
      WHERE "type"='pageview' AND "session_id" IS NOT NULL AND ${range} GROUP BY "session_id" HAVING COUNT(*)=1) s`;
  const totals = ['pageviews', 'visitors', 'sessions', 'conversions'].map(m => ({ m, v: Number(t?.[m] ?? 0) }));
  totals.push({ m: 'bounces', v: Number(b?.bounces ?? 0) });
  for (const { m, v } of totals) await upsert(day, m, [{ dim: '', v }]);

  const dims: [string, Prisma.Sql, Prisma.Sql][] = [
    ['path', Prisma.sql`"path"`, Prisma.sql`"type"='pageview'`],
    ['referrer', Prisma.sql`COALESCE("referrer_host", '(direct)')`, Prisma.sql`"type"='pageview'`],
    ['utm', Prisma.sql`CONCAT_WS(' / ', "utm_source", "utm_medium", "utm_campaign")`, Prisma.sql`"type"='pageview' AND "utm_source" IS NOT NULL`],
    ['device', Prisma.sql`"device"`, Prisma.sql`"type"='pageview'`],
    ['browser', Prisma.sql`"browser"`, Prisma.sql`"type"='pageview'`],
    ['os', Prisma.sql`"os"`, Prisma.sql`"type"='pageview'`],
    ['country', Prisma.sql`COALESCE("country", '(unknown)')`, Prisma.sql`"type"='pageview'`],
    ['event', Prisma.sql`"name"`, Prisma.sql`"type"='event'`],
  ];
  for (const [metric, col, where] of dims) {
    const rows = await prisma.$queryRaw<any[]>`
      SELECT ${col} AS k, COUNT(*) AS v FROM "analytics_events" WHERE ${range} AND ${where}
      GROUP BY 1 ORDER BY 2 DESC LIMIT 100`;
    await upsert(day, metric, rows.filter(r => r.k != null).map(r => ({ dim: String(r.k), v: Number(r.v) })));
  }
  await upsert(day, '_rolled', [{ dim: '', v: 1 }]);
}

export async function analyticsSweep(force = false): Promise<string> {
  const now = Date.now();
  if (!force && g.__akAnalyticsSweepAt && now - g.__akAnalyticsSweepAt < EVERY_MS) return 'not due';
  g.__akAnalyticsSweepAt = now;
  if (!(await analyticsAvailable())) return 'tables missing';

  const yesterday = addDays(dubaiDay(new Date()), -1);
  const [last] = await prisma.$queryRaw<any[]>`SELECT to_char(MAX("day"), 'YYYY-MM-DD') AS d FROM "analytics_daily" WHERE "metric" = '_rolled'`;
  const [first] = await prisma.$queryRaw<any[]>`SELECT to_char(MIN("created_at" + interval '4 hours'), 'YYYY-MM-DD') AS d FROM "analytics_events"`;
  if (!first?.d) return 'no data';
  const firstDay: string = first.d;
  let day = last?.d ? addDays(last.d, 1) : firstDay;
  if (day < firstDay) day = firstDay;
  let rolled = 0;
  for (; day <= yesterday && rolled < MAX_DAYS_PER_RUN; day = addDays(day, 1), rolled++) await rollupDay(day);

  // Prune raw rows past retention, but never a day that has not been rolled up.
  const cutoff = retentionCutoffDay();
  const [lr] = await prisma.$queryRaw<any[]>`SELECT to_char(MAX("day"), 'YYYY-MM-DD') AS d FROM "analytics_daily" WHERE "metric" = '_rolled'`;
  const safe = lr?.d ? (addDays(lr.d, 1) < cutoff ? addDays(lr.d, 1) : cutoff) : null;
  let pruned = 0;
  if (safe) pruned = await prisma.$executeRaw`DELETE FROM "analytics_events" WHERE "created_at" < ${T(dubaiDayStart(safe))}`;
  return `rolled ${rolled} day(s), pruned ${pruned} row(s)`;
}
