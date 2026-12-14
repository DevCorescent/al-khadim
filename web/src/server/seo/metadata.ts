import type { Metadata } from 'next';
import { clip } from '@/lib/seo/settings';
import { absoluteUrl, getSeoSettings, ogCardUrl, siteOrigin } from './settings';

export interface PageSeoInput {
  /** Page title without the site suffix (the root layout's template adds it). */
  title: string;
  /** Use the title as-is (no "| Al Khadim" suffix). */
  absoluteTitle?: boolean;
  description?: string;
  /** Root-relative path of the page, e.g. /careers. Used for the canonical URL. */
  path: string;
  /** Explicit canonical (absolute or root-relative) overriding `path`. */
  canonical?: string;
  keywords?: string;
  /** Custom share image; falls back to a generated brand card. */
  image?: string;
  /** Eyebrow text on the generated card ("Careers", "Service" …). */
  cardEyebrow?: string;
  /** Skip `images` so a file-based opengraph-image.tsx in the segment wins. */
  fileImage?: boolean;
  noindex?: boolean;
  type?: 'website' | 'article';
}

/**
 * Complete metadata for a public page: description, keywords, canonical URL,
 * robots, Open Graph and Twitter card. Every public route goes through this,
 * so share previews and canonicals stay consistent.
 */
export async function pageMetadata(input: PageSeoInput): Promise<Metadata> {
  const s = await getSeoSettings();
  const origin = siteOrigin(s);
  // A title that already names the site (e.g. "… | Al Khadim") must not get the suffix twice.
  if (!input.absoluteTitle && s.titleSuffix && new RegExp(`[|–—-]\\s*${s.titleSuffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s+LLC)?\\s*$`, 'i').test(input.title)) {
    input = { ...input, absoluteTitle: true };
  }
  const description = clip(input.description || s.defaultDescription, 200);
  const shareTitle = input.absoluteTitle || !s.titleSuffix ? input.title : `${input.title} | ${s.titleSuffix}`;
  const image = absoluteUrl(origin, input.image)
    || absoluteUrl(origin, s.defaultOgImage && !input.cardEyebrow ? s.defaultOgImage : '')
    || `${origin}${ogCardUrl(input.title, { eyebrow: input.cardEyebrow, subtitle: clip(description, 110) })}`;
  const images = input.fileImage ? undefined : [{ url: image, width: 1200, height: 630, alt: input.title }];
  const canonical = input.canonical || input.path;
  return {
    title: input.absoluteTitle ? { absolute: input.title } : input.title,
    description,
    keywords: input.keywords || s.keywords || undefined,
    alternates: { canonical },
    robots: input.noindex
      ? { index: false, follow: true }
      : { index: true, follow: true, googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1, 'max-video-preview': -1 } },
    openGraph: {
      type: input.type || 'website',
      url: input.path,
      siteName: s.siteName,
      locale: 'en_AE',
      title: shareTitle,
      description,
      ...(images ? { images } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title: shareTitle,
      description,
      ...(images ? { images: [image] } : {}),
      ...(s.twitterHandle ? { site: s.twitterHandle } : {}),
    },
  };
}

/** For pages that must never be indexed (portals, previews, sign-in). */
export const NOINDEX: Metadata = { robots: { index: false, follow: false, nocache: true } };
