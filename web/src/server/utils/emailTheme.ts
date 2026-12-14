import { prisma } from '@/lib/prisma';
import { normalizeEmailTheme, type EmailTheme } from '@/lib/email/theme';

export const EMAIL_THEME_KEY = 'emailTheme';
const CACHE_MS = 30_000;
// On globalThis so invalidateEmailThemeCache() (theme save) reaches every route bundle.
const gTheme = globalThis as unknown as { __akEmailTheme?: { cache: { theme: EmailTheme; at: number } | null } };
const T = gTheme.__akEmailTheme ?? (gTheme.__akEmailTheme = { cache: null });

/** The brand theme emails are rendered with (SiteConfig "emailTheme"), cached briefly. */
export async function getEmailTheme(): Promise<EmailTheme> {
  if (T.cache && Date.now() - T.cache.at < CACHE_MS) return T.cache.theme;
  let raw: any = null;
  try {
    raw = (await prisma.siteConfig.findUnique({ where: { key: EMAIL_THEME_KEY } }))?.value;
  } catch (err: any) {
    console.error('[emailTheme] could not load, using defaults:', err.message);
  }
  const theme = normalizeEmailTheme(raw);
  T.cache = { theme, at: Date.now() };
  return theme;
}

export function invalidateEmailThemeCache() {
  T.cache = null;
}

/** Origin for absolute image URLs in emails (logo, uploads). */
export function emailAssetBase() {
  return (process.env.WEB_URL || process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/+$/, '');
}
