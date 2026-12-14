/**
 * SEO copy for the fixed public routes, shared by their metadata and the SEO
 * audit so both always agree. Titles exclude the "| Al Khadim" suffix.
 */
export interface StaticPageSeo {
  path: string;
  name: string;          // breadcrumb label
  title: string;
  description: string;
  keywords?: string;
  eyebrow?: string;      // generated share-card eyebrow
  changeFrequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  priority: number;
}

export const STATIC_PAGES: Record<'about' | 'careers' | 'contact' | 'enquiry' | 'register' | 'candidates' | 'services', StaticPageSeo> = {
  about: {
    path: '/about', name: 'About',
    title: 'About Al Khadim — UAE HR Consultancy Since 2017',
    description: 'Since 2017 Al Khadim LLC has helped UAE businesses hire, outsource and manage their workforce. Registered in Sharjah Media City with teams across the UAE and India.',
    keywords: 'about Al Khadim, HR consultancy Sharjah, recruitment company UAE',
    eyebrow: 'About us', changeFrequency: 'monthly', priority: 0.7,
  },
  careers: {
    path: '/careers', name: 'Careers',
    title: 'Jobs in the UAE — Current Vacancies',
    description: 'Browse current job vacancies in Dubai, Sharjah, Abu Dhabi and across the UAE. Apply online and our recruitment consultants will match you with the right employer.',
    keywords: 'jobs in UAE, jobs in Dubai, vacancies Sharjah, recruitment agency jobs, apply for jobs UAE',
    eyebrow: 'Careers', changeFrequency: 'daily', priority: 0.9,
  },
  contact: {
    path: '/contact', name: 'Contact',
    title: 'Contact Us — Talk to a UAE Recruitment Consultant',
    description: 'Get in touch with Al Khadim LLC for recruitment, manpower outsourcing, placement and HR consultancy in the UAE. Call, email or send us a message.',
    keywords: 'contact Al Khadim, recruitment agency contact, HR consultancy UAE contact',
    eyebrow: 'Contact', changeFrequency: 'yearly', priority: 0.6,
  },
  enquiry: {
    path: '/enquiry', name: 'Business enquiry',
    title: 'Hire Staff in the UAE — Business Enquiry',
    description: 'Tell us about the roles you need to fill. Al Khadim sources, screens and deploys candidates across the UAE, with outsourcing, visa and payroll support.',
    keywords: 'hire staff UAE, manpower supply Dubai, recruitment services enquiry, outsourcing quote UAE',
    eyebrow: 'For employers', changeFrequency: 'yearly', priority: 0.7,
  },
  register: {
    path: '/register', name: 'Register your CV',
    title: 'Register Your CV — Apply for Jobs in the UAE',
    description: 'Upload your CV and register with Al Khadim to be considered for current and upcoming job openings across the UAE and GCC.',
    keywords: 'submit CV UAE, register CV Dubai, job application UAE, recruitment agency registration',
    eyebrow: 'Job seekers', changeFrequency: 'yearly', priority: 0.7,
  },
  candidates: {
    path: '/candidates', name: 'Candidates',
    title: 'Hire Pre-Screened Candidates in the UAE',
    description: 'Browse pre-screened professionals ready to join UAE employers and request full profiles from Al Khadim’s recruitment team.',
    keywords: 'hire candidates UAE, candidate profiles, pre-screened talent Dubai',
    eyebrow: 'Talent', changeFrequency: 'weekly', priority: 0.6,
  },
  services: {
    path: '/services', name: 'Services',
    title: 'HR & Recruitment Services in the UAE',
    description: 'Placement, recruitment, manpower outsourcing, management consultancy and residency support for businesses across the UAE.',
    keywords: 'HR services UAE, recruitment services Dubai, manpower outsourcing, management consultancy UAE',
    eyebrow: 'Services', changeFrequency: 'monthly', priority: 0.8,
  },
};

/** Search title for a job page, e.g. "Site Engineer – Job in Dubai, UAE". */
/** "Dubai, UAE" from location + country, without repeating the country when the location already ends with it. */
export function jobWhere(job: { location?: string | null; country?: string | null }): string {
  const loc = (job.location || '').trim();
  const country = (job.country || '').trim();
  if (!country || loc.toLowerCase().split(/\s*,\s*/).includes(country.toLowerCase())) return loc || country;
  return [loc, country].filter(Boolean).join(', ');
}

export function jobSeoTitle(job: { title: string; location?: string | null; country?: string | null }): string {
  return `${job.title} – Job in ${jobWhere(job) || 'UAE'}`;
}

/** Meta description for a job page. */
export function jobSeoDescription(job: { title: string; description?: string | null; location?: string | null; jobType?: string | null; client?: { companyName?: string | null } | null }, clip: (s: string, n: number) => string): string {
  const lead = [
    `${job.title}${job.jobType ? ` (${job.jobType})` : ''}`,
    job.client?.companyName ? `with ${job.client.companyName}` : '',
    job.location ? `in ${job.location}` : 'in the UAE',
  ].filter(Boolean).join(' ');
  const body = job.description ? ` ${clip(job.description, 150)}` : ' Apply online through Al Khadim.';
  return clip(`${lead}.${body}`, 160);
}
