import type { Metadata } from 'next';
import JsonLd from '@/components/seo/JsonLd';
import { STATIC_PAGES } from '@/lib/seo/staticPages';
import { pageMetadata } from '@/server/seo/metadata';
import { getSeoSettings } from '@/server/seo/settings';
import { breadcrumbLd } from '@/server/seo/jsonld';

const SEO = STATIC_PAGES.candidates;

// The page itself is a client component; metadata and breadcrumbs live here.
export const revalidate = 3600;

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSeoSettings();
  return pageMetadata({ title: SEO.title, description: SEO.description, keywords: SEO.keywords, path: SEO.path, cardEyebrow: SEO.eyebrow, noindex: !s.indexCandidateProfiles });
}

export default async function Layout({ children }: { children: React.ReactNode }) {
  const s = await getSeoSettings();
  return (
    <>
      <JsonLd data={breadcrumbLd(s, [{ name: SEO.name, path: SEO.path }])} />
      {children}
    </>
  );
}
