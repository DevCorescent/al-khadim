import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { cache } from 'react';
import { prisma } from '@/lib/prisma';
import JsonLd from '@/components/seo/JsonLd';
import { pageMetadata } from '@/server/seo/metadata';
import { getSeoSettings } from '@/server/seo/settings';
import { breadcrumbLd } from '@/server/seo/jsonld';
import { normalizeDoc } from '@/lib/pageBuilder/doc';
import { getWebsiteContent } from '@/server/siteContent';
import PublicPage from '@/components/pageBuilder/PublicPage';

// Pages are edited live from the page builder, so always render from the database.
export const dynamic = 'force-dynamic';

const load = cache(async (slug: string) => {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const page = await prisma.page.findUnique({ where: { slug }, select: { title: true, slug: true, status: true, published: true } }).catch(() => null);
  if (!page || page.status !== 'published' || !page.published) return null;
  return { ...page, doc: normalizeDoc(page.published) };
});

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const page = await load(params.slug);
  if (!page) return { title: 'Page not found' }; // the 404 response itself carries noindex
  const seo = page.doc.seo;
  return pageMetadata({
    title: seo.title || page.title,
    description: seo.description,
    keywords: seo.keywords,
    image: seo.ogImage,
    path: `/${page.slug}`,
    canonical: seo.canonical || undefined,
    noindex: seo.noindex,
  });
}

export default async function BuilderPage({ params }: { params: { slug: string } }) {
  const page = await load(params.slug);
  if (!page) notFound();
  // Service pages and the services overview have their own addresses.
  if (page.doc.settings.kind === 'service') permanentRedirect(`/services/${page.slug}`);
  if (page.doc.settings.kind === 'servicesIndex') permanentRedirect('/services');
  const [site, seo] = await Promise.all([getWebsiteContent(), getSeoSettings()]);
  return (
    <>
      <JsonLd data={breadcrumbLd(seo, [{ name: page.title, path: `/${page.slug}` }])} />
      <PublicPage doc={page.doc} site={site} slug={page.slug} />
    </>
  );
}
