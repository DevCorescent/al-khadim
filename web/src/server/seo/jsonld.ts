/**
 * schema.org structured data (JSON-LD) builders for the public site.
 * Rendered with <JsonLd> (src/components/seo/JsonLd.tsx).
 */
import type { SeoSettings } from '@/lib/seo/settings';
import { clip, plainText } from '@/lib/seo/settings';
import { absoluteUrl, siteOrigin } from './settings';

type Thing = Record<string, any>;

const compact = <T extends Thing>(o: T): T => {
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (v === '' || v === undefined || v === null || (Array.isArray(v) && !v.length)) delete o[k];
  }
  return o;
};

const orgId = (origin: string) => `${origin}/#organization`;
const siteId = (origin: string) => `${origin}/#website`;

/** The company: Organization + EmploymentAgency/ProfessionalService (a LocalBusiness). */
export function organizationLd(s: SeoSettings): Thing {
  const origin = siteOrigin(s);
  const b = s.business;
  const logo = absoluteUrl(origin, b.logo) || `${origin}/brand/logo-512.png`;
  const address = compact({
    '@type': 'PostalAddress',
    streetAddress: b.streetAddress,
    addressLocality: b.locality,
    addressRegion: b.region,
    postalCode: b.postalCode,
    addressCountry: b.country || 'AE',
  });
  return compact({
    '@context': 'https://schema.org',
    '@type': ['Organization', b.type],
    '@id': orgId(origin),
    name: b.legalName || s.siteName,
    alternateName: s.siteName !== b.legalName ? s.siteName : '',
    url: `${origin}/`,
    logo: { '@type': 'ImageObject', url: logo },
    image: logo,
    description: s.defaultDescription,
    email: b.email,
    telephone: b.phone,
    foundingDate: b.foundingDate,
    priceRange: b.priceRange,
    address,
    geo: b.latitude && b.longitude ? { '@type': 'GeoCoordinates', latitude: Number(b.latitude), longitude: Number(b.longitude) } : '',
    areaServed: b.areaServed.split(',').map(x => x.trim()).filter(Boolean).map(name => ({ '@type': 'Place', name })),
    openingHoursSpecification: b.openingHours.map(h => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: h.days.map(d => `https://schema.org/${DAY_NAMES[d] || d}`),
      opens: h.opens,
      closes: h.closes,
    })),
    contactPoint: b.phone || b.email
      ? [compact({ '@type': 'ContactPoint', contactType: 'customer service', telephone: b.phone, email: b.email, areaServed: 'AE', availableLanguage: ['English', 'Arabic'] })]
      : '',
    sameAs: s.socialProfiles,
    knowsAbout: ['Recruitment', 'Placement services', 'Manpower outsourcing', 'Management consultancy', 'HR consultancy'],
  });
}

const DAY_NAMES: Record<string, string> = { Mo: 'Monday', Tu: 'Tuesday', We: 'Wednesday', Th: 'Thursday', Fr: 'Friday', Sa: 'Saturday', Su: 'Sunday' };

/** WebSite with a SearchAction that searches the careers page. */
export function websiteLd(s: SeoSettings): Thing {
  const origin = siteOrigin(s);
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': siteId(origin),
    url: `${origin}/`,
    name: s.siteName,
    publisher: { '@id': orgId(origin) },
    inLanguage: 'en',
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${origin}/careers?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  };
}

/** BreadcrumbList; `trail` excludes Home, which is always first. */
export function breadcrumbLd(s: SeoSettings, trail: { name: string; path: string }[]): Thing {
  const origin = siteOrigin(s);
  const items = [{ name: 'Home', path: '/' }, ...trail];
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: it.name,
      item: `${origin}${it.path === '/' ? '/' : it.path}`,
    })),
  };
}

export function serviceLd(s: SeoSettings, svc: { name: string; description: string; path: string; image?: string; category?: string }): Thing {
  const origin = siteOrigin(s);
  return compact({
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: svc.name,
    serviceType: svc.category || svc.name,
    description: clip(svc.description, 500),
    url: `${origin}${svc.path}`,
    image: absoluteUrl(origin, svc.image),
    provider: { '@id': orgId(origin), '@type': s.business.type, name: s.business.legalName },
    areaServed: { '@type': 'Country', name: 'United Arab Emirates' },
  });
}

export function faqLd(items: { question: string; answer: string }[]): Thing | null {
  const qa = items
    .map(x => ({ q: plainText(x.question), a: plainText(x.answer) }))
    .filter(x => x.q && x.a);
  if (!qa.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: qa.map(x => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } })),
  };
}

/* ─── JobPosting (Google for Jobs) ─────────────────────────────────────── */

const COUNTRY_CODES: Record<string, string> = {
  'uae': 'AE', 'united arab emirates': 'AE', 'ae': 'AE', 'saudi arabia': 'SA', 'ksa': 'SA', 'sa': 'SA',
  'qatar': 'QA', 'qa': 'QA', 'oman': 'OM', 'om': 'OM', 'kuwait': 'KW', 'kw': 'KW', 'bahrain': 'BH', 'bh': 'BH',
  'india': 'IN', 'in': 'IN',
};
export function countryCode(country?: string | null): string {
  const c = String(country || '').trim().toLowerCase();
  return COUNTRY_CODES[c] || (c.length === 2 ? c.toUpperCase() : 'AE');
}

export function employmentType(jobType?: string | null): string[] {
  const t = String(jobType || '').toLowerCase();
  const out: string[] = [];
  if (/full/.test(t)) out.push('FULL_TIME');
  if (/part/.test(t)) out.push('PART_TIME');
  if (/contract|project|temporary-contract/.test(t)) out.push('CONTRACTOR');
  if (/temp|short/.test(t)) out.push('TEMPORARY');
  if (/intern/.test(t)) out.push('INTERN');
  if (/volunt/.test(t)) out.push('VOLUNTEER');
  if (/per.?diem|daily/.test(t)) out.push('PER_DIEM');
  return out.length ? [...new Set(out)] : t ? ['OTHER'] : [];
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Plain-text job copy → simple HTML paragraphs (Google accepts basic HTML). */
export function jobDescriptionHtml(job: { description?: string | null; requirements?: string | null; experience?: string | null }): string {
  const para = (text: string) => text.split(/\n{2,}/).map(p => `<p>${escapeHtml(p.trim()).replace(/\n/g, '<br>')}</p>`).join('');
  const parts: string[] = [];
  if (job.description?.trim()) parts.push(looksLikeHtml(job.description) ? job.description : para(job.description));
  if (job.requirements?.trim()) parts.push(`<p><strong>Requirements</strong></p>${looksLikeHtml(job.requirements) ? job.requirements : para(job.requirements)}`);
  if (job.experience?.trim()) parts.push(`<p><strong>Experience:</strong> ${escapeHtml(job.experience.trim())}</p>`);
  return parts.join('');
}
const looksLikeHtml = (s: string) => /<(p|ul|ol|li|br|strong|b|em|h\d)\b/i.test(s);

export interface JobForLd {
  id: string;
  title: string;
  description?: string | null;
  requirements?: string | null;
  experience?: string | null;
  location?: string | null;
  country?: string | null;
  jobType?: string | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  currency?: string | null;
  positionsCount?: number | null;
  deadline?: Date | string | null;
  publishedAt?: Date | string | null;
  createdAt: Date | string;
  client?: { companyName?: string | null } | null;
  category?: { name?: string | null } | null;
  industry?: { name?: string | null } | null;
}

export function jobPostingLd(s: SeoSettings, job: JobForLd): Thing {
  const origin = siteOrigin(s);
  const posted = new Date(job.publishedAt || job.createdAt);
  const cc = countryCode(job.country);
  const salary = job.salaryMin || job.salaryMax
    ? {
        '@type': 'MonetaryAmount',
        currency: job.currency || 'AED',
        value: compact({
          '@type': 'QuantitativeValue',
          ...(job.salaryMin && job.salaryMax && job.salaryMin !== job.salaryMax
            ? { minValue: job.salaryMin, maxValue: job.salaryMax }
            : { value: job.salaryMin || job.salaryMax }),
          unitText: 'MONTH',
        }),
      }
    : '';
  const company = job.client?.companyName?.trim();
  return compact({
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    description: jobDescriptionHtml(job) || `<p>${escapeHtml(job.title)} — apply through ${escapeHtml(s.business.legalName)}.</p>`,
    identifier: { '@type': 'PropertyValue', name: s.business.legalName, value: job.id },
    datePosted: posted.toISOString().slice(0, 10),
    validThrough: job.deadline ? new Date(job.deadline).toISOString() : '',
    employmentType: employmentType(job.jobType),
    hiringOrganization: company
      ? { '@type': 'Organization', name: company }
      : { '@type': 'Organization', name: s.business.legalName, sameAs: `${origin}/`, logo: absoluteUrl(origin, s.business.logo) },
    jobLocation: {
      '@type': 'Place',
      address: compact({
        '@type': 'PostalAddress',
        addressLocality: job.location || '',
        addressCountry: cc,
      }),
    },
    baseSalary: salary,
    totalJobOpenings: job.positionsCount && job.positionsCount > 1 ? job.positionsCount : '',
    industry: job.industry?.name || '',
    occupationalCategory: job.category?.name || '',
    directApply: false,
    url: `${origin}/careers/${job.id}`,
  });
}
