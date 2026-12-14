import type { Tutorial } from '../types';
import { T, step } from './_h';

export const ANALYTICS_TUTORIALS: Tutorial[] = [
  {
    id: 'website-analytics',
    title: 'Read your website analytics',
    summary: 'See visitors, top pages, traffic sources and conversions, and compare with the previous period.',
    category: 'Website',
    route: '/admin/analytics',
    minutes: 3,
    keywords: ['analytics', 'traffic', 'visitors', 'page views', 'conversions', 'utm', 'campaign', 'referrer', 'funnel', 'realtime', 'statistics', 'google analytics'],
    steps: [
      step('Pick a date range', 'Choose **7 days**, **30 days**, **90 days**, **12 months** or **Custom**. Every number is compared with the period just before it.', { route: '/admin/analytics', target: T('analytics-range'), action: 'select' }),
      step('Key numbers', '**Visitors**, **Page views**, **Views / visit**, **Single-page visits**, **Conversions** and **Conversion rate**, each with the change versus the previous period.', { route: '/admin/analytics', target: T('analytics-kpis'), action: 'review', tip: 'Visits are anonymous and cookie-free; staff and portal pages are never counted.' }),
      step('Traffic over time', 'The chart shows visitors, page views and conversions per day in Gulf time.', { route: '/admin/analytics', target: T('analytics-chart'), action: 'review' }),
      step('Who is on the site now', '**Right now** shows visitors active in the last five minutes and the pages they are reading.', { route: '/admin/analytics', target: T('analytics-realtime'), action: 'review' }),
      step('Pages, sources and campaigns', '**Top pages**, **Referrers** and **Campaigns (UTM)** show what people read and where they came from. Tag links you share with `?utm_source=…&utm_campaign=…` to see them here.', { route: '/admin/analytics', target: T('analytics-pages'), action: 'review' }),
      step('Conversion funnel', 'Follow job seekers from a visit to **Applied**, and employers to **Sent an enquiry**.', { route: '/admin/analytics', target: T('analytics-funnel'), action: 'review' }),
      step('Business analytics', 'Switch to **Business analytics** for enquiries by service, applications per job and candidate registrations over the same dates.', { route: '/admin/analytics', target: T('analytics-tabs'), action: 'click' }),
    ],
    related: ['seo-settings', 'homepage-builder'],
  },
  {
    id: 'seo-settings',
    title: 'Set up SEO and check the SEO audit',
    summary: 'Set the live URL, search defaults, business listing, Search Console verification and tracking tags, then fix what the audit finds.',
    category: 'Website',
    route: '/admin/settings/seo',
    minutes: 4,
    keywords: ['seo', 'google', 'search console', 'sitemap', 'meta description', 'title', 'bing', 'verification', 'ga4', 'tag manager', 'meta pixel', 'cookie', 'audit', 'structured data', 'google jobs'],
    steps: [
      step('Live site URL', 'On **Search defaults**, enter the live domain (e.g. https://www.alkhadim.ae). Canonical links, the sitemap and share links use it.', { route: '/admin/settings/seo', target: T('seo-site-url'), action: 'type' }),
      step('Search defaults', 'Set the **Default title** and **Default description** — the counters turn green at a good length — and an optional default share image.', { route: '/admin/settings/seo', target: T('seo-defaults'), action: 'type' }),
      step('Business listing', 'Open **Business listing** and fill in phone, address, map coordinates and opening hours. They are published as structured data for Google.', { route: '/admin/settings/seo', target: T('seo-tab-business'), action: 'click' }),
      step('Verify with Google and Bing', 'Open **Social & verification** and paste the HTML-tag codes from Google Search Console and Bing Webmaster Tools. Then submit /sitemap.xml in each tool.', { route: '/admin/settings/seo', target: T('seo-tab-social'), action: 'click' }),
      step('Tracking tags', 'Under **Tracking & privacy**, add a GA4, Tag Manager or Meta Pixel ID if you use them. They load only on the public site, after visitors accept cookies.', { route: '/admin/settings/seo', target: T('seo-tab-tracking'), action: 'click' }),
      step('Save', 'Click **Save changes**.', { route: '/admin/settings/seo', target: T('seo-save'), action: 'click' }),
      step('Run the SEO audit', 'Open **SEO audit** for a score and a list of pages, services and jobs with missing or badly sized titles and descriptions, duplicates and Google Jobs gaps. Click **Fix** to open the right editor.', { route: '/admin/settings/seo', target: T('seo-tab-audit'), action: 'click' }),
    ],
    related: ['website-analytics', 'homepage-builder'],
  },
];
