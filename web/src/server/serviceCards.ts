/**
 * Published service pages, as cards: the data behind /services, the "Service
 * cards" page-builder element and "related services" on each service page.
 */
import { prisma } from '@/lib/prisma';
import { mediaUrl } from '@/lib/mediaUrl';
import { normalizeDoc } from '@/lib/pageBuilder/doc';

export interface PublicServiceCard {
  slug: string;
  href: string;
  title: string;
  tagline: string;
  summary: string;
  icon: string;
  image: string;
  category: string;
  highlights: string[];
  badge: string;
  accent: string;
  featured: boolean;
  order: number;
}

export async function listServiceCards(): Promise<PublicServiceCard[]> {
  const pages = await prisma.page.findMany({
    where: { status: 'published' },
    select: { slug: true, title: true, published: true },
  }).catch(() => []);
  const cards: PublicServiceCard[] = [];
  for (const p of pages) {
    if (!p.published) continue;
    const doc = normalizeDoc(p.published);
    if (doc.settings.kind !== 'service') continue;
    const s = doc.settings.service;
    if (!s.listed) continue;
    cards.push({
      slug: p.slug,
      href: `/services/${p.slug}`,
      title: s.title || p.title,
      tagline: s.tagline,
      summary: s.summary || doc.seo.description || '',
      icon: s.icon || 'Briefcase',
      image: mediaUrl(s.image) || mediaUrl(doc.seo.ogImage) || '',
      category: s.category,
      highlights: s.highlights.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 6),
      badge: s.badge,
      accent: s.accent,
      featured: s.featured,
      order: s.order,
    });
  }
  return cards.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}
