'use client';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle, Send } from 'lucide-react';
import { useCandidateAuth, candidateApi } from '@/lib/candidateAuth';
import { Skeleton, SkeletonText, Spinner } from '@/components/ui/Loaders';
import { trackEvent } from '@/lib/analytics/client';

/**
 * Shared data for Find Jobs and the job detail page: the public job list (GET /api/jobs/public,
 * same query as /careers), the jobs I've already applied to (from GET /api/candidate-auth/me,
 * shared with the dashboard and My Applications) and the apply mutation.
 */
export function useFindJobs() {
  const { accessToken } = useCandidateAuth();
  const api = candidateApi(accessToken);
  const qc = useQueryClient();

  const { data: jobs = [], isLoading } = useQuery({
    queryKey: ['public-jobs'],
    queryFn: () => api.get('/api/jobs/public').then(r => r.data),
  });

  const { data: profile } = useQuery({
    queryKey: ['candidate-me'],
    queryFn: () => api.get('/api/candidate-auth/me').then(r => r.data),
    enabled: !!accessToken,
  });
  const appliedJobIds = new Set<string>((profile?.applications || []).map((a: any) => a.jobId));

  const apply = useMutation({
    mutationFn: (jobId: string) => api.post('/api/candidate-auth/me/applications', { jobId }),
    onSuccess: (_res, jobId) => {
      // Show "Applied" at once; the refetch below fills in the full application row.
      qc.setQueryData(['candidate-me'], (old: any) =>
        old ? { ...old, applications: [{ jobId, status: 'APPLIED' }, ...(old.applications || [])] } : old);
      qc.invalidateQueries({ queryKey: ['candidate-me'] });
      toast.success('Application submitted');
      trackEvent('job_applied', { via: 'portal', job: String(jobId).slice(0, 40) });
    },
    onError: (e: any) => {
      // 409 = already applied (e.g. from another tab): refresh so the button shows "Applied".
      if (e.response?.status === 409) qc.invalidateQueries({ queryKey: ['candidate-me'] });
      // Show the server's message for client errors; 5xx may carry internals.
      toast.error((e.response?.status < 500 && e.response?.data?.error) || 'Could not submit your application. Please try again.');
    },
  });

  return { jobs: jobs as any[], isLoading, profileLoaded: !!profile, appliedJobIds, apply };
}

export function formatSalary(job: any): string | null {
  if (!job.salaryMin && !job.salaryMax) return null;
  return job.salaryMin && job.salaryMax
    ? `${job.currency} ${job.salaryMin.toLocaleString()} – ${job.salaryMax.toLocaleString()}`
    : `${job.currency} ${(job.salaryMin || job.salaryMax).toLocaleString()}`;
}

export function postedDate(job: any): string {
  return new Date(job.publishedAt || job.createdAt).toLocaleDateString('en-AE', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function ApplyButton({ jobId, className = '' }: { jobId: string; className?: string }) {
  const { profileLoaded, appliedJobIds, apply } = useFindJobs();

  if (appliedJobIds.has(jobId)) {
    return (
      <Link href="/candidate/jobs"
        className={`inline-flex items-center justify-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-xl bg-green-50 text-green-700 border border-green-200 ${className}`}>
        <CheckCircle size={14} /> Applied
      </Link>
    );
  }

  // Each button has its own mutation, so isPending is this job only. Wait for the profile so an
  // already-applied job never flashes an Apply button.
  return (
    <button onClick={() => apply.mutate(jobId)} disabled={!profileLoaded || apply.isPending}
      className={`btn-primary text-sm py-2 px-4 inline-flex items-center justify-center gap-1.5 disabled:opacity-50 ${className}`}>
      {apply.isPending ? <Spinner size={14} onDark /> : <Send size={14} />} {apply.isPending ? 'Applying…' : 'Apply'}
    </button>
  );
}

/** Placeholder job cards shown while the public job list loads. */
export function JobListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading jobs" className="space-y-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="bg-white/80 rounded-2xl border border-white shadow-[0_8px_30px_-12px_rgba(16,38,56,0.14)] p-5">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <div className="flex-1 min-w-0 space-y-2">
              <Skeleton className="h-4 w-2/3 max-w-xs" />
              <Skeleton className="h-3 w-1/3 max-w-[160px]" />
              <div className="flex flex-wrap gap-3 pt-1">
                <Skeleton className="h-2.5 w-20" /><Skeleton className="h-2.5 w-16" /><Skeleton className="h-2.5 w-24" />
              </div>
            </div>
            <div className="flex gap-2 shrink-0">
              <Skeleton className="h-9 w-28 rounded-xl" /><Skeleton className="h-9 w-20 rounded-xl" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Placeholder for the job detail page. */
export function JobDetailSkeleton() {
  return (
    <div role="status" aria-label="Loading job" className="space-y-4">
      <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="flex-1 space-y-2"><Skeleton className="h-5 w-2/3 max-w-sm" /><Skeleton className="h-3 w-1/3 max-w-[160px]" /></div>
          <Skeleton className="h-9 w-24 rounded-xl" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-5 pt-5 border-t border-gray-100">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex items-start gap-3">
              <Skeleton className="w-7 h-7 rounded-lg shrink-0" />
              <div className="flex-1 space-y-1.5"><Skeleton className="h-2.5 w-16" /><Skeleton className="h-3 w-28" /></div>
            </div>
          ))}
        </div>
      </div>
      <div className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-6"><SkeletonText lines={6} /></div>
    </div>
  );
}
