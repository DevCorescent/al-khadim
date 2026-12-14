'use client';
import { useEffect } from 'react';
import { FullPageLoader } from '@/components/ui/Loaders';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { useCandidateAuth } from '@/lib/candidateAuth';
import {
  LayoutDashboard, User, Briefcase, FileText, LogOut, ChevronRight, Share2, ClipboardList, Search
} from 'lucide-react';

const nav = [
  { href: '/candidate/dashboard',   icon: LayoutDashboard, label: 'Dashboard' },
  { href: '/candidate/profile',     icon: User,             label: 'My Profile' },
  { href: '/candidate/find-jobs',   icon: Search,           label: 'Find Jobs' },
  { href: '/candidate/jobs',        icon: Briefcase,        label: 'My Applications' },
  { href: '/candidate/shared-with', icon: Share2,           label: 'Shared With' },
  { href: '/candidate/tracking',    icon: ClipboardList,    label: 'My Tracking' },
];

const PUBLIC_PATHS = ['/candidate/login', '/candidate/register'];

export default function CandidateLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, _hasHydrated, candidate, logout } = useCandidateAuth();
  const router   = useRouter();
  const pathname = usePathname();
  const isPublic = PUBLIC_PATHS.some(p => pathname.startsWith(p));

  useEffect(() => {
    if (!_hasHydrated) return;
    if (!isPublic && !isAuthenticated) router.replace('/candidate/login');
    if (isPublic && isAuthenticated) router.replace('/candidate/dashboard');
  }, [_hasHydrated, isAuthenticated, isPublic, router]);

  if (!_hasHydrated) return <FullPageLoader />;

  if (isPublic) return <>{children}</>;
  if (!isAuthenticated) return <FullPageLoader label="Redirecting to sign in…" />;

  return (
    <div className="isolate min-h-screen flex flex-col" style={{ background: 'linear-gradient(160deg, #F4F7F7 0%, #F7F5F0 100%)' }}>
      <div aria-hidden className="portal-ambient"><span /></div>
      {/* Top bar (mobile + desktop) */}
      <header className="fixed top-0 left-0 right-0 z-50 bg-white/75 backdrop-blur-xl backdrop-saturate-150 border-b border-gray-200/70 shadow-[0_8px_24px_-18px_rgba(16,38,56,0.35)] h-14 flex items-center px-4 lg:px-6 gap-3">
        <Link href="/" className="flex items-center gap-2 shrink-0">
          <img src="/brand/logo-96.png" alt="Al Khadim" className="w-7 h-7 rounded-full shrink-0 shadow-sm" />
          <span className="font-bold text-gray-900 text-sm hidden sm:block">Al Khadim</span>
        </Link>
        <ChevronRight size={14} className="text-gray-400 hidden sm:block" />
        <span className="text-sm text-gray-500 hidden sm:block">Candidate Portal</span>

        <div className="flex-1" />

        {/* Avatar */}
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-full overflow-hidden bg-primary-100 flex items-center justify-center shrink-0">
            {candidate?.photo
              ? <img src={`${process.env.NEXT_PUBLIC_API_URL}/${candidate.photo}`} className="w-full h-full object-cover" alt="" />
              : <span className="text-primary-600 font-bold text-xs">{candidate?.firstName?.[0]}{candidate?.lastName?.[0]}</span>
            }
          </div>
          <span className="text-sm font-semibold text-gray-900 hidden sm:block">{candidate?.firstName}</span>
        </div>
      </header>

      <div className="flex flex-1 pt-14">
        {/* Sidebar (desktop) */}
        <aside className="hidden lg:flex flex-col w-56 fixed left-0 top-14 bottom-0 bg-white/65 backdrop-blur-xl border-r border-gray-200/70 py-6 px-3">
          <nav className="flex-1 space-y-0.5">
            {nav.map(({ href, icon: Icon, label }) => {
              const active = pathname === href || pathname.startsWith(href + '/');
              return (
                <Link key={href} href={href}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-all ${
                    active
                      ? 'bg-gradient-to-r from-primary-50 via-primary-50 to-amber-50 text-primary-600 font-semibold ring-1 ring-primary-100 shadow-[0_6px_16px_-10px_rgba(16,38,56,0.45)]'
                      : 'text-gray-600 hover:bg-white/80 hover:text-gray-900'
                  }`}
                >
                  <Icon size={16} className={active ? 'text-primary-500' : 'text-gray-400'} />
                  {label}
                </Link>
              );
            })}
          </nav>

          <div className="border-t border-gray-100 pt-3 mt-3">
            <button
              onClick={() => logout().then(() => router.replace('/candidate/login'))}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium text-red-500 hover:bg-red-50 transition-all w-full"
            >
              <LogOut size={16} /> Log out
            </button>
          </div>
        </aside>

        {/* Main content */}
        <main className="flex-1 lg:ml-56 pb-20 lg:pb-6">
          {children}
        </main>
      </div>

      {/* Mobile bottom nav */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-50 bg-white/85 backdrop-blur-xl border-t border-gray-200/70 flex"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        {nav.map(({ href, icon: Icon, label }) => {
          const active = pathname === href;
          return (
            <Link key={href} href={href}
              className={`flex-1 flex flex-col items-center gap-1 py-2.5 text-[10px] font-semibold transition-colors ${
                active ? 'text-primary-500' : 'text-gray-500'
              }`}
            >
              <Icon size={20} strokeWidth={active ? 2.5 : 1.8} />
              {label}
            </Link>
          );
        })}
        <button
          onClick={() => logout().then(() => router.replace('/candidate/login'))}
          className="flex-1 flex flex-col items-center gap-1 py-2.5 text-[10px] font-semibold text-red-400"
        >
          <LogOut size={20} strokeWidth={1.8} />
          Logout
        </button>
      </nav>
    </div>
  );
}
