import { NextResponse, type NextRequest } from 'next/server';

/**
 * Staff, portal, sign-in and preview pages must never appear in search
 * results. Their layouts are client components (no metadata export), so the
 * noindex is sent as an X-Robots-Tag header here. robots.txt also disallows
 * them; the header covers links crawlers find elsewhere.
 */
export function middleware(_req: NextRequest) {
  const res = NextResponse.next();
  res.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  return res;
}

export const config = {
  matcher: [
    '/admin', '/admin/:path*',
    '/mail', '/mail/:path*',
    '/candidate', '/candidate/:path*',
    '/company', '/company/:path*',
    '/employee', '/employee/:path*',
    '/page-preview/:path*',
    '/login',
    '/unsubscribe',
  ],
};
