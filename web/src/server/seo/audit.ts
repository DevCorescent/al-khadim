/**
 * SEO audit: scans everything the public site publishes (homepage, fixed
 * pages, page-builder pages and services, open jobs) and reports missing or
 * badly sized titles/descriptions, duplicates, missing share images, noindex
 * pages and Google for Jobs gaps, with a score and a link to fix each item.
 */
import { prisma } from '@/lib/prisma';
import { normalizeDoc } from '@/lib/pageBuilder/doc';
import { pagePath } from '@/lib/pageBuilder/types';
import { getWebsiteContent } from '@/server/siteContent';
import { SEO_LIMITS, clip, plainText } from '@/lib/seo/settings';
import { STATIC_PAGES, jobSeoDescription, jobSeoTitle } from '@/lib/seo/staticPages';
import { getSeoSettings, siteOrigin } from './settings';

export type Severity = 'error' | 'warning' | 'info';
export interface AuditIssue { severity: Severity; code: string; message: string }
export interface AuditItem {
  kind: 'site' | 'home' | 'static' | 'page' | 'service' | 'job';
  id: string;
  label: string;
  url: string;
  editUrl: string | null;
  title: string;
  description: string;
  hasImage: boolean;
  noindex: boolean;
  score: number;
  issues: AuditIssue[];
}
export interface AuditResult {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  generatedAt: string;
  counts: Record<Severity, number>;
  totals: { items: number; pages: number; services: number; jobs: number };
  items: AuditItem[];
}

const PENALTY: Record<Severity, number> = { error: 30, warning: 12, info: 3 };

function lengthIssues(title: string, desc: string): AuditIssue[] {
  const out: AuditIssue[] = [];
  const t = title.trim(), d = desc.trim();
  if (!t) out.push({ severity: 'error', code: 'title-missing', message: 'Missing meta title.' });
  else if (t.length < SEO_LIMITS.title.min) out.push({ severity: 'warning', code: 'title-short', message: `Title is short (${t.length} chars, aim for ${SEO_LIMITS.title.min}–${SEO_LIMITS.title.max}).` });
  else if (t.length > SEO_LIMITS.title.max) out.push({ severity: 'warning', code: 'title-long', message: `Title is long (${t.length} chars) and will be cut off in Google (max ~${SEO_LIMITS.title.max}).` });
  if (!d) out.push({ severity: 'error', code: 'desc-missing', message: 'Missing meta description.' });
  else if (d.length < SEO_LIMITS.description.min) out.push({ severity: 'warning', code: 'desc-short', message: `Description is short (${d.length} chars, aim for ${SEO_LIMITS.description.min}–${SEO_LIMITS.description.max}).` });
  else if (d.length > SEO_LIMITS.description.max) out.push({ severity: 'warning', code: 'desc-long', message: `Description is long (${d.length} chars) and will be truncated (max ~${SEO_LIMITS.description.max}).` });
  return out;
}

function scoreOf(issues: AuditIssue[]) {
  return Math.max(0, 100 - issues.reduce((n, i) => n + PENALTY[i.severity], 0));
}

export async function runSeoAudit(): Promise<AuditResult> {
  const s = await getSeoSettings();
  const origin = siteOrigin(s);
  const items: AuditItem[] = [];
  const push = (it: Omit<AuditItem, 'score'>) => items.push({ ...it, score: scoreOf(it.issues) });

  /* Site-wide configuration */
  const site: AuditIssue[] = [];
  if (/localhost|127\.0\.0\.1/.test(origin)) site.push({ severity: 'error', code: 'site-url', message: `The site URL is ${origin}. Set the live domain so canonicals, the sitemap and share links point to it.` });
  if (!s.verification.google) site.push({ severity: 'warning', code: 'gsc', message: 'Google Search Console is not verified — add the verification code to monitor indexing.' });
  if (!s.verification.bing) site.push({ severity: 'info', code: 'bing', message: 'Bing Webmaster Tools is not verified.' });
  if (!s.business.phone) site.push({ severity: 'warning', code: 'biz-phone', message: 'No business phone number for the local business listing.' });
  if (!s.business.streetAddress) site.push({ severity: 'warning', code: 'biz-address', message: 'No street address for the local business listing.' });
  if (!s.business.latitude || !s.business.longitude) site.push({ severity: 'info', code: 'biz-geo', message: 'No map coordinates (latitude/longitude) for the local business listing.' });
  if (!s.socialProfiles.length) site.push({ severity: 'info', code: 'social', message: 'No social profiles linked (helps Google connect your brand).' });
  if (!s.defaultOgImage) site.push({ severity: 'info', code: 'default-og', message: 'No default share image; a generated brand card is used instead.' });
  push({ kind: 'site', id: 'site', label: 'Site-wide settings', url: '/', editUrl: '/admin/settings/seo', title: s.defaultTitle, description: s.defaultDescription, hasImage: !!s.defaultOgImage, noindex: false, issues: [...site, ...lengthIssues(s.defaultTitle, s.defaultDescription)] });

  /* Homepage */
  try {
    const { homepage } = await getWebsiteContent();
    const issues = lengthIssues(homepage.seo.title, homepage.seo.description);
    if (!homepage.seo.ogImage && !s.defaultOgImage) issues.push({ severity: 'info', code: 'og-missing', message: 'No share image set — the generated brand card is used.' });
    push({ kind: 'home', id: 'home', label: 'Homepage', url: '/', editUrl: '/admin/site-editor', title: homepage.seo.title, description: homepage.seo.description, hasImage: !!homepage.seo.ogImage, noindex: false, issues });
  } catch { /* homepage unavailable */ }

  /* Page builder pages */
  let pages: { id: string; title: string; slug: string; published: any }[] = [];
  try {
    pages = await prisma.page.findMany({ where: { status: 'published' }, select: { id: true, title: true, slug: true, published: true } });
  } catch { /* table missing */ }
  let hasServicesIndex = false;
  let serviceCount = 0, pageCount = 0;
  for (const p of pages) {
    if (!p.published) continue;
    const doc = normalizeDoc(p.published);
    const kind = doc.settings.kind;
    if (kind === 'servicesIndex') hasServicesIndex = true;
    const isService = kind === 'service';
    if (isService) serviceCount++; else pageCount++;
    const title = doc.seo.title || (isService ? doc.settings.service.title : '') || p.title;
    const description = doc.seo.description || (isService ? doc.settings.service.summary : '');
    const issues = lengthIssues(title, description);
    if (!doc.seo.title) issues.push({ severity: 'info', code: 'title-default', message: 'No custom meta title — the page title is used.' });
    const image = doc.seo.ogImage || (isService ? doc.settings.service.image : '');
    if (!image) issues.push({ severity: 'info', code: 'og-missing', message: 'No social share image — the generated brand card is used.' });
    if (doc.seo.noindex) issues.push({ severity: 'warning', code: 'noindex', message: 'Hidden from search engines (noindex is on).' });
    if (!doc.sections.length) issues.push({ severity: 'error', code: 'empty', message: 'The published page has no content.' });
    push({
      kind: isService ? 'service' : 'page', id: p.id, label: p.title, url: pagePath(p.slug, kind),
      editUrl: `/admin/pages/${p.id}/edit`, title, description, hasImage: !!image, noindex: doc.seo.noindex, issues,
    });
  }

  /* Fixed routes */
  for (const sp of Object.values(STATIC_PAGES)) {
    if (sp.path === '/services' && hasServicesIndex) continue; // audited as a page above
    push({ kind: 'static', id: sp.path, label: sp.name, url: sp.path, editUrl: null, title: sp.title, description: sp.description, hasImage: false, noindex: false, issues: lengthIssues(sp.title, sp.description) });
  }

  /* Jobs (Google for Jobs) */
  let jobs: any[] = [];
  try {
    jobs = await prisma.job.findMany({
      where: { status: 'OPEN', isPublished: true },
      select: { id: true, title: true, description: true, requirements: true, location: true, country: true, jobType: true, salaryMin: true, salaryMax: true, deadline: true, client: { select: { companyName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
  } catch { /* ignore */ }
  const now = Date.now();
  for (const j of jobs) {
    const title = jobSeoTitle(j);
    const description = jobSeoDescription(j, clip);
    const issues: AuditIssue[] = [];
    const descLen = plainText(`${j.description || ''} ${j.requirements || ''}`).length;
    if (descLen < 100) issues.push({ severity: 'error', code: 'job-desc', message: `Job description is too thin (${descLen} chars). Google for Jobs needs a full description of the role.` });
    if (!j.location) issues.push({ severity: 'warning', code: 'job-location', message: 'No job location (city/emirate) — required for Google for Jobs.' });
    if (!j.jobType) issues.push({ severity: 'info', code: 'job-type', message: 'No job type (full-time, contract …) — recommended.' });
    if (!j.salaryMin && !j.salaryMax) issues.push({ severity: 'info', code: 'job-salary', message: 'No salary — listings with pay attract more clicks in Google.' });
    if (!j.deadline) issues.push({ severity: 'info', code: 'job-deadline', message: 'No closing date (validThrough) — recommended.' });
    else if (new Date(j.deadline).getTime() < now) issues.push({ severity: 'warning', code: 'job-expired', message: 'Closing date has passed but the job is still open — close it or extend the deadline.' });
    if (title.length > 70) issues.push({ severity: 'info', code: 'title-long', message: `Search title is long (${title.length} chars).` });
    push({ kind: 'job', id: j.id, label: j.title, url: `/careers/${j.id}`, editUrl: `/admin/jobs/${j.id}`, title, description, hasImage: true, noindex: false, issues });
  }

  /* Duplicate titles / descriptions */
  const dupes = (key: 'title' | 'description', code: string, label: string) => {
    const seen = new Map<string, AuditItem[]>();
    for (const it of items) {
      if (it.kind === 'site' || it.noindex) continue;
      const k = it[key].trim().toLowerCase();
      if (!k) continue;
      seen.set(k, [...(seen.get(k) || []), it]);
    }
    seen.forEach(group => {
      if (group.length < 2) return;
      for (const it of group) {
        it.issues.push({ severity: 'warning', code, message: `Same ${label} as ${group.filter(g => g !== it).map(g => `“${g.label}”`).slice(0, 3).join(', ')}.` });
        it.score = scoreOf(it.issues);
      }
    });
  };
  dupes('title', 'title-duplicate', 'title');
  dupes('description', 'desc-duplicate', 'description');

  const counts: Record<Severity, number> = { error: 0, warning: 0, info: 0 };
  for (const it of items) for (const i of it.issues) counts[i.severity]++;
  // Site-wide config weighs as much as a quarter of the content.
  const content = items.filter(i => i.kind !== 'site');
  const contentAvg = content.length ? content.reduce((n, i) => n + i.score, 0) / content.length : 100;
  const siteScore = items.find(i => i.kind === 'site')?.score ?? 100;
  const score = Math.round(contentAvg * 0.75 + siteScore * 0.25);
  const grade = score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 65 ? 'C' : score >= 50 ? 'D' : 'F';
  items.sort((a, b) => a.score - b.score);
  return {
    score, grade, generatedAt: new Date().toISOString(), counts,
    totals: { items: items.length, pages: pageCount, services: serviceCount, jobs: jobs.length },
    items,
  };
}
