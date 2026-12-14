import { prisma } from '@/lib/prisma';
import { mediaUrl } from '@/lib/mediaUrl';
import { normalizeFooter } from '@/lib/homepage/config';
import { normalizeSeoSettings, type SeoSettings } from '@/lib/seo/settings';

export const SEO_SETTINGS_KEY = 'seo';
const CACHE_MS = 60_000;

const g = globalThis as unknown as { __seoCache?: { value: SeoSettings; at: number } | null };

/**
 * Site-wide SEO settings, read from SiteConfig "seo" (cached for a minute).
 * Business contact details left empty fall back to the website footer, so the
 * structured data is useful before anyone opens the SEO settings page.
 * A database error degrades to the defaults, never a failed page render.
 */
export async function getSeoSettings(): Promise<SeoSettings> {
  const c = g.__seoCache;
  if (c && Date.now() - c.at < CACHE_MS) return c.value;
  let raw: any = null;
  let footer: any = null;
  try {
    const rows = await prisma.siteConfig.findMany({ where: { key: { in: [SEO_SETTINGS_KEY, 'footer'] } } });
    raw = rows.find(r => r.key === SEO_SETTINGS_KEY)?.value ?? null;
    footer = rows.find(r => r.key === 'footer')?.value ?? null;
  } catch (err: any) {
    console.error('[seo] settings unavailable, using defaults:', err?.message);
  }
  const value = withFooterFallbacks(normalizeSeoSettings(raw), footer);
  g.__seoCache = { value, at: Date.now() };
  return value;
}

export function invalidateSeoSettings() {
  g.__seoCache = null;
}

function withFooterFallbacks(s: SeoSettings, rawFooter: unknown): SeoSettings {
  let f: ReturnType<typeof normalizeFooter>;
  try { f = normalizeFooter(rawFooter); } catch { return s; }
  const socials = Object.entries(f.socials || {})
    .filter(([k, v]) => k !== 'whatsapp' && typeof v === 'string' && /^https?:\/\//i.test(v))
    .map(([, v]) => v as string);
  return {
    ...s,
    socialProfiles: s.socialProfiles.length ? s.socialProfiles : socials,
    business: {
      ...s.business,
      // Ignore placeholder numbers such as "+971 4 XXX XXXX".
      phone: s.business.phone || (f.phone && !/x{2,}/i.test(f.phone) ? f.phone : ''),
      email: s.business.email || f.email || '',
      streetAddress: s.business.streetAddress || (f.address && f.address !== 'United Arab Emirates' ? f.address : ''),
    },
  };
}

/** The public origin, without a trailing slash. */
export function siteOrigin(s?: Pick<SeoSettings, 'siteUrl'> | null): string {
  return (s?.siteUrl || process.env.NEXT_PUBLIC_SITE_URL || process.env.WEB_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

/** Absolute URL for a path or stored media value ('' stays ''). */
export function absoluteUrl(origin: string, value?: string | null): string {
  const v = mediaUrl(value);
  if (!v) return '';
  if (/^https?:\/\//i.test(v) || v.startsWith('data:')) return v;
  return `${origin}${v.startsWith('/') ? '' : '/'}${v}`;
}

/** Dynamic brand Open Graph card (src/app/og/route.tsx). */
export function ogCardUrl(title: string, opts: { eyebrow?: string; subtitle?: string } = {}): string {
  const p = new URLSearchParams({ title: title.slice(0, 120) });
  if (opts.eyebrow) p.set('eyebrow', opts.eyebrow.slice(0, 40));
  if (opts.subtitle) p.set('subtitle', opts.subtitle.slice(0, 160));
  return `/og?${p.toString()}`;
}
