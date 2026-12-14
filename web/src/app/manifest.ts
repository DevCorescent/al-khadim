import type { MetadataRoute } from 'next';
import { getSeoSettings } from '@/server/seo/settings';

export const revalidate = 3600;

/** /manifest.webmanifest — install metadata and icons in the brand colours. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const s = await getSeoSettings();
  return {
    name: s.business.legalName || s.siteName,
    short_name: s.siteName,
    description: s.defaultDescription,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#F7F3EA',
    theme_color: '#102638',
    categories: ['business', 'productivity'],
    icons: [
      { src: '/brand/logo-96.png', sizes: '96x96', type: 'image/png' },
      { src: '/brand/logo-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/brand/logo-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/brand/logo-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
