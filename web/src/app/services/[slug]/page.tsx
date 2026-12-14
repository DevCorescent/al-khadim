import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { prisma } from '@/lib/prisma';
import JsonLd from '@/components/seo/JsonLd';
import { pageMetadata } from '@/server/seo/metadata';
import { getSeoSettings } from '@/server/seo/settings';
import { breadcrumbLd, serviceLd } from '@/server/seo/jsonld';
import { normalizeDoc } from '@/lib/pageBuilder/doc';
import { getWebsiteContent } from '@/server/siteContent';
import PublicPage from '@/components/pageBuilder/PublicPage';

// Service pages are edited live in the page builder, so always render from the database.
export const dynamic = 'force-dynamic';

const load = cache(async (slug: string) => {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const page = await prisma.page.findUnique({ where: { slug }, select: { title: true, slug: true, status: true, published: true } }).catch(() => null);
  if (!page || page.status !== 'published' || !page.published) return null;
  const doc = normalizeDoc(page.published);
  if (doc.settings.kind !== 'service') return null;
  return { ...page, doc };
});

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const page = await load(params.slug);
  if (!page) return {};
  const { seo, settings } = page.doc;
  return pageMetadata({
    title: seo.title || settings.service.title || page.title,
    description: seo.description || settings.service.summary || settings.service.tagline,
    keywords: seo.keywords,
    image: seo.ogImage || settings.service.image,
    cardEyebrow: settings.service.category || 'Service',
    path: `/services/${page.slug}`,
    canonical: seo.canonical || undefined,
    noindex: seo.noindex,
  });
}

export default async function ServicePage({ params }: { params: { slug: string } }) {
  const page = await load(params.slug);
  if (!page) notFound();
  const [site, seo] = await Promise.all([getWebsiteContent(), getSeoSettings()]);
  const svc = page.doc.settings.service;
  const name = svc.title || page.title;
  const path = `/services/${page.slug}`;
  return (
    <>
      <JsonLd data={[
        breadcrumbLd(seo, [{ name: 'Services', path: '/services' }, { name, path }]),
        serviceLd(seo, { name, description: page.doc.seo.description || svc.summary || svc.tagline || name, path, image: svc.image || page.doc.seo.ogImage, category: svc.category }),
      ]} />
      <PublicPage doc={page.doc} site={site} slug={page.slug} />
    </>
  );
}
