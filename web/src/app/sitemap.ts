import type { MetadataRoute } from 'next';
import { prisma } from '@/lib/prisma';
import { normalizeDoc } from '@/lib/pageBuilder/doc';
import { pagePath } from '@/lib/pageBuilder/types';
import { STATIC_PAGES } from '@/lib/seo/staticPages';
import { getSeoSettings, siteOrigin } from '@/server/seo/settings';

// Rebuilt from the database at most every 30 minutes.
export const revalidate = 1800;

/** /sitemap.xml — fixed pages, published page-builder pages and services, open jobs. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const s = await getSeoSettings();
  const origin = siteOrigin(s);
  const now = new Date();
  const out = new Map<string, MetadataRoute.Sitemap[number]>();
  const add = (path: string, e: Omit<MetadataRoute.Sitemap[number], 'url'>) => out.set(path, { url: `${origin}${path}`, ...e });

  add('/', { lastModified: now, changeFrequency: 'weekly', priority: 1 });
  for (const p of Object.values(STATIC_PAGES)) {
    if (p.path === '/candidates' && !s.indexCandidateProfiles) continue;
    add(p.path, { lastModified: now, changeFrequency: p.changeFrequency, priority: p.priority });
  }

  try {
    const pages = await prisma.page.findMany({ where: { status: 'published' }, select: { slug: true, published: true, publishedAt: true, updatedAt: true } });
    for (const p of pages) {
      if (!p.published) continue;
      const doc = normalizeDoc(p.published);
      if (doc.seo.noindex || (doc.seo.canonical && !doc.seo.canonical.startsWith('/') && !doc.seo.canonical.startsWith(origin))) continue;
      const kind = doc.settings.kind;
      add(pagePath(p.slug, kind), {
        lastModified: p.publishedAt || p.updatedAt,
        changeFrequency: 'monthly',
        priority: kind === 'service' ? 0.8 : kind === 'servicesIndex' ? 0.8 : 0.6,
      });
    }
  } catch { /* pages table unavailable */ }

  try {
    const jobs = await prisma.job.findMany({
      where: { status: 'OPEN', isPublished: true, OR: [{ deadline: null }, { deadline: { gte: now } }] },
      select: { id: true, updatedAt: true },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    for (const j of jobs) add(`/careers/${j.id}`, { lastModified: j.updatedAt, changeFrequency: 'daily', priority: 0.8 });
  } catch { /* jobs unavailable */ }

  return [...out.values()];
}
