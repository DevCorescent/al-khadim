import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Toaster } from 'react-hot-toast';
import Providers from '@/components/Providers';
import MobileBottomNav from '@/components/MobileBottomNav';
import PublicAIWidget from '@/components/PublicAIWidget';
import PublicSiteExtras from '@/components/seo/PublicSiteExtras';
import { absoluteUrl, getSeoSettings, ogCardUrl, siteOrigin } from '@/server/seo/settings';

/**
 * Site-wide defaults (Admin → Settings → SEO). Pages refine these with
 * pageMetadata() from src/server/seo/metadata.ts; the title template adds the
 * site suffix to every page title.
 */
export async function generateMetadata(): Promise<Metadata> {
  const s = await getSeoSettings();
  const origin = siteOrigin(s);
  return {
    metadataBase: new URL(origin),
    title: { default: s.defaultTitle, template: s.titleSuffix ? `%s | ${s.titleSuffix}` : '%s' },
    description: s.defaultDescription,
    keywords: s.keywords || undefined,
    applicationName: s.siteName,
    authors: [{ name: s.business.legalName, url: origin }],
    creator: s.business.legalName,
    publisher: s.business.legalName,
    openGraph: {
      type: 'website',
      siteName: s.siteName,
      locale: 'en_AE',
      title: s.defaultTitle,
      description: s.defaultDescription,
      images: [{ url: absoluteUrl(origin, s.defaultOgImage) || `${origin}${ogCardUrl(s.defaultTitle)}`, width: 1200, height: 630, alt: s.siteName }],
    },
    twitter: {
      card: 'summary_large_image',
      title: s.defaultTitle,
      description: s.defaultDescription,
      ...(s.twitterHandle ? { site: s.twitterHandle } : {}),
    },
    verification: {
      google: s.verification.google || undefined,
      yandex: s.verification.yandex || undefined,
      other: s.verification.bing ? { 'msvalidate.01': s.verification.bing } : undefined,
    },
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;600;700;800&display=swap" rel="stylesheet" />
        <meta name="theme-color" content="#102638" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
      </head>
      <body className="pb-[88px] lg:pb-0">
        <Providers>
          {children}
          <MobileBottomNav />
          <PublicAIWidget />
          <PublicSiteExtras />
          <Toaster
            position="top-center"
            toastOptions={{
              duration: 3500,
              style: { fontFamily: 'Plus Jakarta Sans, sans-serif', fontSize: '14px', fontWeight: 500 },
            }}
          />
        </Providers>
      </body>
    </html>
  );
}
