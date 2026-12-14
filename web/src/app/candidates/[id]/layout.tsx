import type { Metadata } from 'next';
import { cache } from 'react';
import { prisma } from '@/lib/prisma';
import { NOINDEX, pageMetadata } from '@/server/seo/metadata';
import { getSeoSettings } from '@/server/seo/settings';

/**
 * Metadata for a public candidate profile. Only profiles marked public are
 * described at all; the name is shortened to first name + initial, and the
 * page is noindex unless Admin → SEO allows indexing candidate profiles.
 */
const load = cache(async (id: string) => {
  if (!/^[a-z0-9_-]{6,64}$/i.test(id)) return null;
  return prisma.candidate.findUnique({
    where: { id, isPublic: true },
    select: { id: true, firstName: true, lastName: true, headline: true, summary: true, currentLocation: true, experience: true, skills: true },
  }).catch(() => null);
});

export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
  const [c, s] = await Promise.all([load(params.id), getSeoSettings()]);
  if (!c) return { title: 'Candidate profile', ...NOINDEX };
  const name = `${c.firstName} ${c.lastName ? `${c.lastName[0]}.` : ''}`.trim();
  const role = c.headline || 'Professional';
  const bits = [
    c.experience ? `${c.experience}+ years of experience` : '',
    c.currentLocation ? `based in ${c.currentLocation}` : '',
    c.skills?.length ? `skills: ${c.skills.slice(0, 5).join(', ')}` : '',
  ].filter(Boolean).join(', ');
  return pageMetadata({
    title: `${name} — ${role}`,
    description: `${role}${bits ? `, ${bits}` : ''}. Request the full profile from Al Khadim's recruitment team.`,
    path: `/candidates/${c.id}`,
    cardEyebrow: 'Candidate profile',
    noindex: !s.indexCandidateProfiles,
    type: 'article',
  });
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
