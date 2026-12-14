/**
 * Audit log settings (SiteConfig key "audit.settings") and retention cleanup.
 * The cleanup runs every 6 hours from the in-process scheduler started in
 * src/instrumentation.ts, and on demand from the audit log page.
 */
import { prisma } from '@/lib/prisma';
import { auditEvent, flushAudit } from './logger';
import { cleanupRefreshTokens } from '../sessions';

export const AUDIT_SETTINGS_KEY = 'audit.settings';
export const DEFAULT_RETENTION_DAYS = 365;
const MIN_RETENTION_DAYS = 30;
const MAX_RETENTION_DAYS = 3650;

export interface AuditSettings { retentionDays: number }

export async function getAuditSettings(): Promise<AuditSettings> {
  try {
    const row = await prisma.siteConfig.findUnique({ where: { key: AUDIT_SETTINGS_KEY } });
    const v = (row?.value || {}) as any;
    const days = Number(v.retentionDays);
    return { retentionDays: Number.isFinite(days) && days > 0 ? clampRetention(days) : DEFAULT_RETENTION_DAYS };
  } catch {
    return { retentionDays: DEFAULT_RETENTION_DAYS };
  }
}

export const clampRetention = (d: number) => Math.min(MAX_RETENTION_DAYS, Math.max(MIN_RETENTION_DAYS, Math.round(d)));

export async function saveAuditSettings(s: AuditSettings, updatedBy?: string): Promise<AuditSettings> {
  const value = { retentionDays: clampRetention(s.retentionDays) };
  await prisma.siteConfig.upsert({
    where: { key: AUDIT_SETTINGS_KEY },
    create: { key: AUDIT_SETTINGS_KEY, value, updatedBy },
    update: { value, updatedBy },
  });
  return value;
}

const g = globalThis as unknown as { __auditMaintTimer?: ReturnType<typeof setInterval> | null; __auditLastCleanup?: { at: number; deleted: number } };

export const lastAuditCleanup = () => g.__auditLastCleanup || null;

/** Deletes entries older than the retention period. Returns the number removed. */
export async function cleanupAuditLogs(): Promise<number> {
  const { retentionDays } = await getAuditSettings();
  const cutoff = new Date(Date.now() - retentionDays * 86_400_000);
  let deleted = 0;
  // Delete in chunks so a first run over a big table doesn't hold one huge transaction.
  for (let i = 0; i < 100; i++) {
    const n = await prisma.$executeRaw`DELETE FROM "audit_logs" WHERE "id" IN (SELECT "id" FROM "audit_logs" WHERE "createdAt" < ${cutoff} LIMIT 5000)`;
    deleted += Number(n) || 0;
    if (!n || n < 5000) break;
  }
  g.__auditLastCleanup = { at: Date.now(), deleted };
  if (deleted > 0) {
    auditEvent({
      action: 'AUDIT_RETENTION', module: 'system', severity: 'info',
      summary: `Removed ${deleted} audit entr${deleted === 1 ? 'y' : 'ies'} older than ${retentionDays} days`,
      actor: { type: 'system', id: 'audit-retention', name: 'Audit retention' },
      details: { retentionDays, cutoff: cutoff.toISOString(), deleted },
    });
  }
  return deleted;
}

const CLEANUP_MS = 6 * 60 * 60_000;

export function startAuditMaintenance(): void {
  if (g.__auditMaintTimer) return;
  const run = () => {
    cleanupAuditLogs().catch((e) => console.warn('[audit] retention cleanup failed:', e?.message || e));
    // Expired login sessions, and revoked ones older than 30 days (src/server/sessions.ts).
    cleanupRefreshTokens().catch((e) => console.warn('[sessions] cleanup failed:', e?.message || e));
  };
  const timer = setInterval(run, CLEANUP_MS);
  timer.unref?.();
  g.__auditMaintTimer = timer;
  const first = setTimeout(run, 2 * 60_000);
  first.unref?.();
  const flush = setInterval(() => { void flushAudit(); }, 10_000);
  flush.unref?.();
}

export const auditMaintenanceRunning = () => !!g.__auditMaintTimer;
