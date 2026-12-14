/**
 * Super-Admin-controlled recruitment rules (SiteConfig key "recruitment").
 * Read on every company response, so it is cached briefly and invalidated on save.
 */
import { prisma } from '@/lib/prisma';

export interface RecruitmentSettings {
  /** Once a company shortlists a candidate, it can no longer move them to "interview requested". */
  lockShortlisted: boolean;
}

export const RECRUITMENT_DEFAULTS: RecruitmentSettings = { lockShortlisted: true };

const CACHE_MS = 30_000;
// On globalThis so invalidateRecruitmentSettings() (settings save) reaches every route bundle.
const gRec = globalThis as unknown as { __akRecruitment?: { cache: RecruitmentSettings | undefined; at: number } };
const R = gRec.__akRecruitment ?? (gRec.__akRecruitment = { cache: undefined, at: 0 });

export async function getRecruitmentSettings(): Promise<RecruitmentSettings> {
  if (R.cache && Date.now() - R.at < CACHE_MS) return R.cache;
  const row = await prisma.siteConfig.findUnique({ where: { key: 'recruitment' } });
  R.cache = { ...RECRUITMENT_DEFAULTS, ...((row?.value as any) || {}) };
  R.at = Date.now();
  return R.cache!;
}

export function invalidateRecruitmentSettings() {
  R.cache = undefined;
  R.at = 0;
}

/** Whether the company may still request an interview for a share in this status. */
export async function interviewLocked(status: string): Promise<boolean> {
  return status === 'SHORTLISTED' && (await getRecruitmentSettings()).lockShortlisted;
}
