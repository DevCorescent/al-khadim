import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { ArrowLeft, Briefcase, CalendarClock, Clock, MapPin, Users, Wallet } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import JsonLd from '@/components/seo/JsonLd';
import { prisma } from '@/lib/prisma';
import { clip } from '@/lib/seo/settings';
import { jobSeoDescription, jobSeoTitle, jobWhere } from '@/lib/seo/staticPages';
import { pageMetadata } from '@/server/seo/metadata';
import { getSeoSettings } from '@/server/seo/settings';
import { breadcrumbLd, jobDescriptionHtml, jobPostingLd } from '@/server/seo/jsonld';

// Jobs open and close from the admin panel; always render the current state.
export const dynamic = 'force-dynamic';

const load = cache(async (id: string) => {
  if (!/^[a-z0-9_-]{6,64}$/i.test(id)) return null;
  const job = await prisma.job.findFirst({
    where: { id, isPublished: true },
    select: {
      id: true, title: true, description: true, requirements: true, location: true, country: true,
      salaryMin: true, salaryMax: true, currency: true, positionsCount: true, status: true, jobType: true,
      experience: true, deadline: true, publishedAt: true, createdAt: true, updatedAt: true,
      client: { select: { companyName: true } },
      category: { select: { name: true } },
      industry: { select: { name: true } },
    },
  }).catch(() => null);
  if (!job) return null;
  const expired = job.status !== 'OPEN' || (!!job.deadline && job.deadline.getTime() < Date.now());
  return { ...job, expired };
});

export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
  const job = await load(params.id);
  // Don't inherit the /careers canonical / og:url from the layout on the 404.
  if (!job) return { title: 'Job not found', robots: { index: false }, alternates: { canonical: null }, openGraph: { url: undefined } };
  return pageMetadata({
    title: jobSeoTitle(job),
    description: jobSeoDescription(job, clip),
    keywords: [job.title, job.location, job.category?.name, job.industry?.name, 'jobs in UAE'].filter(Boolean).join(', '),
    path: `/careers/${job.id}`,
    cardEyebrow: 'Now hiring',
    fileImage: true, // ./opengraph-image.tsx
    noindex: job.expired,
  });
}

function salary(job: { salaryMin: number | null; salaryMax: number | null; currency: string }) {
  if (!job.salaryMin && !job.salaryMax) return null;
  const f = (n: number) => n.toLocaleString('en-US');
  return job.salaryMin && job.salaryMax && job.salaryMin !== job.salaryMax
    ? `${job.currency} ${f(job.salaryMin)} – ${f(job.salaryMax)} / month`
    : `${job.currency} ${f((job.salaryMin || job.salaryMax)!)} / month`;
}

export default async function JobPage({ params }: { params: { id: string } }) {
  const [job, seo] = await Promise.all([load(params.id), getSeoSettings()]);
  if (!job) notFound();
  const pay = salary(job);
  const where = jobWhere(job);
  const applyHref = `/register?job=${encodeURIComponent(job.id)}&jobTitle=${encodeURIComponent(job.title)}`;
  const html = jobDescriptionHtml(job);
  const facts = [
    where && { icon: MapPin, label: 'Location', value: where },
    job.jobType && { icon: Briefcase, label: 'Job type', value: job.jobType },
    pay && { icon: Wallet, label: 'Salary', value: pay },
    job.experience && { icon: Clock, label: 'Experience', value: job.experience },
    job.positionsCount > 1 && { icon: Users, label: 'Openings', value: String(job.positionsCount) },
    job.deadline && { icon: CalendarClock, label: 'Apply by', value: job.deadline.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dubai' }) },
  ].filter(Boolean) as { icon: typeof MapPin; label: string; value: string }[];

  return (
    <>
      <JsonLd data={[
        breadcrumbLd(seo, [{ name: 'Careers', path: '/careers' }, { name: job.title, path: `/careers/${job.id}` }]),
        // Google asks for JobPosting markup to be removed once a job has expired.
        job.expired ? null : jobPostingLd(seo, job),
      ]} />
      <Navbar />
      <main className="pt-[84px] bg-[#F7F5F0] min-h-screen">
        <section className="bg-[linear-gradient(135deg,#0B1B29_0%,#081520_100%)] text-white">
          <div className="max-w-5xl mx-auto px-4 py-12 md:py-16">
            <nav aria-label="Breadcrumb" className="text-sm text-white/50 mb-6 flex items-center gap-2 min-w-0">
              <Link href="/careers" className="inline-flex items-center gap-1.5 hover:text-white"><ArrowLeft size={14} /> All jobs</Link>
            </nav>
            <p className="text-[#C3A16A] text-xs md:text-sm font-semibold tracking-widest uppercase mb-3">
              {job.expired ? 'Position closed' : 'Now hiring'}{job.category?.name ? ` · ${job.category.name}` : ''}
            </p>
            <h1 className="font-heading text-3xl md:text-5xl font-bold leading-tight break-words">{job.title}</h1>
            {job.client?.companyName && <p className="mt-3 text-white/70 text-lg">{job.client.companyName}</p>}
            {!job.expired && (
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href={applyHref} className="inline-flex items-center justify-center rounded-xl bg-[#C3A16A] text-[#102638] font-bold px-6 py-3 hover:brightness-105">Apply now →</Link>
                <Link href="/candidate/find-jobs" className="inline-flex items-center justify-center rounded-xl border border-white/20 text-white font-semibold px-6 py-3 hover:border-white/40">Apply with my profile</Link>
              </div>
            )}
          </div>
        </section>

        <section className="max-w-5xl mx-auto px-4 py-10 grid gap-6 lg:grid-cols-[1fr_300px]">
          <article className="rounded-2xl border border-gray-200 bg-white p-6 md:p-8 min-w-0">
            {job.expired && (
              <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                This position is no longer accepting applications. <Link href="/careers" className="font-semibold underline">See current openings</Link>.
              </div>
            )}
            <h2 className="text-lg font-bold text-gray-900 mb-4">About the role</h2>
            {html
              ? <div className="prose prose-sm md:prose-base max-w-none text-gray-700 break-words [&_p]:mb-3" dangerouslySetInnerHTML={{ __html: html }} />
              : <p className="text-gray-600">Contact our recruitment team for the full job description.</p>}
          </article>

          <aside className="space-y-4">
            <div className="rounded-2xl border border-gray-200 bg-white p-5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-4">Job overview</h2>
              <dl className="space-y-3">
                {facts.map(f => (
                  <div key={f.label} className="flex gap-3">
                    <span className="w-9 h-9 rounded-xl bg-[#F7F5F0] text-[#102638] grid place-items-center shrink-0"><f.icon size={16} /></span>
                    <div className="min-w-0">
                      <dt className="text-xs text-gray-500">{f.label}</dt>
                      <dd className="text-sm font-semibold text-gray-900 break-words">{f.value}</dd>
                    </div>
                  </div>
                ))}
              </dl>
            </div>
            {!job.expired && (
              <div className="rounded-2xl bg-[#102638] text-white p-5">
                <p className="font-bold">Interested?</p>
                <p className="text-sm text-white/70 mt-1">Send your CV — our consultants reply within a few working days.</p>
                <Link href={applyHref} className="mt-4 inline-flex w-full items-center justify-center rounded-xl bg-[#C3A16A] text-[#102638] font-bold px-4 py-2.5">Apply now</Link>
              </div>
            )}
          </aside>
        </section>
      </main>
      <Footer />
    </>
  );
}
