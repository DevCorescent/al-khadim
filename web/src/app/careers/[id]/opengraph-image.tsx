import { ImageResponse } from 'next/og';
import { prisma } from '@/lib/prisma';
import { OG_SIZE, OgCard } from '@/lib/seo/ogCard';

export const alt = 'Job opening at Al Khadim';
export const size = OG_SIZE;
export const contentType = 'image/png';

/** Share card for a job: title, company, location and pay in the brand style. */
export default async function Image({ params }: { params: { id: string } }) {
  const job = /^[a-z0-9_-]{6,64}$/i.test(params.id)
    ? await prisma.job.findFirst({
        where: { id: params.id, isPublished: true },
        select: { title: true, location: true, country: true, jobType: true, salaryMin: true, salaryMax: true, currency: true, client: { select: { companyName: true } } },
      }).catch(() => null)
    : null;
  if (!job) return new ImageResponse(<OgCard title="Jobs in the UAE" eyebrow="Careers" />, size);
  const pay = job.salaryMin || job.salaryMax
    ? `${job.currency} ${[job.salaryMin, job.salaryMax].filter(Boolean).map(n => n!.toLocaleString('en-US')).join(' – ')}`
    : '';
  const meta = [[job.location, job.country].filter(Boolean).join(', '), job.jobType || '', pay].filter(Boolean);
  return new ImageResponse(
    <OgCard title={job.title} eyebrow="Now hiring" subtitle={job.client?.companyName || undefined} meta={meta.length ? meta : undefined} />,
    size,
  );
}
