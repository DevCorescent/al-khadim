import { ImageResponse } from 'next/og';
import type { NextRequest } from 'next/server';
import { OG_SIZE, OgCard } from '@/lib/seo/ogCard';

/**
 * Brand Open Graph card for any title: /og?title=…&eyebrow=…&subtitle=…
 * Used as the share image for pages without a custom one (see
 * src/server/seo/metadata.ts). Lives outside /api so crawlers that honour
 * robots.txt can still fetch it.
 */
export const runtime = 'edge';

const param = (req: NextRequest, k: string, max: number) => (req.nextUrl.searchParams.get(k) || '').slice(0, max);

export function GET(req: NextRequest) {
  const title = param(req, 'title', 120) || 'Al Khadim LLC';
  return new ImageResponse(
    <OgCard title={title} eyebrow={param(req, 'eyebrow', 40) || undefined} subtitle={param(req, 'subtitle', 160) || undefined} />,
    { ...OG_SIZE, headers: { 'Cache-Control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400' } },
  );
}
