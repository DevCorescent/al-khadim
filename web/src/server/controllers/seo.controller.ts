/**
 * SEO settings (SiteConfig "seo") and the SEO audit.
 *   GET  /api/seo/public    — tag ids + consent text for the public site (no auth)
 *   GET  /api/seo/settings  — settings.view
 *   PUT  /api/seo/settings  — settings.edit
 *   GET  /api/seo/audit     — settings.view
 */
import { prisma } from '@/lib/prisma';
import { handler, json, body, HttpError } from '@/server/http';
import { requirePermission } from '@/server/permissions';
import { normalizeSeoSettings, publicTracking } from '@/lib/seo/settings';
import { SEO_SETTINGS_KEY, getSeoSettings, invalidateSeoSettings, siteOrigin } from '@/server/seo/settings';
import { runSeoAudit } from '@/server/seo/audit';

export const getPublic = handler(async () => {
  const s = await getSeoSettings();
  return json(publicTracking(s), 200, { 'Cache-Control': 'public, max-age=300, stale-while-revalidate=600' });
});

export const getSettings = handler(async (req) => {
  await requirePermission(req, 'settings', 'view');
  let stored: any = null;
  try {
    stored = (await prisma.siteConfig.findUnique({ where: { key: SEO_SETTINGS_KEY } }))?.value ?? null;
  } catch { /* fall through to defaults */ }
  // `effective` includes the footer fallbacks the site actually uses.
  const effective = await getSeoSettings();
  return json({
    settings: normalizeSeoSettings(stored),
    effective,
    origin: siteOrigin(effective),
    envOrigin: (process.env.NEXT_PUBLIC_SITE_URL || process.env.WEB_URL || '').replace(/\/+$/, ''),
  });
});

export const updateSettings = handler(async (req) => {
  const user = await requirePermission(req, 'settings', 'edit');
  const raw = await body(req);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new HttpError(400, 'Settings must be a JSON object');
  if (JSON.stringify(raw).length > 50_000) throw new HttpError(413, 'Settings are too large');
  const value = normalizeSeoSettings(raw) as any;
  await prisma.siteConfig.upsert({
    where: { key: SEO_SETTINGS_KEY },
    create: { key: SEO_SETTINGS_KEY, value, updatedBy: user.id },
    update: { value, updatedBy: user.id },
  });
  invalidateSeoSettings();
  return json({ settings: value, effective: await getSeoSettings() });
});

export const audit = handler(async (req) => {
  await requirePermission(req, 'settings', 'view');
  return json(await runSeoAudit());
});
