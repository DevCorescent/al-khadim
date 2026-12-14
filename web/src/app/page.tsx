import type { Metadata } from 'next';
import { cache } from 'react';
import HomeRenderer from '@/components/homepage/HomeRenderer';
import JsonLd from '@/components/seo/JsonLd';
import { getWebsiteContent } from '@/server/siteContent';
import { pageMetadata } from '@/server/seo/metadata';
import { getSeoSettings } from '@/server/seo/settings';
import { faqLd, organizationLd, websiteLd } from '@/server/seo/jsonld';

// Content is edited live from the Website Builder, so always render from the database.
export const dynamic = 'force-dynamic';

const load = cache(getWebsiteContent);

export async function generateMetadata({ searchParams }: { searchParams: Record<string, string> }): Promise<Metadata> {
  const { homepage } = await load();
  const { seo } = homepage;
  return pageMetadata({
    title: seo.title,
    absoluteTitle: true,
    description: seo.description,
    keywords: seo.keywords,
    image: seo.ogImage,
    path: '/',
    noindex: searchParams?.preview === '1',
  });
}

export default async function HomePage({ searchParams }: { searchParams: Record<string, string> }) {
  const [content, seo] = await Promise.all([load(), getSeoSettings()]);
  const faqs = content.homepage.sections
    .filter(s => s.type === 'faq' && s.enabled && Array.isArray(s.items))
    .flatMap(s => s.items as { question: string; answer: string }[]);
  return (
    <>
      <JsonLd data={[organizationLd(seo), websiteLd(seo), faqs.length ? faqLd(faqs) : null]} />
      <HomeRenderer initial={content} preview={searchParams?.preview === '1'} />
    </>
  );
}
