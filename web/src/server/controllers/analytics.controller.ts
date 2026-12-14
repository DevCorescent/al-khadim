/**
 * Website analytics.
 *   POST /api/analytics/collect   — public beacon (see server/analytics/collect.ts)
 *   GET  /api/analytics/overview  — reports.view
 *   GET  /api/analytics/realtime  — reports.view
 *   GET  /api/analytics/business  — reports.view
 */
import type { NextRequest } from 'next/server';
import { handler, json, query } from '@/server/http';
import { requirePermission } from '@/server/permissions';
import { collect as collectEvent } from '@/server/analytics/collect';
import { overview as overviewReport, realtime as realtimeReport } from '@/server/analytics/report';
import { businessReport } from '@/server/analytics/business';

export async function collect(req: NextRequest) {
  try {
    return await collectEvent(req);
  } catch {
    return new Response(null, { status: 204 });
  }
}

export const overview = handler(async (req) => {
  await requirePermission(req, 'reports', 'view');
  const q = query(req);
  try {
    return json(await overviewReport(q.from, q.to));
  } catch (err: any) {
    console.error('[analytics] overview failed:', err?.message);
    return json({ error: 'Analytics are not available yet. Apply the latest database migration.' }, 503);
  }
});

export const realtime = handler(async (req) => {
  await requirePermission(req, 'reports', 'view');
  try {
    return json(await realtimeReport());
  } catch {
    return json({ available: false, active: 0, pageviews: 0, pages: [] });
  }
});

export const business = handler(async (req) => {
  await requirePermission(req, 'reports', 'view');
  const q = query(req);
  return json(await businessReport(q.from, q.to));
});
