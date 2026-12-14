/**
 * System & production readiness API (/api/system/*). SUPER_ADMIN only.
 *   GET /api/system/health[?verifySmtp=1]  live checks (src/server/system/health.ts)
 *   GET/PUT /api/system/checklist           manual checklist ticks (SiteConfig "system.readinessChecklist")
 */
import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { READINESS_CHECKLIST } from '@/lib/readinessChecklist';
import { requireStaff } from '../auth';
import { HttpError, body, handler, json, query } from '../http';
import { annotateAudit } from '../audit/context';
import { runHealthChecks } from '../system/health';

const CHECKLIST_KEY = 'system.readinessChecklist';
const superAdmin = (req: NextRequest) => requireStaff(req, 'SUPER_ADMIN');

type Tick = { done: boolean; by?: string; byName?: string; at?: string; note?: string };

async function loadTicks(): Promise<Record<string, Tick>> {
  const row = await prisma.siteConfig.findUnique({ where: { key: CHECKLIST_KEY } });
  const v = row?.value;
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, Tick>) : {};
}

export const health = handler(async (req) => {
  await superAdmin(req);
  const q = query(req);
  const verifySmtp = q.verifySmtp === '1';
  const checks = await runHealthChecks({ verifySmtp });
  if (verifySmtp) {
    const smtp = checks.find((c) => c.id === 'smtp');
    annotateAudit({ action: 'VERIFY_SMTP', module: 'system', summary: `Verified SMTP connection (${smtp?.status})` });
  }
  const summary = { pass: 0, warn: 0, fail: 0, info: 0 } as Record<string, number>;
  for (const c of checks) summary[c.status]++;
  return json({ checkedAt: new Date().toISOString(), summary, checks }, 200, { 'Cache-Control': 'no-store' });
});

export const getChecklist = handler(async (req) => {
  await superAdmin(req);
  return json({ items: READINESS_CHECKLIST, ticks: await loadTicks() });
});

/** Body: { id, done, note? } — ticks one manual item. */
export const updateChecklist = handler(async (req) => {
  const me = await superAdmin(req);
  const b = await body(req);
  const item = READINESS_CHECKLIST.find((i) => i.id === b.id);
  if (!item) throw new HttpError(400, 'Unknown checklist item');
  if (item.check) throw new HttpError(400, 'This item is checked automatically');
  const ticks = await loadTicks();
  ticks[item.id] = {
    done: !!b.done, by: me.id, byName: me.name, at: new Date().toISOString(),
    ...(typeof b.note === 'string' && b.note.trim() ? { note: b.note.trim().slice(0, 500) } : {}),
  };
  await prisma.siteConfig.upsert({
    where: { key: CHECKLIST_KEY },
    create: { key: CHECKLIST_KEY, value: ticks, updatedBy: me.id },
    update: { value: ticks, updatedBy: me.id },
  });
  annotateAudit({
    action: 'UPDATE', module: 'system', entity: 'ReadinessChecklist', entityId: item.id,
    summary: `${b.done ? 'Ticked' : 'Unticked'} readiness item “${item.label}”`,
  });
  return json({ ticks });
});
