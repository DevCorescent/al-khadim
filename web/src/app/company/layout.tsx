'use client';
import { useEffect } from 'react';
import { FullPageLoader } from '@/components/ui/Loaders';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { useClientAuth } from '@/lib/clientAuth';
import { LayoutDashboard, Users2, LogOut, ChevronRight, Clock, XCircle, Briefcase, Settings, FileText, FileClock } from 'lucide-react';

const PUBLIC_PATHS = ['/company/login', '/company/register', '/company/accept-invite', '/company/view'];

function PendingApprovalScreen({ companyName, onLogout }: { companyName?: string; onLogout: () => void }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-6">
      <div className="max-w-md text-center">
        <div className="w-16 h-16 bg-amber-50 border-2 border-amber-200 rounded-2xl flex items-center justify-center mx-auto mb-6">
          <Clock size={28} className="text-amber-500" />
        </div>
        <h1 className="text-xl font-bold text-gray-900 mb-2">Your business profile is under review</h1>
        <p className="text-sm text-gray-500 leading-relaxed mb-6">
          {companyName ? <>Thanks for registering <strong>{companyName}</strong>.</> : 'Thanks for registering.'}{' '}
          Al Khadim's team is reviewing your account. You'll receive an email once it's approved and your full
          dashboard — including candidate profiles shared with your company — is unlocked.
        </p>
        <button onClick={onLogout} className="btn-outline text-sm">Log out</button>
      </div>
    </div>
  );
}

function RejectedScreen({ onLogout }: { onLogout: () => void }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-6">
      <div className="max-w-md text-center">
        <div className="w-16 h-16 bg-red-50 border-2 border-red-200 rounded-2xl flex items-center justify-center mx-auto mb-6">
          <XCircle size={28} className="text-red-500" />
        </div>
        <h1 className="text-xl font-bold text-gray-900 mb-2">We couldn't approve your business profile</h1>
        <p className="text-sm text-gray-500 leading-relaxed mb-6">
          Please contact Al Khadim for more information about your account status.
        </p>
        <button onClick={onLogout} className="btn-outline text-sm">Log out</button>
      </div>
    </div>
  );
}

export default function CompanyLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, _hasHydrated, clientUser, logout, refreshProfile } = useClientAuth();
  const router = useRouter();
  const pathname = usePathname();
  const isPublic = PUBLIC_PATHS.some(p => pathname.startsWith(p));

  const nav = [
    { href: '/company/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
    { href: '/company/candidates', icon: Users2, label: 'Candidates' },
    { href: '/company/jobs', icon: Briefcase, label: 'Jobs' },
    { href: '/company/documents', icon: FileText, label: 'Documents' },
    { href: '/company/timesheets', icon: FileClock, label: 'Timesheets' },
    ...(clientUser?.role === 'COMPANY_ADMIN' ? [{ href: '/company/team', icon: Users2, label: 'Team' }] : []),
    { href: '/company/settings', icon: Settings, label: 'Settings' },
  ];

  useEffect(() => {
    if (!_hasHydrated) return;
    if (!isPublic && !isAuthenticated) router.replace('/company/login');
    if (pathname === '/company/login' && isAuthenticated) router.replace('/company/dashboard');
  }, [_hasHydrated, isAuthenticated, isPublic, pathname, router]);

  useEffect(() => {
    if (_hasHydrated && isAuthenticated) refreshProfile().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [_hasHydrated, isAuthenticated, pathname]);

  if (!_hasHydrated) return <FullPageLoader />;

  if (isPublic) return <>{children}</>;
  if (!isAuthenticated) return <FullPageLoader label="Redirecting to sign in…" />;

  const handleLogout = () => logout().then(() => router.replace('/company/login'));

  if (clientUser?.client?.status === 'PENDING') {
    return <PendingApprovalScreen companyName={clientUser.client.companyName} onLogout={handleLogout} />;
  }
  if (clientUser?.client?.status === 'REJECTED') {
    return <RejectedScreen onLogout={handleLogout} />;
  }

  return (
    <div className="isolate min-h-screen flex flex-col" style={{ background: 'linear-gradient(160deg, #F4F7F7 0%, #F7F5F0 100%)' }}>
      <div aria-hidden className="portal-ambient"><span /></div>
      <header className="fixed top-0 left-0 right-0 z-50 bg-white/75 backdrop-blur-xl backdrop-saturate-150 border-b border-gray-200/70 shadow-[0_8px_24px_-18px_rgba(16,38,56,0.35)] h-14 flex items-center px-4 lg:px-6 gap-3">
        <Link href="/" className="flex items-center gap-2 shrink-0">
          <img src="/brand/logo-96.png" alt="Al Khadim" className="w-7 h-7 rounded-full shrink-0 shadow-sm" />
          <span className="font-bold text-gray-900 text-sm hidden sm:block">Al Khadim</span>
        </Link>
        <ChevronRight size={14} className="text-gray-400 hidden sm:block" />
        <span className="text-sm text-gray-500 hidden sm:block">Company Portal</span>

        <div className="flex-1" />

        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-full overflow-hidden bg-primary-100 flex items-center justify-center shrink-0">
            <span className="text-primary-600 font-bold text-xs">{clientUser?.name?.[0]}</span>
          </div>
          <div className="hidden sm:block">
            <p className="text-sm font-semibold text-gray-900 leading-tight">{clientUser?.name}</p>
            <p className="text-[10px] text-gray-400 leading-tight">{clientUser?.client?.companyName}</p>
          </div>
        </div>
      </header>

      <div className="flex flex-1 pt-14">
        <aside className="hidden lg:flex flex-col w-56 fixed left-0 top-14 bottom-0 bg-white/65 backdrop-blur-xl border-r border-gray-200/70 py-6 px-3">
          <nav className="flex-1 space-y-0.5">
            {nav.map(({ href, icon: Icon, label }) => {
              const active = pathname === href || pathname.startsWith(href + '/');
              return (
                <Link key={href} href={href}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-all ${
                    active ? 'bg-gradient-to-r from-primary-50 via-primary-50 to-amber-50 text-primary-600 font-semibold ring-1 ring-primary-100 shadow-[0_6px_16px_-10px_rgba(16,38,56,0.45)]' : 'text-gray-600 hover:bg-white/80 hover:text-gray-900'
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
              onClick={() => logout().then(() => router.replace('/company/login'))}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium text-red-500 hover:bg-red-50 transition-all w-full"
            >
              <LogOut size={16} /> Log out
            </button>
          </div>
        </aside>

        <main className="flex-1 lg:ml-56 pb-20 lg:pb-6">
          {children}
        </main>
      </div>

      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-50 bg-white/85 backdrop-blur-xl border-t border-gray-200/70 flex"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        {nav.map(({ href, icon: Icon, label }) => {
          const active = pathname === href;
          return (
            <Link key={href} href={href}
              className={`flex-1 flex flex-col items-center gap-1 py-2.5 text-[10px] font-semibold transition-colors ${
                active ? 'text-primary-500' : 'text-gray-500'
              }`}>
              <Icon size={20} strokeWidth={active ? 2.5 : 1.8} />
              {label}
            </Link>
          );
        })}
        <button
          onClick={() => logout().then(() => router.replace('/company/login'))}
          className="flex-1 flex flex-col items-center gap-1 py-2.5 text-[10px] font-semibold text-red-400"
        >
          <LogOut size={20} strokeWidth={1.8} />
          Logout
        </button>
      </nav>
    </div>
  );
}
