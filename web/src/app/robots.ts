import type { MetadataRoute } from 'next';
import { getSeoSettings, siteOrigin } from '@/server/seo/settings';

export const revalidate = 3600;

/** /robots.txt — the public site is crawlable; staff, portals, API and previews are not. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const s = await getSeoSettings();
  const origin = siteOrigin(s);
  const disallow = ['/admin', '/mail', '/api/', '/candidate/', '/company/', '/employee/', '/page-preview/', '/login', '/unsubscribe', '/*?preview=1'];
  if (!s.indexCandidateProfiles) disallow.push('/candidates/');
  return {
    rules: [{ userAgent: '*', allow: ['/', '/og'], disallow }],
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
