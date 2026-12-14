const isProd = process.env.NODE_ENV === 'production';

// Full Content-Security-Policy, sent as Report-Only: violations are reported in the browser
// console without blocking anything, so it can be tightened safely before enforcing it.
// (Next.js inlines bootstrap scripts, and page-builder/email content embeds third-party
// media, hence 'unsafe-inline' and the https: allowances.)
const cspReportOnly = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? '' : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "connect-src 'self' https:" + (isProd ? '' : ' ws: http://localhost:*'),
  "frame-src 'self' blob: https:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

// The enforced part only contains directives that can't break the app.
const cspEnforced = "frame-ancestors 'self'; object-src 'none'; base-uri 'self'";

const securityHeaders = [
  { key: 'Content-Security-Policy', value: cspEnforced },
  { key: 'Content-Security-Policy-Report-Only', value: cspReportOnly },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()' },
  { key: 'X-DNS-Prefetch-Control', value: 'on' },
  // Browsers ignore HSTS over plain http, so this is inert on localhost.
  ...(isProd ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }] : []),
];

// Remote hosts next/image may optimise. Uploads (local or Cloudflare R2) are served from this
// app's own /api routes, so they need no entry. Defaults: images.unsplash.com (stock photos on
// /services and the homepage defaults). Add more with NEXT_PUBLIC_IMAGE_HOSTS, a comma-separated
// list of hostnames (wildcards like *.r2.dev allowed), e.g. a public R2 / CDN domain. R2_PUBLIC_HOST
// (or a full R2_PUBLIC_URL) is added too when set. In development with no env set, any https host
// is allowed so local content keeps working; production only allows the list.
const DEFAULT_IMAGE_HOSTS = ['images.unsplash.com'];
function hostOf(value) {
  const v = String(value || '').trim();
  if (!v) return '';
  try { return v.includes('://') ? new URL(v).hostname : v.replace(/\/.*$/, ''); } catch { return ''; }
}
const extraImageHosts = [
  ...String(process.env.NEXT_PUBLIC_IMAGE_HOSTS || '').split(','),
  process.env.R2_PUBLIC_HOST,
  process.env.R2_PUBLIC_URL,
].map(hostOf).filter(Boolean);
const imageHosts = Array.from(new Set([...DEFAULT_IMAGE_HOSTS, ...extraImageHosts]));
const allowAnyImageHost = !isProd && extraImageHosts.length === 0;
const imageRemotePatterns = [
  ...(isProd ? [] : [{ protocol: 'http', hostname: 'localhost' }]),
  ...(allowAnyImageHost
    ? [{ protocol: 'https', hostname: '**' }]
    : imageHosts.map((hostname) => ({ protocol: 'https', hostname }))),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Standalone output is only for the Docker image (web/Dockerfile sets NEXT_STANDALONE=1
  // and runs node server.js). The pm2 deployment runs `next start`, which Next refuses
  // to pair with standalone output.
  output: process.env.NEXT_STANDALONE === '1' ? 'standalone' : undefined,
  poweredByHeader: false,
  // gzip responses from `next start` / the standalone server (on by default; explicit here
  // so it isn't switched off by accident — disable only if a proxy already compresses).
  compress: true,
  // Lets a second server (e.g. the API test server) run beside `npm run dev` without sharing .next
  distDir: process.env.NEXT_DIST_DIR || '.next',
  images: {
    remotePatterns: imageRemotePatterns,
  },
  env: {
    // The backend now lives in this app (src/app/api), so the API origin is the app itself.
    // Empty = same origin (requests go to relative /api/...), which works on any domain.
    // This value is inlined into the browser bundle at build time, so never default it to localhost.
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || '',
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // API responses are per-user and must never be cached by shared caches.
      { source: '/api/:path*', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
    ];
  },
  experimental: {
    // Import only the icons/functions actually used from these barrel-file packages
    // (smaller bundles and much faster dev compiles of each admin page).
    optimizePackageImports: ['lucide-react', 'date-fns', 'framer-motion', 'recharts', '@radix-ui/react-dropdown-menu', '@radix-ui/react-select', '@radix-ui/react-dialog', '@radix-ui/react-tabs', '@radix-ui/react-tooltip'],
    // Runs src/instrumentation.ts on server start (starts the email scheduler).
    instrumentationHook: true,
    // Server-only libraries that must be required at runtime rather than bundled.
    serverComponentsExternalPackages: ['pdf-parse', 'mammoth', 'nodemailer', 'openai', 'imapflow', 'mailparser'],
  },
};

module.exports = nextConfig;
