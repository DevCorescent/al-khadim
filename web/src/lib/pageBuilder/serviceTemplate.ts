/**
 * The service page design: a dark arch hero, overview with numbers, what's
 * included, the process, why us, industries ribbon, FAQs, related services and
 * an enquiry band. Built from ordinary page-builder elements, so every part
 * stays editable (and re-orderable) in the builder afterwards.
 */
import { newNode, newSection } from './doc';
import { SECTION_DEF } from './elements';
import { DEFAULT_SERVICE, DEFAULT_SETTINGS, DEFAULT_SEO, type PBNode, type PageDoc, type StyleProps } from './types';

const u = (id: string, w = 1600) => `https://images.unsplash.com/photo-${id}?w=${w}&q=80&auto=format&fit=crop`;

type Anim = { anim?: string; delay?: number };
const el = (type: string, props: Record<string, any> = {}, desktop?: StyleProps, a: Anim = {}, mobile?: StyleProps): PBNode => {
  const n = newNode(type, props);
  if (desktop) n.style = { ...n.style, desktop: { ...(n.style?.desktop || {}), ...desktop } };
  if (mobile) n.style = { ...n.style, mobile: { ...(n.style?.mobile || {}), ...mobile } };
  if (a.anim) n.adv = { anim: a.anim, animDuration: '800', animDelay: String(a.delay || 0) };
  return n;
};

function sec(widths: number[], cols: PBNode[][], props: Record<string, any> = {}, desktop: StyleProps = {}, mobile: StyleProps = {}, label?: string): PBNode {
  const s = newSection(widths, props);
  s.style = {
    ...s.style,
    desktop: { ...(SECTION_DEF.style?.desktop || {}), ...desktop },
    mobile: { ...(SECTION_DEF.style?.mobile || {}), ...mobile },
  };
  s.children = (s.children || []).map((c, i) => ({ ...c, children: cols[i] || [] }));
  if (label) s.adv = { ...(s.adv || {}), label };
  return s;
}

const dark: StyleProps = { bgType: 'gradient', gradFrom: 'ink', gradTo: 'primary-dark', gradAngle: '135', color: '#ffffff' };
const sand: StyleProps = { bgType: 'color', bgColor: 'sand' };
const center = (eyebrow: string, title: string, text?: string, light = false): PBNode[] => [
  el('heading', { eyebrow, eyebrowStyle: 'pill', text: title, tag: 'h2', size: 'xl', align: 'center', highlight: light ? 'gold' : 'gradient', color: light ? '#ffffff' : '' }, { maxWidth: '820', ml: 'auto', mr: 'auto' }, { anim: 'fadeUp' }),
  ...(text ? [el('text', { html: `<p>${text}</p>`, size: 'lg', align: 'center', color: light ? 'rgba(255,255,255,.75)' : '' }, { maxWidth: '680', ml: 'auto', mr: 'auto' }, { anim: 'fadeUp', delay: 100 })] : []),
];

export type Trio = [string, string, string];

export interface ServiceContent {
  slug: string;
  title: string;            // page title, e.g. "Recruitment Services"
  short: string;            // short name used in sentences and forms, e.g. "Recruitment"
  category: string;
  icon: string;
  tagline: string;
  summary: string;
  heroTitle: string;        // *highlight* allowed
  heroText: string;
  image: string;            // Unsplash id or URL
  image2: string;
  overviewTitle: string;
  overview: string[];       // paragraphs
  benefits: string[];
  stats: [string, string, string][]; // number, suffix, label
  included: Trio[];         // icon, title, text
  steps: Trio[];
  why: Trio[];
  industries: string[];
  faqs: [string, string][];
  highlights: string[];
  order: number;
  badge?: string;
  featured?: boolean;
  accent?: string;
}

const img = (v: string, w?: number) => (/^https?:|^\//.test(v) ? v : u(v, w));

export function buildServiceSections(c: ServiceContent, allServices: string[] = []): PBNode[] {
  const enquire = `/enquiry?service=${encodeURIComponent(c.short)}`;
  const options = [...new Set([c.short, ...allServices, 'Other'])].join('\n');
  return [
    // 1 — Hero: copy beside an arched photo, on the brand's night gradient.
    sec([56, 44], [[
      el('heading', { eyebrow: `Services · ${c.category}`, eyebrowStyle: 'pill', text: c.heroTitle, tag: 'h1', size: 'display', highlight: 'gold', color: '#ffffff' }, {}, { anim: 'fadeUp' }),
      el('text', { html: `<p>${c.heroText}</p>`, size: 'lg', color: 'rgba(255,255,255,.78)' }, { maxWidth: '600' }, { anim: 'fadeUp', delay: 120 }),
      el('buttons', { size: 'lg', hoverFx: 'shine', items: [
        { label: 'Request a proposal', href: enquire, variant: 'gold', icon: 'ArrowRight', iconPos: 'right' },
        { label: 'Talk to an expert', href: '/contact', variant: 'white', icon: 'PhoneCall', iconPos: 'left' },
      ] }, { mt: '8' }, { anim: 'fadeUp', delay: 220 }),
      el('iconList', { layout: 'inline', icon: 'BadgeCheck', iconColor: 'gold', color: 'rgba(255,255,255,.82)', gap: 22, items: c.highlights.slice(0, 3).map(text => ({ text })) }, { mt: '14' }, { anim: 'fadeUp', delay: 320 }),
    ], [
      el('image', { src: img(c.image, 1400), alt: c.title, aspect: '4/5', frame: 'arch', hoverFx: 'zoom', lazy: false }, { radius: '24', maxWidth: '520', ml: 'auto' }, { anim: 'zoomIn', delay: 150 }, { maxWidth: '420', mr: 'auto' }),
    ]], { vAlign: 'center', pattern: 'arabesque', flagStripe: true, shapeBottom: 'dunes', shapeBottomColor: '#ffffff', shapeBottomHeight: 80, reverseOnMobile: false, tag: 'header' },
    { ...dark, pt: '170', pb: '150', minHeight: '720' }, { pt: '120', pb: '110', minHeight: '0' }, 'Hero'),

    // 2 — Overview: a framed photo beside the story, benefits and numbers.
    sec([46, 54], [[
      el('image', { src: img(c.image2, 1200), alt: '', aspect: '4/3', frame: 'gold', hoverFx: 'zoom' }, { radius: '20' }, { anim: 'fadeRight' }),
    ], [
      el('heading', { eyebrow: 'Overview', text: c.overviewTitle, tag: 'h2', size: 'xl', highlight: 'gradient' }, {}, { anim: 'fadeUp' }),
      el('text', { html: c.overview.map(p => `<p>${p}</p>`).join(''), size: 'md' }, {}, { anim: 'fadeUp', delay: 100 }),
      el('iconList', { layout: 'grid2', icon: 'CheckCircle2', iconStyle: 'circle', gap: 12, items: c.benefits.map(text => ({ text })) }, {}, { anim: 'fadeUp', delay: 180 }),
      el('stats', { style: 'divided', align: 'left', cols: String(Math.min(3, c.stats.length)), colsTablet: String(Math.min(3, c.stats.length)), colsMobile: '1', items: c.stats.map(([number, suffix, label]) => ({ number, suffix, label })) }, { mt: '12', pt: '20', borderSides: 'top', borderWidth: '1', borderStyle: 'solid', borderColor: 'rgba(8,21,32,.1)' }, { anim: 'fadeUp', delay: 260 }),
    ]], { vAlign: 'center' }, { pt: '96', pb: '96', gap: '64' }, { pt: '56', pb: '56' }, 'Overview'),

    // 3 — What's included.
    sec([100], [[
      ...center('What’s included', `Everything in our *${c.short.toLowerCase()}* service`, c.summary),
      el('featureGrid', { card: 'shadow', shape: 'rounded', layout: 'top', numbered: true, cols: '3', colsTablet: '2', colsMobile: '1', gap: 22, items: c.included.map(([icon, title, text]) => ({ icon, title, text })) }, { mt: '28' }, { anim: 'fadeUp', delay: 120 }),
    ]], { pattern: 'dots' }, { ...sand, pt: '104', pb: '104' }, { pt: '64', pb: '64' }, 'What’s included'),

    // 4 — Process.
    sec([100], [[
      ...center('How it works', 'A clear process, *start to finish*', 'You always know what happens next, who owns it and when it will be done.'),
      el('steps', { layout: 'horizontal', marker: 'icon', items: c.steps.map(([icon, title, text], i) => ({ icon, title, text, date: `Step ${i + 1}` })) }, { mt: '32' }, { anim: 'fadeUp', delay: 120 }),
    ]], {}, { pt: '104', pb: '96' }, { pt: '64', pb: '56' }, 'Process'),

    // 5 — Industries ribbon.
    sec([100], [[
      el('ticker', { items: c.industries.join('\n'), separator: 'Sparkle', speed: 38, size: 'lg', pauseOnHover: true }, { color: '#ffffff' }),
    ]], { width: 'full' }, { bgType: 'gradient', gradFrom: 'primary', gradTo: 'accent', gradAngle: '90', pt: '4', pb: '4', pl: '0', pr: '0' }, { pt: '0', pb: '0', pl: '0', pr: '0' }, 'Industries ribbon'),

    // 6 — Why Al Khadim.
    sec([40, 60], [[
      el('heading', { eyebrow: 'Why Al Khadim', eyebrowStyle: 'line', text: `Why clients choose us for *${c.short.toLowerCase()}*`, tag: 'h2', size: 'xl', highlight: 'gold', color: '#ffffff' }, {}, { anim: 'fadeUp' }),
      el('text', { html: '<p>Licensed in the UAE since 2017, with a GCC-wide talent network and a team that treats every brief as if it were our own business.</p>', size: 'lg', color: 'rgba(255,255,255,.75)' }, {}, { anim: 'fadeUp', delay: 100 }),
      el('buttons', { items: [{ label: 'Start a conversation', href: enquire, variant: 'gold', icon: 'ArrowRight', iconPos: 'right' }] }, { mt: '8' }, { anim: 'fadeUp', delay: 180 }),
    ], [
      el('featureGrid', { card: 'glass', shape: 'rounded', look: 'solid', iconColor: 'ink', iconBg: 'gold', hoverFx: 'border', layout: 'top', cols: '2', colsTablet: '2', colsMobile: '1', gap: 18, items: c.why.map(([icon, title, text]) => ({ icon, title, text })) }, {}, { anim: 'fadeLeft', delay: 120 }),
    ]], { vAlign: 'center', pattern: 'grid' }, { ...dark, pt: '104', pb: '104', gap: '56' }, { pt: '64', pb: '64' }, 'Why us'),

    // 7 — FAQs.
    sec([38, 62], [[
      el('heading', { eyebrow: 'FAQ', text: 'Questions, *answered*', tag: 'h2', size: 'xl', highlight: 'gradient' }, {}, { anim: 'fadeUp' }),
      el('text', { html: `<p>Everything you need to know about our ${c.short.toLowerCase()} service. Still unsure? Our consultants reply within one business day.</p>`, size: 'md' }, {}, { anim: 'fadeUp', delay: 100 }),
      el('buttons', { items: [{ label: 'Ask a question', href: '/contact', variant: 'outline', icon: 'MessageCircle', iconPos: 'left' }] }, {}, { anim: 'fadeUp', delay: 160 }),
    ], [
      el('accordion', { style: 'separated', iconType: 'plus', firstOpen: true, faqSchema: true, items: c.faqs.map(([title, a]) => ({ title, content: `<p>${a}</p>` })) }, {}, { anim: 'fadeUp', delay: 120 }),
    ]], { vAlign: 'flex-start' }, { pt: '104', pb: '96', gap: '56' }, { pt: '64', pb: '56' }, 'FAQ'),

    // 8 — Related services (live from published service pages).
    sec([100], [[
      ...center('Explore more', 'Services that work *together*', 'Most clients combine services — one partner, one contract, one point of contact.'),
      el('services', { layout: 'image', limit: 3, excludeCurrent: true, cols: '3', colsTablet: '3', colsMobile: '1', aspect: '16/9', showHighlights: false, hoverFx: 'tilt', ctaLabel: 'View all services', ctaHref: '/services' }, { mt: '28' }, { anim: 'fadeUp', delay: 120 }),
    ]], {}, { ...sand, pt: '104', pb: '104' }, { pt: '64', pb: '64' }, 'Related services'),

    // 9 — Enquiry band.
    sec([44, 56], [[
      el('heading', { eyebrow: 'Get started', eyebrowStyle: 'pill', text: `Let’s talk about your *${c.short.toLowerCase()}* needs`, tag: 'h2', size: 'xl', highlight: 'gold', color: '#ffffff' }, {}, { anim: 'fadeUp' }),
      el('text', { html: '<p>Share a few details and a consultant will come back with a tailored plan and transparent pricing — usually within one business day.</p>', size: 'lg', color: 'rgba(255,255,255,.75)' }, {}, { anim: 'fadeUp', delay: 100 }),
      el('iconList', { iconStyle: 'circle', iconColor: 'gold', color: 'rgba(255,255,255,.88)', gap: 16, items: [
        { icon: 'Mail', text: 'info@alkhadim.ae', href: 'mailto:info@alkhadim.ae' },
        { icon: 'MapPin', text: 'Dubai, United Arab Emirates' },
        { icon: 'Clock', text: 'Monday – Friday, 9:00 – 18:00 GST' },
      ] }, { mt: '8' }, { anim: 'fadeUp', delay: 160 }),
    ], [
      el('form', {
        title: `Enquire about ${c.short}`, intro: 'No obligation. We reply within one business day.', card: 'card', submitFull: true, submitLabel: 'Send enquiry',
        fields: [
          { label: 'Full name', map: 'contactName', type: 'text', required: true, width: 'half' },
          { label: 'Company', map: 'companyName', type: 'text', required: true, width: 'half' },
          { label: 'Email', map: 'email', type: 'email', required: true, width: 'half' },
          { label: 'Phone', map: 'phone', type: 'tel', required: true, width: 'half' },
          { label: 'Service', map: 'service', type: 'select', options, width: 'full' },
          { label: 'Tell us about your requirement', map: 'message', type: 'textarea', width: 'full' },
        ],
      }, { radius: '24' }, { anim: 'fadeLeft', delay: 120 }),
    ]], { vAlign: 'center', pattern: 'arabesque', flagStripe: true }, { ...dark, pt: '104', pb: '104', gap: '56' }, { pt: '64', pb: '64' }, 'Enquiry'),
  ];
}

/** A complete service page document (content, card details and SEO). */
export function buildServiceDoc(c: ServiceContent, allServices: string[] = []): PageDoc {
  return {
    version: 1,
    settings: {
      ...DEFAULT_SETTINGS, kind: 'service', navOverlay: true, backToTop: true,
      service: {
        ...DEFAULT_SERVICE, title: c.title, tagline: c.tagline, summary: c.summary, icon: c.icon, image: img(c.image, 1200),
        category: c.category, highlights: c.highlights.join('\n'), badge: c.badge || '', accent: c.accent || '', order: c.order, listed: true, featured: !!c.featured,
      },
    },
    seo: { ...DEFAULT_SEO, title: `${c.title} in the UAE | Al Khadim`, description: c.summary.slice(0, 158), keywords: `${c.short.toLowerCase()} uae, ${c.short.toLowerCase()} dubai, ${c.category.toLowerCase()} services uae, al khadim`, ogImage: img(c.image, 1200) },
    sections: buildServiceSections(c, allServices),
  };
}

/** The /services overview: hero, bento of every service, numbers, process, enquiry. */
export function buildServicesIndexSections(): PBNode[] {
  return [
    sec([100], [[
      el('heading', { eyebrow: 'Our services', eyebrowStyle: 'pill', text: 'Every people service your business needs — *under one roof*', tag: 'h1', size: 'display', align: 'center', highlight: 'gold', color: '#ffffff' }, { maxWidth: '980', ml: 'auto', mr: 'auto' }, { anim: 'fadeUp' }),
      el('text', { html: '<p>Recruitment, workforce outsourcing, government services and employee welfare — delivered with speed, compliance and care across all seven emirates.</p>', size: 'lg', align: 'center', color: 'rgba(255,255,255,.78)' }, { maxWidth: '700', ml: 'auto', mr: 'auto' }, { anim: 'fadeUp', delay: 120 }),
      el('buttons', { align: 'center', size: 'lg', hoverFx: 'shine', items: [
        { label: 'Request a proposal', href: '/enquiry', variant: 'gold', icon: 'ArrowRight', iconPos: 'right' },
        { label: 'Speak to a consultant', href: '/contact', variant: 'white', iconPos: 'right' },
      ] }, { mt: '10' }, { anim: 'fadeUp', delay: 220 }),
      el('stats', { style: 'plain', color: 'gold', cols: '4', colsTablet: '4', colsMobile: '2', items: [
        { number: '2017', suffix: '', label: 'Established' }, { number: '36', suffix: '+', label: 'Corporate clients' }, { number: '1800', suffix: '+', label: 'Candidates placed' }, { number: '7', suffix: '', label: 'Emirates covered' },
      ] }, { mt: '40', maxWidth: '900', ml: 'auto', mr: 'auto', color: '#ffffff' }, { anim: 'fadeUp', delay: 320 }),
    ]], { pattern: 'arabesque', flagStripe: true, shapeBottom: 'curve', shapeBottomColor: '#ffffff', tag: 'header' }, { ...dark, pt: '170', pb: '150' }, { pt: '120', pb: '100' }, 'Hero'),

    sec([100], [[
      ...center('Explore', 'Find the *right service*', 'Choose a service to see what is included, how it works and what it costs to get started.'),
      el('services', { layout: 'bento', limit: 24, excludeCurrent: false, gap: 18, showHighlights: false, hoverFx: 'spotlight' }, { mt: '28' }, { anim: 'fadeUp', delay: 120 }),
    ]], {}, { pt: '96', pb: '96' }, { pt: '56', pb: '56' }, 'All services'),

    sec([100], [[
      ...center('At a glance', 'Compare our services', 'Every service as a quick list — pick one to dive in.'),
      el('services', { layout: 'list', limit: 24, excludeCurrent: false, card: 'bordered', showCategory: true, showSummary: true, hoverFx: 'lift', linkLabel: '' }, { mt: '28', maxWidth: '980', ml: 'auto', mr: 'auto' }, { anim: 'fadeUp', delay: 120 }),
    ]], { pattern: 'dots' }, { ...sand, pt: '96', pb: '96' }, { pt: '56', pb: '56' }, 'Service list'),

    sec([100], [[
      ...center('How we work', 'From first call to *first day*'),
      el('steps', { layout: 'horizontal', marker: 'icon', items: [
        { icon: 'MessageCircle', title: 'Consult', text: 'We understand your goals, timelines and budget.', date: 'Day 1' },
        { icon: 'ClipboardCheck', title: 'Propose', text: 'A clear plan, team and transparent pricing.', date: 'Day 2–3' },
        { icon: 'Rocket', title: 'Deliver', text: 'We execute — sourcing, processing and deploying.', date: 'Week 1+' },
        { icon: 'HeartHandshake', title: 'Support', text: 'Ongoing account management and reporting.', date: 'Always' },
      ] }, { mt: '32' }, { anim: 'fadeUp', delay: 120 }),
    ]], {}, { pt: '96', pb: '96' }, { pt: '56', pb: '56' }, 'Process'),

    sec([100], [[el('cta', { eyebrow: 'Not sure where to start?', title: 'Tell us what you need — we’ll recommend the right mix', text: 'One conversation, one proposal, one partner for your people.', layout: 'inline', look: 'brand', pattern: true, buttons: [{ label: 'Request a proposal', href: '/enquiry', variant: 'gold', icon: 'ArrowRight' }, { label: 'Contact us', href: '/contact', variant: 'white' }] }, {}, { anim: 'zoomIn' })]], {}, { pt: '24', pb: '96' }, { pt: '16', pb: '56' }, 'Call to action'),
  ];
}

export function buildServicesIndexDoc(): PageDoc {
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS, kind: 'servicesIndex', navOverlay: true, backToTop: true, service: { ...DEFAULT_SERVICE } },
    seo: { ...DEFAULT_SEO, title: 'Our Services | HR, Recruitment & Workforce Solutions in the UAE | Al Khadim', description: 'Recruitment, outsourcing, PRO and visa services, payroll, transport, accommodation and more — one licensed UAE partner for your people.', keywords: 'hr services uae, recruitment agency dubai, manpower outsourcing uae, pro services' },
    sections: buildServicesIndexSections(),
  };
}

/** Starting content for "New service page" in the builder. */
export const SAMPLE_SERVICE: ServiceContent = {
  slug: 'new-service', title: 'New Service', short: 'New Service', category: 'Services', icon: 'Sparkles',
  tagline: 'A one-line promise for this service', summary: 'Describe in a sentence or two what this service does and who it is for.',
  heroTitle: 'A headline that *sells* this service', heroText: 'One or two sentences on the outcome clients get. Edit everything on this page in the builder.',
  image: '1521791136064-7986c2920216', image2: '1551836022-d5d88e9218df',
  overviewTitle: 'What this service *delivers*', overview: ['Explain the problem this service solves and how you solve it.', 'Add proof: experience, numbers or a short client story.'],
  benefits: ['First key benefit', 'Second key benefit', 'Third key benefit', 'Fourth key benefit'],
  stats: [['98', '%', 'Client satisfaction'], ['7', '', 'Emirates covered'], ['48', 'h', 'First response']],
  included: [['Search', 'First deliverable', 'What the client gets.'], ['Users', 'Second deliverable', 'What the client gets.'], ['ShieldCheck', 'Third deliverable', 'What the client gets.'], ['FileCheck', 'Fourth deliverable', 'What the client gets.'], ['Clock', 'Fifth deliverable', 'What the client gets.'], ['HeartHandshake', 'Sixth deliverable', 'What the client gets.']],
  steps: [['MessageCircle', 'Consult', 'Understand the brief.'], ['ClipboardCheck', 'Plan', 'Agree scope and timeline.'], ['Rocket', 'Deliver', 'Execute and report.'], ['HeartHandshake', 'Support', 'Stay with you after delivery.']],
  why: [['BadgeCheck', 'Licensed & compliant', 'Fully licensed UAE operations.'], ['Zap', 'Fast turnaround', 'Clear SLAs on every step.'], ['Users', 'Dedicated team', 'One named account manager.'], ['Globe2', 'Global reach', 'Talent from across the GCC and beyond.']],
  industries: ['Construction', 'Hospitality', 'Healthcare', 'Oil & Gas', 'Retail', 'Logistics', 'Facilities Management', 'IT & Technology'],
  faqs: [['A common question?', 'A clear, helpful answer.'], ['Another question?', 'Another helpful answer.']],
  highlights: ['First highlight', 'Second highlight', 'Third highlight'], order: 100,
};
