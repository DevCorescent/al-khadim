'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, useEffect } from 'react';
import { useSiteConfig } from '@/lib/siteConfig';
import TopProgress from '@/components/ui/TopProgress';

function SiteConfigLoader() {
  const fetchConfig = useSiteConfig(s => s.fetchConfig);
  useEffect(() => { fetchConfig(); }, [fetchConfig]);
  return null;
}

export default function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        // Data younger than this is served from cache without a refetch, so moving
        // between admin pages shows the previous data instantly. Mutations invalidate
        // the queries they affect, so this does not hide the user's own changes.
        staleTime: 60_000,
        // Keep unused query data for 10 minutes so returning to a page is instant.
        gcTime: 10 * 60_000,
        // Switching browser tabs/windows used to refetch every query on the page at once.
        // Pages that need live data poll explicitly with `refetchInterval`.
        refetchOnWindowFocus: false,
        // Retry once for network/server errors, never for auth or client errors (401/403/404…).
        retry: (count, err: any) => count < 1 && !(err?.response?.status >= 400 && err?.response?.status < 500),
      },
    },
  }));
  return (
    <QueryClientProvider client={queryClient}>
      <SiteConfigLoader />
      <TopProgress />
      {children}
    </QueryClientProvider>
  );
}
