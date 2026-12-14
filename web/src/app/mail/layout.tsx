'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { FullPageLoader } from '@/components/ui/Loaders';
import { NoAccess } from '@/components/admin/RequirePermission';

/**
 * Standalone mail window (/mail): staff auth from the admin store, no admin chrome.
 * Opened from the admin header/sidebar with window.open('/mail', 'ak-mail').
 */
export default function MailLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, _hasHydrated, user, refreshMe } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (_hasHydrated && !isAuthenticated) router.replace(`/login?next=${encodeURIComponent('/mail' + window.location.search)}`);
  }, [_hasHydrated, isAuthenticated, router]);

  useEffect(() => {
    if (_hasHydrated && isAuthenticated) refreshMe().catch(() => { /* handled by the api client */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [_hasHydrated, isAuthenticated]);

  if (!_hasHydrated) return <FullPageLoader label="Opening Mail…" />;
  if (!isAuthenticated) return <FullPageLoader label="Redirecting to sign in…" />;
  if (!hasPermission(user, 'mailbox', 'view')) {
    return <div className="fixed inset-0 bg-[#F7F5F0] flex items-center justify-center"><NoAccess message="Your role doesn’t include the Mailbox permission. Ask an administrator to enable it for you." /></div>;
  }
  return <div className="fixed inset-0 z-[60] bg-[#F7F5F0] text-slate-800 overflow-hidden">{children}</div>;
}
