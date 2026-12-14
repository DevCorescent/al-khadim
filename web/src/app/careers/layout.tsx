import type { Metadata } from 'next';
import { STATIC_PAGES } from '@/lib/seo/staticPages';
import { pageMetadata } from '@/server/seo/metadata';

const SEO = STATIC_PAGES.careers;

// Metadata for /careers (job pages override it).
export const revalidate = 3600;

export function generateMetadata(): Promise<Metadata> {
  return pageMetadata({ title: SEO.title, description: SEO.description, keywords: SEO.keywords, path: SEO.path, cardEyebrow: SEO.eyebrow });
}

// Breadcrumbs are rendered by the pages (the list and each job have their own trail).
export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
