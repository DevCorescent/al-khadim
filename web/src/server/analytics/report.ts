/**
 * Reports for /admin/analytics. Raw events cover the retention window; older
 * days come from the AnalyticsDaily roll-ups, so long ranges still work after
 * raw rows are pruned. Every query tolerates the tables not existing yet.
 */
import { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { addDays, daysBetween, dubaiDay, dubaiDayStart, retentionCutoffDay } from './time';

export const CONVERSIONS = ['enquiry_submitted', 'contact_submitted', 'candidate_registered', 'job_applied'] as const;
const CONV_SQL = Prisma.join(CONVERSIONS.map(c => Prisma.sql`${c}`));
const LOCAL = Prisma.sql`("created_at" + interval '4 hours')`;
/** created_at is a UTC timestamp without zone: compare with UTC literals, independent of the session time zone. */
const T = (d: Date) => Prisma.sql`${d.toISOString().replace('T', ' ').replace('Z', '')}::timestamp`;

export interface Kpis {
  visitors: number; pageviews: number; sessions: number; bounces: number;
  viewsPerVisit: number; bounceRate: number; conversions: number; conversionRate: number;
}
export interface Row { key: string; label?: string; value: number; visitors?: number }
export interface Overview {
  range: { from: string; to: string; days: number };
  previous: { from: string; to: string };
  kpis: Kpis;
  previousKpis: Kpis;
  series: { day: string; pageviews: number; visitors: number; conversions: number }[];
  pages: Row[]; entryPages: Row[]; referrers: Row[]; campaigns: Row[];
  devices: Row[]; browsers: Row[]; os: Row[]; countries: Row[]; events: Row[];
  funnel: { key: string; label: string; value: number }[];
  available: boolean;
  rawFrom: string;
}

const n = (v: any) => Number(v ?? 0) || 0;

async function q<T = any>(sql: Prisma.Sql): Promise<T[]> {
  return prisma.$queryRaw<T[]>(sql);
}

/** Does the analytics_events table exist? (migration applied) */
export async function analyticsAvailable(): Promise<boolean> {
  try {
    const r = await q<{ ok: boolean }>(Prisma.sql`SELECT to_regclass('public.analytics_events') IS NOT NULL AS ok`);
    return !!r[0]?.ok;
  } catch {
    return false;
  }
}

function emptyKpis(): Kpis {
  return { visitors: 0, pageviews: 0, sessions: 0, bounces: 0, viewsPerVisit: 0, bounceRate: 0, conversions: 0, conversionRate: 0 };
}

function finishKpis(k: Kpis): Kpis {
  return {
    ...k,
    viewsPerVisit: k.sessions ? Math.round((k.pageviews / k.sessions) * 100) / 100 : 0,
    bounceRate: k.sessions ? Math.round((k.bounces / k.sessions) * 1000) / 10 : 0,
    conversionRate: k.sessions ? Math.round((k.conversions / k.sessions) * 1000) / 10 : 0,
  };
}

/** KPIs for [from, to] (Dubai days, inclusive), merging raw + rolled-up days. */
async function kpis(from: string, to: string, cutoff: string): Promise<Kpis> {
  const k = emptyKpis();
  const rawFrom = from < cutoff ? cutoff : from;
  if (rawFrom <= to) {
    const start = dubaiDayStart(rawFrom), end = dubaiDayStart(addDays(to, 1));
    const [a] = await q(Prisma.sql`
      SELECT
        COUNT(*) FILTER (WHERE "type" = 'pageview') AS pageviews,
        COUNT(DISTINCT "visitor_id") FILTER (WHERE "type" = 'pageview') AS visitors,
        COUNT(DISTINCT "session_id") FILTER (WHERE "type" = 'pageview') AS sessions,
        COUNT(*) FILTER (WHERE "type" = 'event' AND "name" IN (${CONV_SQL})) AS conversions
      FROM "analytics_events" WHERE "created_at" >= ${T(start)} AND "created_at" < ${T(end)}`);
    const [b] = await q(Prisma.sql`
      SELECT COUNT(*) AS bounces FROM (
        SELECT "session_id" FROM "analytics_events"
        WHERE "type" = 'pageview' AND "session_id" IS NOT NULL AND "created_at" >= ${T(start)} AND "created_at" < ${T(end)}
        GROUP BY "session_id" HAVING COUNT(*) = 1) s`);
    k.pageviews += n(a?.pageviews); k.visitors += n(a?.visitors); k.sessions += n(a?.sessions);
    k.conversions += n(a?.conversions); k.bounces += n(b?.bounces);
  }
  if (from < cutoff) {
    const dEnd = to < cutoff ? to : addDays(cutoff, -1);
    const rows = await q(Prisma.sql`
      SELECT "metric", SUM("value") AS v FROM "analytics_daily"
      WHERE "dimension" = '' AND "day" >= ${from}::date AND "day" <= ${dEnd}::date
      GROUP BY "metric"`).catch(() => []);
    for (const r of rows) {
      const key = r.metric as keyof Kpis;
      if (key in k) (k as any)[key] += n(r.v);
    }
  }
  return finishKpis(k);
}

async function breakdown(col: Prisma.Sql, metric: string, from: string, to: string, cutoff: string, opts: { where?: Prisma.Sql; limit?: number } = {}): Promise<Row[]> {
  const map = new Map<string, Row>();
  const rawFrom = from < cutoff ? cutoff : from;
  if (rawFrom <= to) {
    const start = dubaiDayStart(rawFrom), end = dubaiDayStart(addDays(to, 1));
    const rows = await q(Prisma.sql`
      SELECT ${col} AS key, COUNT(*) AS value, COUNT(DISTINCT "visitor_id") AS visitors
      FROM "analytics_events"
      WHERE "created_at" >= ${T(start)} AND "created_at" < ${T(end)} AND ${opts.where ?? Prisma.sql`"type" = 'pageview'`}
      GROUP BY 1 ORDER BY 2 DESC LIMIT 200`);
    for (const r of rows) {
      const key = r.key == null || r.key === '' ? '(none)' : String(r.key);
      map.set(key, { key, value: n(r.value), visitors: n(r.visitors) });
    }
  }
  if (from < cutoff) {
    const dEnd = to < cutoff ? to : addDays(cutoff, -1);
    const rows = await q(Prisma.sql`
      SELECT "dimension" AS key, SUM("value") AS value FROM "analytics_daily"
      WHERE "metric" = ${metric} AND "day" >= ${from}::date AND "day" <= ${dEnd}::date
      GROUP BY 1`).catch(() => []);
    for (const r of rows) {
      const key = String(r.key || '(none)');
      const cur = map.get(key) || { key, value: 0, visitors: 0 };
      cur.value += n(r.value);
      map.set(key, cur);
    }
  }
  return [...map.values()].sort((a, b) => b.value - a.value).slice(0, opts.limit ?? 12);
}

async function series(from: string, to: string, cutoff: string) {
  const out = new Map<string, { day: string; pageviews: number; visitors: number; conversions: number }>();
  for (let d = from; d <= to; d = addDays(d, 1)) out.set(d, { day: d, pageviews: 0, visitors: 0, conversions: 0 });
  const rawFrom = from < cutoff ? cutoff : from;
  if (rawFrom <= to) {
    const rows = await q(Prisma.sql`
      SELECT to_char(date_trunc('day', ${LOCAL}), 'YYYY-MM-DD') AS day,
        COUNT(*) FILTER (WHERE "type" = 'pageview') AS pageviews,
        COUNT(DISTINCT "visitor_id") FILTER (WHERE "type" = 'pageview') AS visitors,
        COUNT(*) FILTER (WHERE "type" = 'event' AND "name" IN (${CONV_SQL})) AS conversions
      FROM "analytics_events"
      WHERE "created_at" >= ${T(dubaiDayStart(rawFrom))} AND "created_at" < ${T(dubaiDayStart(addDays(to, 1)))}
      GROUP BY 1`);
    for (const r of rows) {
      const p = out.get(r.day);
      if (p) { p.pageviews = n(r.pageviews); p.visitors = n(r.visitors); p.conversions = n(r.conversions); }
    }
  }
  if (from < cutoff) {
    const rows = await q(Prisma.sql`
      SELECT to_char("day", 'YYYY-MM-DD') AS day, "metric", "value" FROM "analytics_daily"
      WHERE "dimension" = '' AND "metric" IN ('pageviews','visitors','conversions') AND "day" >= ${from}::date AND "day" < ${cutoff}::date`).catch(() => []);
    for (const r of rows) {
      const p = out.get(r.day) as any;
      if (p) p[r.metric] = n(r.value);
    }
  }
  return [...out.values()];
}

async function funnel(from: string, to: string) {
  const start = dubaiDayStart(from), end = dubaiDayStart(addDays(to, 1));
  const [r] = await q(Prisma.sql`
    SELECT
      COUNT(DISTINCT "session_id") FILTER (WHERE "type" = 'pageview') AS visits,
      COUNT(DISTINCT "session_id") FILTER (WHERE "type" = 'pageview' AND ("path" = '/careers' OR "path" LIKE '/careers/%')) AS careers,
      COUNT(DISTINCT "session_id") FILTER (WHERE "type" = 'pageview' AND "path" LIKE '/careers/%') AS job_views,
      COUNT(DISTINCT "session_id") FILTER (WHERE "type" = 'event' AND "name" = 'job_applied') AS applied,
      COUNT(DISTINCT "session_id") FILTER (WHERE "type" = 'pageview' AND "path" IN ('/enquiry','/contact')) AS enquiry_views,
      COUNT(DISTINCT "session_id") FILTER (WHERE "type" = 'event' AND "name" IN ('enquiry_submitted','contact_submitted')) AS enquired
    FROM "analytics_events" WHERE "session_id" IS NOT NULL AND "created_at" >= ${T(start)} AND "created_at" < ${T(end)}`);
  return [
    { key: 'visits', label: 'Visits', value: n(r?.visits) },
    { key: 'careers', label: 'Viewed careers', value: n(r?.careers) },
    { key: 'job_views', label: 'Opened a job', value: n(r?.job_views) },
    { key: 'applied', label: 'Applied', value: n(r?.applied) },
    { key: 'enquiry_views', label: 'Viewed enquiry / contact', value: n(r?.enquiry_views) },
    { key: 'enquired', label: 'Sent an enquiry', value: n(r?.enquired) },
  ];
}

function emptyOverview(from: string, to: string, prevFrom: string, prevTo: string, cutoff: string): Overview {
  const s: Overview['series'] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) s.push({ day: d, pageviews: 0, visitors: 0, conversions: 0 });
  return {
    range: { from, to, days: daysBetween(from, to) + 1 }, previous: { from: prevFrom, to: prevTo },
    kpis: emptyKpis(), previousKpis: emptyKpis(), series: s,
    pages: [], entryPages: [], referrers: [], campaigns: [], devices: [], browsers: [], os: [], countries: [], events: [],
    funnel: [], available: false, rawFrom: cutoff,
  };
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeRange(fromQ?: string, toQ?: string) {
  const today = dubaiDay(new Date());
  let to = DAY_RE.test(toQ || '') ? toQ! : today;
  let from = DAY_RE.test(fromQ || '') ? fromQ! : addDays(to, -29);
  if (to > today) to = today;
  if (from > to) from = to;
  if (daysBetween(from, to) > 800) from = addDays(to, -800);
  const len = daysBetween(from, to) + 1;
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(len - 1));
  return { from, to, prevFrom, prevTo };
}

export async function overview(fromQ?: string, toQ?: string): Promise<Overview> {
  const { from, to, prevFrom, prevTo } = normalizeRange(fromQ, toQ);
  const cutoff = retentionCutoffDay();
  if (!(await analyticsAvailable())) return emptyOverview(from, to, prevFrom, prevTo, cutoff);

  const entryWhere = Prisma.sql`"type" = 'pageview' AND "id" IN (
    SELECT DISTINCT ON ("session_id") "id" FROM "analytics_events"
    WHERE "type" = 'pageview' AND "session_id" IS NOT NULL
      AND "created_at" >= ${T(dubaiDayStart(from < cutoff ? cutoff : from))} AND "created_at" < ${T(dubaiDayStart(addDays(to, 1)))}
    ORDER BY "session_id", "created_at")`;

  const [k, pk, s, pages, entryPages, referrers, campaigns, devices, browsers, os, countries, events, f] = await Promise.all([
    kpis(from, to, cutoff),
    kpis(prevFrom, prevTo, cutoff),
    series(from, to, cutoff),
    breakdown(Prisma.sql`"path"`, 'path', from, to, cutoff, { limit: 15 }),
    breakdown(Prisma.sql`"path"`, 'entry', from, to, cutoff, { where: entryWhere, limit: 10 }),
    breakdown(Prisma.sql`COALESCE("referrer_host", '(direct)')`, 'referrer', from, to, cutoff, { limit: 12 }),
    breakdown(Prisma.sql`CONCAT_WS(' / ', "utm_source", "utm_medium", "utm_campaign")`, 'utm', from, to, cutoff, { where: Prisma.sql`"type" = 'pageview' AND "utm_source" IS NOT NULL`, limit: 12 }),
    breakdown(Prisma.sql`"device"`, 'device', from, to, cutoff),
    breakdown(Prisma.sql`"browser"`, 'browser', from, to, cutoff),
    breakdown(Prisma.sql`"os"`, 'os', from, to, cutoff),
    breakdown(Prisma.sql`COALESCE("country", '(unknown)')`, 'country', from, to, cutoff, { limit: 15 }),
    breakdown(Prisma.sql`"name"`, 'event', from, to, cutoff, { where: Prisma.sql`"type" = 'event'` }),
    funnel(from < cutoff ? cutoff : from, to),
  ]);
  return {
    range: { from, to, days: daysBetween(from, to) + 1 }, previous: { from: prevFrom, to: prevTo },
    kpis: k, previousKpis: pk, series: s,
    pages, entryPages, referrers, campaigns, devices, browsers, os, countries, events, funnel: f,
    available: true, rawFrom: cutoff,
  };
}

export async function realtime() {
  if (!(await analyticsAvailable())) return { available: false, active: 0, pageviews: 0, pages: [] as Row[] };
  const since = new Date(Date.now() - 5 * 60_000);
  const [a] = await q(Prisma.sql`
    SELECT COUNT(DISTINCT COALESCE("session_id", "visitor_id")) AS active, COUNT(*) AS pageviews
    FROM "analytics_events" WHERE "type" = 'pageview' AND "created_at" >= ${T(since)}`);
  const pages = await q(Prisma.sql`
    SELECT "path" AS key, COUNT(DISTINCT COALESCE("session_id", "visitor_id")) AS value
    FROM "analytics_events" WHERE "type" = 'pageview' AND "created_at" >= ${T(since)}
    GROUP BY 1 ORDER BY 2 DESC LIMIT 8`);
  return { available: true, active: n(a?.active), pageviews: n(a?.pageviews), pages: pages.map(p => ({ key: p.key, value: n(p.value) })) };
}
