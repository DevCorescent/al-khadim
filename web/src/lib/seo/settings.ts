/**
 * Site-wide SEO, structured-data and tracking settings (SiteConfig key "seo").
 * Plain TypeScript: shared by the server (metadata, JSON-LD, audit) and the
 * admin settings page. Every field is optional in storage; normalizeSeoSettings
 * fills the gaps so callers can rely on the full shape.
 */

export interface OpeningHours {
  days: string[];   // schema.org day codes: Mo Tu We Th Fr Sa Su
  opens: string;    // "09:00"
  closes: string;   // "18:00"
}

export interface SeoSettings {
  /** Canonical origin, e.g. https://www.alkhadim.ae. Empty = NEXT_PUBLIC_SITE_URL / WEB_URL. */
  siteUrl: string;
  siteName: string;
  /** Appended to page titles: "%s | <titleSuffix>". */
  titleSuffix: string;
  defaultTitle: string;
  defaultDescription: string;
  keywords: string;
  defaultOgImage: string;
  twitterHandle: string;
  /** Profile URLs (LinkedIn, Instagram …) — schema.org sameAs. */
  socialProfiles: string[];
  /** Index public candidate profiles? Off by default: they describe private people. */
  indexCandidateProfiles: boolean;
  business: {
    legalName: string;
    /** schema.org type for the local business entity. */
    type: 'EmploymentAgency' | 'ProfessionalService' | 'LocalBusiness';
    logo: string;
    phone: string;
    email: string;
    streetAddress: string;
    locality: string;
    region: string;
    postalCode: string;
    country: string;      // ISO alpha-2, e.g. AE
    latitude: string;
    longitude: string;
    foundingDate: string; // "2017"
    priceRange: string;
    areaServed: string;   // comma-separated
    openingHours: OpeningHours[];
  };
  verification: { google: string; bing: string; yandex: string };
  tracking: {
    ga4Id: string;
    gtmId: string;
    metaPixelId: string;
  };
  consent: {
    /** Show the banner (third-party tags load only after "Accept"). */
    enabled: boolean;
    message: string;
    policyUrl: string;
  };
  analytics: {
    /** First-party, cookie-less page-view analytics. */
    enabled: boolean;
  };
}

export const DEFAULT_SEO_SETTINGS: SeoSettings = {
  siteUrl: '',
  siteName: 'Al Khadim',
  titleSuffix: 'Al Khadim',
  defaultTitle: 'Al Khadim LLC — HR & Recruitment Consultancy in the UAE',
  defaultDescription:
    'Al Khadim LLC is a UAE HR consultancy offering placement, recruitment, manpower outsourcing and management consultancy services since 2017.',
  keywords: 'HR consultancy UAE, recruitment agency Dubai, manpower outsourcing UAE, placement services UAE, jobs in UAE',
  defaultOgImage: '',
  twitterHandle: '',
  socialProfiles: [],
  indexCandidateProfiles: false,
  business: {
    legalName: 'Al Khadim LLC',
    type: 'EmploymentAgency',
    logo: '/brand/logo-512.png',
    phone: '',
    email: '',
    streetAddress: '',
    locality: 'Sharjah',
    region: 'Sharjah',
    postalCode: '',
    country: 'AE',
    latitude: '',
    longitude: '',
    foundingDate: '2017',
    priceRange: '',
    areaServed: 'United Arab Emirates, GCC',
    openingHours: [{ days: ['Mo', 'Tu', 'We', 'Th', 'Fr'], opens: '09:00', closes: '18:00' }],
  },
  verification: { google: '', bing: '', yandex: '' },
  tracking: { ga4Id: '', gtmId: '', metaPixelId: '' },
  consent: {
    enabled: true,
    message: 'We use cookies for marketing and measurement tools. Our own visit statistics are anonymous and cookie-free.',
    policyUrl: '',
  },
  analytics: { enabled: true },
};

const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as any) : {});
const TYPES = ['EmploymentAgency', 'ProfessionalService', 'LocalBusiness'] as const;
const DAY_CODES = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

/** Valid tag ids only, so a typo can never inject markup into the page. */
export const TRACKING_PATTERNS = {
  ga4Id: /^G-[A-Z0-9]{4,20}$/,
  gtmId: /^GTM-[A-Z0-9]{4,12}$/,
  metaPixelId: /^\d{5,20}$/,
};

function cleanId(v: unknown, re: RegExp) {
  const s = str(v, 40).toUpperCase();
  return re.test(s) ? s : '';
}

/** Verification tokens are attribute values: keep them to safe characters. */
function cleanToken(v: unknown) {
  let s = str(v, 200);
  // Accept a pasted <meta … content="TOKEN"> tag as well as the bare token.
  const m = s.match(/content\s*=\s*["']([^"']+)["']/i);
  if (m) s = m[1];
  return s.replace(/[^A-Za-z0-9_\-=.:]/g, '').slice(0, 120);
}

export function normalizeSeoSettings(raw: unknown): SeoSettings {
  const r = obj(raw);
  const d = DEFAULT_SEO_SETTINGS;
  const b = obj(r.business);
  const v = obj(r.verification);
  const t = obj(r.tracking);
  const c = obj(r.consent);
  const a = obj(r.analytics);
  const hours = Array.isArray(b.openingHours) ? b.openingHours : d.business.openingHours;
  const siteUrl = str(r.siteUrl, 200).replace(/\/+$/, '');
  return {
    siteUrl: /^https?:\/\/[^\s/]+$/i.test(siteUrl) ? siteUrl : '',
    siteName: str(r.siteName, 80) || d.siteName,
    titleSuffix: 'titleSuffix' in r ? str(r.titleSuffix, 60) : d.titleSuffix,
    defaultTitle: str(r.defaultTitle, 120) || d.defaultTitle,
    defaultDescription: str(r.defaultDescription, 320) || d.defaultDescription,
    keywords: 'keywords' in r ? str(r.keywords, 500) : d.keywords,
    defaultOgImage: str(r.defaultOgImage, 500),
    twitterHandle: str(r.twitterHandle, 40).replace(/^@?/, r.twitterHandle ? '@' : '').replace(/^@$/, ''),
    socialProfiles: (Array.isArray(r.socialProfiles) ? r.socialProfiles : [])
      .map((u: unknown) => str(u, 300))
      .filter((u: string) => /^https?:\/\//i.test(u))
      .slice(0, 12),
    indexCandidateProfiles: r.indexCandidateProfiles === true,
    business: {
      legalName: str(b.legalName, 120) || d.business.legalName,
      type: (TYPES as readonly string[]).includes(b.type) ? b.type : d.business.type,
      logo: 'logo' in b ? str(b.logo, 500) : d.business.logo,
      phone: str(b.phone, 40),
      email: str(b.email, 120),
      streetAddress: str(b.streetAddress, 200),
      locality: 'locality' in b ? str(b.locality, 80) : d.business.locality,
      region: 'region' in b ? str(b.region, 80) : d.business.region,
      postalCode: str(b.postalCode, 20),
      country: (str(b.country, 2) || d.business.country).toUpperCase(),
      latitude: /^-?\d{1,3}(\.\d+)?$/.test(str(b.latitude, 20)) ? str(b.latitude, 20) : '',
      longitude: /^-?\d{1,3}(\.\d+)?$/.test(str(b.longitude, 20)) ? str(b.longitude, 20) : '',
      foundingDate: 'foundingDate' in b ? str(b.foundingDate, 10) : d.business.foundingDate,
      priceRange: str(b.priceRange, 20),
      areaServed: 'areaServed' in b ? str(b.areaServed, 300) : d.business.areaServed,
      openingHours: hours
        .map((h: any) => ({
          days: (Array.isArray(h?.days) ? h.days : []).filter((x: string) => DAY_CODES.includes(x)),
          opens: /^\d{2}:\d{2}$/.test(h?.opens) ? h.opens : '',
          closes: /^\d{2}:\d{2}$/.test(h?.closes) ? h.closes : '',
        }))
        .filter((h: OpeningHours) => h.days.length && h.opens && h.closes)
        .slice(0, 7),
    },
    verification: { google: cleanToken(v.google), bing: cleanToken(v.bing), yandex: cleanToken(v.yandex) },
    tracking: {
      ga4Id: cleanId(t.ga4Id, TRACKING_PATTERNS.ga4Id),
      gtmId: cleanId(t.gtmId, TRACKING_PATTERNS.gtmId),
      metaPixelId: cleanId(t.metaPixelId, TRACKING_PATTERNS.metaPixelId),
    },
    consent: {
      enabled: c.enabled !== false,
      message: str(c.message, 400) || d.consent.message,
      policyUrl: str(c.policyUrl, 300),
    },
    analytics: { enabled: a.enabled !== false },
  };
}

/** What the browser needs to load third-party tags (never the verification codes etc.). */
export interface PublicTrackingConfig {
  ga4Id: string;
  gtmId: string;
  metaPixelId: string;
  consentEnabled: boolean;
  consentMessage: string;
  policyUrl: string;
  analyticsEnabled: boolean;
}

export function publicTracking(s: SeoSettings): PublicTrackingConfig {
  return {
    ...s.tracking,
    consentEnabled: s.consent.enabled,
    consentMessage: s.consent.message,
    policyUrl: s.consent.policyUrl,
    analyticsEnabled: s.analytics.enabled,
  };
}

/* ─── Text helpers ────────────────────────────────────────────────────── */

/** Strip tags/entities and collapse whitespace (meta descriptions, JSON-LD). */
export function plainText(input: unknown): string {
  return String(input ?? '')
    .replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Cut at a word boundary and add an ellipsis. */
export function clip(input: string, max = 160): string {
  const s = plainText(input);
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const at = cut.lastIndexOf(' ');
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
}

/** Recommended lengths used by the editors' counters and the audit. */
export const SEO_LIMITS = {
  title: { min: 30, max: 60 },
  description: { min: 70, max: 160 },
};

export function lengthTone(len: number, kind: keyof typeof SEO_LIMITS): 'empty' | 'short' | 'good' | 'long' {
  const { min, max } = SEO_LIMITS[kind];
  if (!len) return 'empty';
  if (len < min) return 'short';
  if (len > max) return 'long';
  return 'good';
}
